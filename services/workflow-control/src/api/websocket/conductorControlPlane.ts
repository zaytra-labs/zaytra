import { workflowConductorKey } from "@zaytra/service-config";
import { createHash, randomBytes } from "node:crypto";
import type { LoggerService } from "@nestjs/common";
import type { Repository } from "../../repositories/index.js";
import { RepositoryError, type JsonObject } from "../../repositories/common.js";
import { CommandRouter } from "../../control/commandRouter.js";
import { Dispatcher } from "../../control/dispatcher.js";
import { Controllers } from "../../control/controllers.js";
import { DEFAULT_HISTORY_RETENTION_SECONDS } from "../../control/historyRetention.js";
import type { Application } from "../../repositories/models/index.js";
import {
  ConductorUpgradeError,
  type ConductorWebSocketConnection,
} from "./conductorWebSocketApi.js";
import { ConductorWebSocketGateway, type ConductorExecutor } from "./conductorWebSocketGateway.js";
import { uuidV7 } from "./uuidV7.js";

export interface ConductorControlPlaneOptions {
  readonly appNames: readonly string[];
  readonly conductorKey: string;
  readonly environment: string;
  readonly databaseRef: string;
  readonly systemSchema: string;
  readonly requestTimeoutMs?: number;
  readonly executorTimeoutSeconds?: number;
  readonly retentionSeconds?: number;
  readonly retentionBatchSize?: number;
  /** Node heartbeat period; the node lease is three periods. Defaults to 5 s. */
  readonly tickIntervalMs?: number;
  /**
   * Expiry pass period: executor transitions to DISCONNECTED/DEAD, cleanup of expired transport
   * requests and audit, then recovery of dead ones and running the policy. Not more often than the
   * tick; once a minute by default.
   */
  readonly expireIntervalMs?: number;
  /** Counting pending, alert and the recommended number of executors when the policy runs. */
  readonly policyObservation?: boolean;
  readonly logger?: Pick<LoggerService, "log" | "warn" | "error" | "debug">;
}

interface ExecutorRegistration {
  readonly applicationId: string;
  readonly incarnationId: string;
}

/**
 * Runtime policy around the protocol gateway.
 *
 * It authenticates SDK connections and projects executor lifecycle into durable control-plane
 * storage. Commands use bounded request/response transport without replay.
 */
export class ConductorControlPlane {
  readonly gateway: ConductorWebSocketGateway;
  readonly nodeId = uuidV7();
  readonly router: CommandRouter;
  private readonly dispatcher: Dispatcher;
  private readonly controllers: Controllers;
  private readonly connections = new Map<string, ConductorWebSocketConnection>();
  private readonly heartbeatInFlight = new WeakSet<ConductorWebSocketConnection>();
  private timer?: NodeJS.Timeout;
  private ticking = false;
  private controllerTask?: Promise<void>;
  private lastHeartbeat = 0;
  private lastHeartbeatAttempt = 0;
  private lastController = 0;
  private readonly tickIntervalMs: number;
  private readonly expireIntervalMs: number;
  private stopped = false;
  private healthy = false;
  get ready(): boolean {
    // Two missed heartbeat attempts mean the node is not ready; the lease in the database lives for
    // three intervals.
    return (
      this.healthy && !this.stopped && Date.now() - this.lastHeartbeat < 2 * this.tickIntervalMs
    );
  }

  private readonly registrations = new WeakMap<
    ConductorWebSocketConnection,
    ExecutorRegistration
  >();

  constructor(
    private readonly repository: Repository,
    private readonly options: ConductorControlPlaneOptions,
  ) {
    if (!options.appNames.length) throw new Error("appNames must not be empty");
    for (const name of options.appNames) requireNonEmpty(name, "appName");
    requireNonEmpty(options.conductorKey, "conductorKey");
    requireNonEmpty(options.environment, "environment");
    requireNonEmpty(options.databaseRef, "databaseRef");
    requireNonEmpty(options.systemSchema, "systemSchema");
    if ((options.retentionSeconds ?? DEFAULT_HISTORY_RETENTION_SECONDS) <= 0)
      throw new Error("retentionSeconds must be positive");
    const retentionBatchSize = options.retentionBatchSize ?? 500;
    if (
      !Number.isInteger(retentionBatchSize) ||
      retentionBatchSize < 1 ||
      retentionBatchSize > 10000
    )
      throw new Error("retentionBatchSize must be an integer between 1 and 10000");
    this.tickIntervalMs = options.tickIntervalMs ?? 5_000;
    this.expireIntervalMs = options.expireIntervalMs ?? 60_000;
    if (!Number.isInteger(this.tickIntervalMs) || this.tickIntervalMs < 1_000) {
      throw new Error("tickIntervalMs must be an integer of at least 1000");
    }
    if (!Number.isInteger(this.expireIntervalMs) || this.expireIntervalMs < this.tickIntervalMs) {
      throw new Error("expireIntervalMs must be an integer not less than tickIntervalMs");
    }

    this.gateway = new ConductorWebSocketGateway({
      requestTimeoutMs: options.requestTimeoutMs,
      authorize: (input) => this.authorize(input.appName, input.conductorKey),
      executorConnected: (executor, connection) => this.executorConnected(executor, connection),
      executorHeartbeat: (executor, connection) => this.executorHeartbeat(executor, connection),
      executorDisconnected: (executor, connection, code, reason) =>
        this.executorDisconnected(executor, connection, code, reason),
      invalidMessage: (_connection, _payload, error) => {
        this.options.logger?.warn(`Rejected invalid Conductor message: ${error.message}`);
      },
      error: (_connection, error) => {
        this.options.logger?.error(`Conductor WebSocket error: ${error.message}`);
      },
    });
    this.router = new CommandRouter(
      repository,
      this.nodeId,
      options.requestTimeoutMs ?? 15000,
      (message) => options.logger?.warn(message),
    );
    this.dispatcher = new Dispatcher(
      repository,
      this.gateway,
      this.nodeId,
      (id) => this.connections.get(id),
      (message) => options.logger?.warn(message),
    );
    this.controllers = new Controllers(
      repository,
      this.router,
      (message) => options.logger?.warn(message),
      { policyObservation: options.policyObservation ?? false },
    );
  }

  async initialize(): Promise<Application[]> {
    const applications: Application[] = [];
    for (const name of new Set(this.options.appNames)) {
      const application = await this.repository.applications.register({
        id: uuidV7(),
        name,
        environment: this.options.environment,
        databaseRef: this.options.databaseRef,
        systemSchema: this.options.systemSchema,
        enabled: true,
        executorTimeoutSeconds: this.options.executorTimeoutSeconds ?? 60,
      });
      await this.repository.control.credential(
        application.id,
        uuidV7(),
        digest(workflowConductorKey(this.options.conductorKey, name)),
      );
      await this.repository.control.ensurePolicy(
        application.id,
        this.options.retentionSeconds ?? DEFAULT_HISTORY_RETENTION_SECONDS,
        this.options.retentionBatchSize ?? 500,
      );
      applications.push(application);
    }
    await this.repository.control.node(this.nodeId, this.nodeLeaseMs);
    await this.router.initialize();
    await this.dispatcher.initialize();
    this.lastHeartbeat = Date.now();
    this.healthy = true;
    this.timer = setInterval(() => void this.tick(), 100);
    this.timer.unref();
    return applications;
  }

  async close(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    this.gateway.close();
    await this.dispatcher.drain();
    await this.router.close();
    await this.repository.control.stopNode(this.nodeId);
    await Promise.allSettled([this.controllerTask].filter((task) => task !== undefined));
  }

  private async tick(): Promise<void> {
    if (this.ticking || this.stopped) return;
    this.ticking = true;
    try {
      if (Date.now() - this.lastHeartbeatAttempt >= this.tickIntervalMs) {
        this.lastHeartbeatAttempt = Date.now();
        await this.repository.control.node(this.nodeId, this.nodeLeaseMs);
        this.lastHeartbeat = Date.now();
        this.healthy = true;
      }
      // DEAD occurs only in the expiry pass, so selection of dead ones and the policy run together
      // with it; second-level precision is needed only for the node heartbeat.
      if (!this.controllerTask && Date.now() - this.lastController >= this.expireIntervalMs) {
        this.lastController = Date.now();
        this.controllerTask = this.controllers
          .tick()
          .catch((error) => this.options.logger?.error(String(error)))
          .finally(() => {
            this.controllerTask = undefined;
          });
      }
    } catch (error) {
      this.healthy = false;
      this.options.logger?.error(
        `Control plane storage/lease check failed; retrying: ${String(error)}`,
      );
    } finally {
      this.ticking = false;
    }
  }

  /** The node lease survives two missed heartbeats. */
  private get nodeLeaseMs(): number {
    return 3 * this.tickIntervalMs;
  }

  async issueCredential(applicationId: string): Promise<{ id: string; key: string }> {
    const id = uuidV7();
    const key = randomBytes(32).toString("base64url");
    await this.repository.control.credential(applicationId, id, digest(key));
    return { id, key };
  }

  private async authorize(appName: string, conductorKey: string): Promise<boolean> {
    if (this.stopped) throw new ConductorUpgradeError(503, "Control plane is shutting down");
    const credential = await this.repository.control.authenticate(appName, digest(conductorKey));
    if (!credential) return false;
    if (!credential.enabled) throw new ConductorUpgradeError(403, "Application is disabled");
    return true;
  }

  private async executorConnected(
    executor: ConductorExecutor,
    connection: ConductorWebSocketConnection,
  ): Promise<void> {
    const applicationId = await this.repository.control.authorize(
      executor.appName,
      digest(connection.conductorKey),
    );
    if (!applicationId) throw new Error("Application credential revoked");
    const identity = parseExecutorIdentity(executor);
    const registered = await this.repository.applications.withLock(applicationId, async () => {
      const registered = await this.repository.executors.register({
        applicationId,
        id: uuidV7(),
        executorId: executor.executorId,
        applicationVersion: executor.applicationVersion,
        runtime: identity.runtime,
        instance: identity.instance,
        capabilities: executorCapabilities(executor),
      });
      await this.repository.control.setOwner(applicationId, registered.id, this.nodeId);
      return registered;
    });
    this.connections.set(registered.id, connection);
    this.registrations.set(connection, {
      applicationId,
      incarnationId: registered.id,
    });
    this.options.logger?.log(
      `DBOS executor ${executor.executorId} connected for ${executor.appName}`,
    );
  }

  private async executorHeartbeat(
    executor: ConductorExecutor,
    connection: ConductorWebSocketConnection,
  ): Promise<void> {
    const registration = this.registrations.get(connection);
    if (!registration || this.heartbeatInFlight.has(connection)) return;
    this.heartbeatInFlight.add(connection);
    try {
      const incarnationId = await this.repository.applications.withLock(
        registration.applicationId,
        async () => {
          if (this.registrations.get(connection) !== registration) return null;
          const current = await this.repository.executors.findCurrent(
            registration.applicationId,
            executor.executorId,
          );
          // A late ping of an old connection must not displace the new incarnation.
          if (current && current.id !== registration.incarnationId) return null;
          if (current && current.state !== "DEAD") {
            await this.repository.executors.heartbeat(registration.applicationId, current.id);
            return current.id;
          }
          const applicationId = await this.repository.control.authorize(
            executor.appName,
            digest(connection.conductorKey),
          );
          if (applicationId !== registration.applicationId) return null;
          const identity = parseExecutorIdentity(executor);
          const renewed = await this.repository.executors.register({
            applicationId,
            id: uuidV7(),
            executorId: executor.executorId,
            applicationVersion: executor.applicationVersion,
            runtime: identity.runtime,
            instance: identity.instance,
            capabilities: executorCapabilities(executor),
          });
          await this.repository.control.setOwner(applicationId, renewed.id, this.nodeId);
          return renewed.id;
        },
      );
      if (!incarnationId || incarnationId === registration.incarnationId) return;
      if (this.registrations.get(connection) !== registration) {
        await this.repository.executors.setState(
          registration.applicationId,
          incarnationId,
          "DISCONNECTED",
        );
        return;
      }
      this.connections.delete(registration.incarnationId);
      this.connections.set(incarnationId, connection);
      this.registrations.set(connection, { ...registration, incarnationId });
    } catch (error) {
      // Concurrent recovery/timeout expiry: retry on the next ping.
      if (
        error instanceof RepositoryError &&
        ["RECOVERY_IN_PROGRESS", "EXECUTOR_RETIRED", "INVALID_TRANSITION"].includes(error.code)
      )
        return;
      throw error;
    } finally {
      this.heartbeatInFlight.delete(connection);
    }
  }

  private async executorDisconnected(
    executor: ConductorExecutor,
    connection: ConductorWebSocketConnection,
    code: number,
    reason: string,
  ): Promise<void> {
    const registration = this.registrations.get(connection);
    this.registrations.delete(connection);
    if (!registration) return;
    this.connections.delete(registration.incarnationId);

    const current = await this.repository.executors.findCurrent(
      registration.applicationId,
      executor.executorId,
    );
    if (current?.id === registration.incarnationId && current.state === "CONNECTED") {
      await this.repository.executors.setState(
        registration.applicationId,
        registration.incarnationId,
        "DISCONNECTED",
      );
    }
    const suffix = reason ? `: ${reason}` : "";
    this.options.logger?.log(
      `DBOS executor ${executor.executorId} disconnected with code ${code}${suffix}`,
    );
  }
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function parseExecutorIdentity(executor: ConductorExecutor): {
  runtime: string;
  instance: string;
} {
  const separator = executor.executorId.indexOf(":");
  if (separator > 0 && separator < executor.executorId.length - 1) {
    return {
      runtime: executor.executorId.slice(0, separator),
      instance: executor.executorId.slice(separator + 1),
    };
  }
  return { runtime: executor.language, instance: executor.hostname };
}

function executorCapabilities(executor: ConductorExecutor): JsonObject {
  return {
    ...(executor.metadata as JsonObject | undefined),
    hostname: executor.hostname,
    language: executor.language,
    dbosVersion: executor.dbosVersion,
  };
}

function requireNonEmpty(value: string, field: string): void {
  if (!value.trim()) throw new Error(`Conductor ${field} must not be empty`);
}
