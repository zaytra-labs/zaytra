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
import { uuidV7 } from "../api/websocket/uuidV7.js";
import { ControlError } from "./errors.js";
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
    for (const wake of this.responseWaiters.values()) {
      wake();
    }
    this.responseWaiters.clear();
  }

  async recover(applicationId: string, incarnationId: string): Promise<void> {
    const target = await this.repository.executors.findLifecycleTarget(
      applicationId,
      incarnationId,
    );
    if (!target) {
      throw new ControlError("INVALID_RECOVERY_TARGET");
    }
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
      if (!locked) {
        throw new ControlError("RECOVERY_IN_PROGRESS");
      }
      if (!(await this.repository.control.isDead(applicationId, incarnationId))) {
        throw new ControlError("EXECUTOR_NOT_DEAD");
      }
      const pending = await this.executeRequest(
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
        return;
      }
      // Each background attempt starts with a fresh check under the same lock.
      await this.executeRequest(
        applicationId,
        { type: "recovery", executor_ids: [target.executorId] },
        target.applicationVersion,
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

  private async executeRequest<T extends "exist_pending_workflows" | "recovery">(
    applicationId: string,
    command: ConductorCommandInput<"exist_pending_workflows" | "recovery"> & { type: T },
    version: string,
  ): Promise<ExecutorResponseMap[T]> {
    if (this.active >= 256) {
      throw new ControlError("BACKPRESSURE");
    }
    this.active++;
    let response: ExecutorResponse | null = null;
    try {
      const candidates = await this.repository.control.candidates(applicationId, version);
      if (!candidates.length) {
        throw new ControlError("NO_HEALTHY_EXECUTOR");
      }
      // Mutating commands are sent to exactly one selected executor, without retries.
      const targets =
        command.type === "exist_pending_workflows" ? candidates : candidates.slice(0, 1);
      const deadline = Date.now() + this.timeoutMs;
      for (const candidate of targets) {
        try {
          response = await this.deliver(applicationId, command, candidate, deadline);
          break;
        } catch (cause) {
          if (Date.now() >= deadline || candidate === targets[targets.length - 1]) {
            throw cause;
          }
        }
      }
      if (!response || response.type !== command.type) {
        throw new ControlError("EXECUTOR_REQUEST_FAILED");
      }
      if (response.error_message || ("success" in response && !response.success)) {
        throw new ControlError(
          "EXECUTOR_COMMAND_FAILED",
          response.error_message ?? "Executor rejected command",
        );
      }
      return response as ExecutorResponseMap[T];
    } finally {
      this.active--;
    }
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
        if (!row) {
          break;
        }
        if (row.completed) {
          if (row.error || !row.response) {
            throw new ControlError(
              "EXECUTOR_REQUEST_FAILED",
              row.error ?? "Missing executor response",
            );
          }
          return row.response;
        }
        await Promise.race([
          notified,
          delay(Math.min(1000, Math.max(1, deadline - Date.now()))).then(() => undefined),
        ]);
      } finally {
        if (this.responseWaiters.get(id) === wake) {
          this.responseWaiters.delete(id);
        }
      }
    }
    throw new ControlError("EXECUTOR_REQUEST_FAILED", "Executor request timed out");
  }
}
