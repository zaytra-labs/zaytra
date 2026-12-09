import { setTimeout as delay } from "node:timers/promises";
import { listenToPostgresChannel } from "@zaytra/cache";
import type { Repository } from "../repositories/Repository.js";
import type { Candidate } from "../repositories/ControlRepository.js";
import type { ConductorCommandInput } from "../api/websocket/conductorWebSocketGateway.js";
import type {
  ConductorMessageType,
  ExecutorResponse,
  ExecutorResponseMap,
} from "../api/websocket/conductorWebSocketProtocol.js";
import { readCommands, validateCommand } from "../api/websocket/protocolValidation.js";
import { uuidV7 } from "../api/websocket/uuidV7.js";
import { ControlError } from "./errors.js";
import { applicationScopedReads, scopeApplicationCommand } from "./scopeApplicationCommand.js";
import { responseChannel } from "../repositories/ControlRepository.js";

export class CommandRouter {
  private active = 0;
  private readonly responseWaiters = new Map<string, () => void>();
  private unlisten?: () => Promise<void>;
  constructor(
    private readonly repository: Repository,
    private readonly nodeId: string,
    private readonly timeoutMs: number,
    private readonly warn: (message: string) => void = () => {},
  ) {}

  async initialize(): Promise<void> {
    const listener = await listenToPostgresChannel(
      this.repository.listenerClient,
      responseChannel(this.nodeId),
      (id) => this.responseWaiters.get(id)?.(),
      (error) => this.warn(`PostgreSQL listener: ${String(error)}`),
    );
    this.unlisten = listener.unlisten;
  }

  async close(): Promise<void> {
    await this.unlisten?.();
    this.unlisten = undefined;
    for (const wake of this.responseWaiters.values()) wake();
    this.responseWaiters.clear();
  }

  async request<T extends ConductorMessageType>(
    applicationId: string,
    command: ConductorCommandInput<T> & { type: T },
    options: {
      actor: string;
      version?: string;
      comment?: string;
      projectId?: string;
      technicalAudit?: boolean;
    },
  ): Promise<ExecutorResponseMap[T]> {
    validateCommand(command);
    if (command.type === "recovery") {
      let result: ExecutorResponseMap["recovery"] | undefined;
      const recovery = command as ConductorCommandInput<"recovery">;
      for (const executorId of [...new Set(recovery.executor_ids)].sort()) {
        const target = await this.repository.executors.findCurrent(applicationId, executorId);
        if (!target || (options.version && options.version !== target.applicationVersion))
          throw new ControlError("INVALID_RECOVERY_TARGET", 409);
        result = await this.recover(applicationId, target.id, options);
      }
      if (!result) throw new ControlError("INVALID_RECOVERY_TARGET");
      return result as ExecutorResponseMap[T];
    }
    return this.executeRequest<T>(applicationId, command, options);
  }

  async recover(
    applicationId: string,
    incarnationId: string,
    options: { actor: string; comment?: string; projectId?: string },
  ): Promise<ExecutorResponseMap["recovery"]> {
    const target = await this.repository.executors.findLifecycleTarget(
      applicationId,
      incarnationId,
    );
    if (!target) throw new ControlError("INVALID_RECOVERY_TARGET", 409);
    const client = await this.repository.client.connect();
    const key = `${applicationId}:${target.executorId}`;
    let locked = false;
    try {
      const { rows } = await client.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS acquired",
        [key],
      );
      const [lock] = rows;
      locked = Boolean(lock.acquired);
      if (!locked) throw new ControlError("RECOVERY_IN_PROGRESS", 409);
      if (!(await this.repository.control.isDead(applicationId, incarnationId)))
        throw new ControlError("EXECUTOR_NOT_DEAD", 409);
      const pending = await this.read(
        applicationId,
        {
          type: "exist_pending_workflows",
          executor_id: target.executorId,
          application_version: target.applicationVersion,
        },
        target.applicationVersion,
      );
      if (!pending.exist) {
        await this.repository.executors.setState(applicationId, incarnationId, "RETIRED");
        return { type: "recovery", request_id: uuidV7(), success: true };
      }
      // Each background attempt starts with a fresh check under the same lock.
      return await this.executeRequest(
        applicationId,
        { type: "recovery", executor_ids: [target.executorId] },
        { ...options, version: target.applicationVersion },
      );
    } finally {
      try {
        if (locked) {
          await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [key]);
        }
      } finally {
        client.release();
      }
    }
  }

  private async executeRequest<T extends ConductorMessageType>(
    applicationId: string,
    command: ConductorCommandInput<T> & { type: T },
    options: {
      actor: string;
      version?: string;
      comment?: string;
      projectId?: string;
      technicalAudit?: boolean;
    },
  ): Promise<ExecutorResponseMap[T]> {
    validateCommand(command);
    let routedCommand = command;
    if (applicationScopedReads.has(command.type)) {
      const application = await this.repository.applications.findById(applicationId);
      if (!application) throw new ControlError("APPLICATION_NOT_FOUND", 404);
      routedCommand = scopeApplicationCommand(command, application.name);
    }
    if (this.active >= 256) throw new ControlError("BACKPRESSURE", 429);
    this.active++;
    const id = uuidV7();
    // Reads do not change state and run continuously (Admin, policy, recovery): only
    // mutating commands are audited.
    const audited = !readCommands.has(command.type);
    let response: ExecutorResponse | null = null;
    let transportError: string | null = null;
    try {
      if (audited) {
        await this.audit(() =>
          this.repository.control.auditAttempt({ id, applicationId, command, ...options }),
        );
      }
      const candidates = await this.repository.control.candidates(applicationId, options.version);
      if (!candidates.length) throw new ControlError("NO_HEALTHY_EXECUTOR", 503);
      // Mutating commands are sent to exactly one selected executor, without retries.
      const targets = readCommands.has(command.type) ? candidates : candidates.slice(0, 1);
      const deadline = Date.now() + this.timeoutMs;
      for (const candidate of targets) {
        try {
          response = await this.deliver(applicationId, routedCommand, candidate, deadline);
          break;
        } catch (cause) {
          if (Date.now() >= deadline || candidate === targets[targets.length - 1]) throw cause;
        }
      }
      if (!response) throw new ControlError("EXECUTOR_REQUEST_FAILED", 502);
      if (response.error_message || ("success" in response && !response.success))
        throw new ControlError(
          "EXECUTOR_COMMAND_FAILED",
          502,
          response.error_message ?? "Executor rejected command",
        );
      return response as ExecutorResponseMap[T];
    } catch (cause) {
      if (!response) transportError = cause instanceof Error ? cause.message : "TRANSPORT_ERROR";
      if (cause instanceof ControlError) throw cause;
      throw new ControlError(
        "EXECUTOR_REQUEST_FAILED",
        502,
        transportError ?? "Executor request failed",
      );
    } finally {
      this.active--;
      if (audited) {
        await this.audit(() =>
          this.repository.control.auditResult(
            id,
            options.technicalAudit ? summarizeResponse(response) : response,
            transportError,
          ),
        );
      }
    }
  }

  async read<T extends ConductorMessageType>(
    applicationId: string,
    command: ConductorCommandInput<T> & { type: T },
    version?: string,
  ): Promise<ExecutorResponseMap[T]> {
    if (!readCommands.has(command.type)) throw new ControlError("INVALID_READ_COMMAND");
    return this.request(applicationId, command, { actor: "control-plane:read", version });
  }

  private async deliver(
    applicationId: string,
    command: ConductorCommandInput<ConductorMessageType>,
    candidate: Candidate,
    deadline: number,
  ): Promise<ExecutorResponse> {
    const id = uuidV7();
    try {
      await this.repository.control.openRequest({
        id,
        applicationId,
        command,
        candidate,
        requesterNodeId: this.nodeId,
        timeoutMs: Math.max(1, deadline - Date.now()),
      });
      return await this.waitForResult(id, deadline);
    } finally {
      await this.repository.control
        .removeRequest(id)
        .catch((cause) => this.warn(`Transport cleanup: ${String(cause)}`));
    }
  }
  private async waitForResult(id: string, deadline: number): Promise<ExecutorResponse> {
    while (Date.now() < deadline) {
      let wake!: () => void;
      const notified = new Promise<void>((resolve) => {
        wake = resolve;
        this.responseWaiters.set(id, resolve);
      });
      try {
        const row = await this.repository.control.requestResult(id);
        if (!row) break;
        if (row.completed) {
          if (row.error || !row.response)
            throw new ControlError(
              "EXECUTOR_REQUEST_FAILED",
              502,
              row.error ?? "Missing executor response",
            );
          return row.response;
        }
        await Promise.race([
          notified,
          delay(Math.min(1000, Math.max(1, deadline - Date.now()))).then(() => undefined),
        ]);
      } finally {
        if (this.responseWaiters.get(id) === wake) this.responseWaiters.delete(id);
      }
    }
    throw new ControlError("EXECUTOR_REQUEST_FAILED", 502, "Executor request timed out");
  }
  private async audit(work: () => Promise<void>) {
    try {
      await work();
    } catch (cause) {
      this.warn(`Request audit: ${String(cause)}`);
    }
  }
}

function summarizeResponse(response: ExecutorResponse | null): object | null {
  if (!response) return null;
  const value = response as ExecutorResponse & {
    output?: unknown;
    success?: boolean;
    exist?: boolean;
  };
  return {
    type: response.type,
    request_id: response.request_id,
    ...(response.error_message === undefined ? {} : { error_message: response.error_message }),
    ...(value.success === undefined ? {} : { success: value.success }),
    ...(value.exist === undefined ? {} : { exist: value.exist }),
    ...(Array.isArray(value.output) ? { output_count: value.output.length } : {}),
  };
}
