import { validateResponse } from "./protocolValidation.js";
import { CommandNotSentError } from "../../control/errors.js";
import { randomUUID } from "node:crypto";
import {
  conductorMessageTypes,
  type ConductorCommand,
  type ConductorCommandMap,
  type ConductorMessageType,
  type ExecutorResponse,
  type ExecutorResponseMap,
} from "./conductorWebSocketProtocol.js";
import type {
  ConductorWebSocketConnection,
  ConductorWebSocketHandlers,
  ExecutorResponseHandlers,
} from "./conductorWebSocketApi.js";

export type ConductorCommandInput<TType extends ConductorMessageType> = {
  [TCommandType in TType]: Omit<ConductorCommandMap[TCommandType], "request_id">;
}[TType];

export interface ConductorExecutor {
  readonly appName: string;
  readonly executorId: string;
  readonly applicationVersion: string;
  readonly hostname: string;
  readonly language: string;
  readonly dbosVersion: string;
  readonly metadata: Record<string, unknown> | undefined;
  readonly connectedAt: Date;
}

export interface ConductorWebSocketGatewayOptions {
  authorize(input: {
    appName: string;
    conductorKey: string;
    request: ConductorWebSocketConnection["request"];
  }): boolean | Promise<boolean>;
  requestTimeoutMs?: number;
  executorConnected?(
    executor: ConductorExecutor,
    connection: ConductorWebSocketConnection,
  ): void | Promise<void>;
  executorHeartbeat?(
    executor: ConductorExecutor,
    connection: ConductorWebSocketConnection,
  ): void | Promise<void>;
  executorDisconnected?(
    executor: ConductorExecutor,
    connection: ConductorWebSocketConnection,
    code: number,
    reason: string,
  ): void | Promise<void>;
  invalidMessage?(
    connection: ConductorWebSocketConnection,
    payload: unknown,
    error: Error,
  ): void | Promise<void>;
  error?(connection: ConductorWebSocketConnection | null, error: Error): void | Promise<void>;
}

interface RegisteredExecutor extends ConductorExecutor {
  readonly connection: ConductorWebSocketConnection;
}

interface PendingRequest<TType extends ConductorMessageType = ConductorMessageType> {
  readonly connection: ConductorWebSocketConnection;
  readonly type: TType;
  readonly timeout: NodeJS.Timeout;
  resolve(response: ExecutorResponseMap[TType]): void;
  reject(error: Error): void;
}

/**
 * Stateful DBOS Conductor gateway.
 *
 * It performs the mandatory executor-info handshake, keeps the live executor registry and turns
 * request/response WebSocket frames into typed promises. Business authorization remains the responsibility of the caller.
 */
export class ConductorWebSocketGateway implements ConductorWebSocketHandlers {
  readonly responses: ExecutorResponseHandlers;

  private readonly requestTimeoutMs: number;
  private closed = false;
  private readonly disconnectedConnections = new WeakSet<ConductorWebSocketConnection>();
  private readonly pending = new Map<string, PendingRequest>();
  private readonly executorsByConnection = new Map<
    ConductorWebSocketConnection,
    RegisteredExecutor
  >();
  private readonly connectionsByExecutor = new Map<string, ConductorWebSocketConnection>();

  constructor(private readonly options: ConductorWebSocketGatewayOptions) {
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
    if (!Number.isFinite(this.requestTimeoutMs) || this.requestTimeoutMs <= 0) {
      throw new Error("Conductor request timeout must be a positive finite number");
    }
    this.responses = Object.fromEntries(
      conductorMessageTypes.map((type) => [
        type,
        (connection: ConductorWebSocketConnection, response: ExecutorResponse) =>
          this.handleResponse(connection, response),
      ]),
    ) as ExecutorResponseHandlers;
  }

  authorize(input: {
    appName: string;
    conductorKey: string;
    request: ConductorWebSocketConnection["request"];
  }): boolean | Promise<boolean> {
    return this.options.authorize(input);
  }

  async connected(connection: ConductorWebSocketConnection): Promise<void> {
    try {
      const response = await this.request<"executor_info">(connection, { type: "executor_info" });
      if (response.error_message) throw new Error(response.error_message);
      requireNonEmpty(response.executor_id, "executor_id");
      requireNonEmpty(response.application_version, "application_version");

      const executor: RegisteredExecutor = {
        appName: connection.appName,
        executorId: response.executor_id,
        applicationVersion: response.application_version,
        hostname: response.hostname,
        language: response.language,
        dbosVersion: response.dbos_version,
        metadata: response.executor_metadata,
        connectedAt: connection.connectedAt,
        connection,
      };
      if (this.closed || this.disconnectedConnections.has(connection))
        throw new Error("Executor disconnected during handshake");
      await this.options.executorConnected?.(publicExecutor(executor), connection);
      if (this.closed || this.disconnectedConnections.has(connection)) {
        await this.options.executorDisconnected?.(
          publicExecutor(executor),
          connection,
          1001,
          "Handshake interrupted",
        );
        throw new Error("Executor disconnected during registration");
      }
      const key = executorKey(executor.appName, executor.executorId);
      const previous = this.connectionsByExecutor.get(key);
      if (previous && previous !== connection) {
        previous.close(1012, "Executor reconnected");
      }
      this.executorsByConnection.set(connection, executor);
      this.connectionsByExecutor.set(key, connection);
    } catch (error) {
      this.rejectPendingForConnection(connection, toError(error));
      connection.close(1011, "Executor handshake failed");
      throw error;
    }
  }

  async heartbeat(connection: ConductorWebSocketConnection): Promise<void> {
    const executor = this.executorsByConnection.get(connection);
    if (!executor) return;
    await this.options.executorHeartbeat?.(publicExecutor(executor), connection);
  }

  async disconnected(
    connection: ConductorWebSocketConnection,
    code: number,
    reason: string,
  ): Promise<void> {
    this.disconnectedConnections.add(connection);
    this.rejectPendingForConnection(connection, new Error("Executor WebSocket disconnected"));
    const executor = this.executorsByConnection.get(connection);
    if (!executor) return;

    this.executorsByConnection.delete(connection);
    const key = executorKey(executor.appName, executor.executorId);
    if (this.connectionsByExecutor.get(key) === connection) this.connectionsByExecutor.delete(key);
    await this.options.executorDisconnected?.(publicExecutor(executor), connection, code, reason);
  }

  async invalidMessage(
    connection: ConductorWebSocketConnection,
    payload: unknown,
    error: Error,
  ): Promise<void> {
    await this.options.invalidMessage?.(connection, payload, error);
    connection.close(1003, "Invalid Conductor message");
  }

  async error(connection: ConductorWebSocketConnection | null, error: Error): Promise<void> {
    await this.options.error?.(connection, error);
  }

  listExecutors(appName?: string): ConductorExecutor[] {
    return [...this.executorsByConnection.values()]
      .filter((executor) => appName === undefined || executor.appName === appName)
      .map(publicExecutor);
  }

  disconnect(appName: string, executorId: string): void {
    const connection = this.connectionsByExecutor.get(executorKey(appName, executorId));
    connection?.close(1012, "Connection ownership expired");
  }

  hasExecutor(appName: string, executorId: string): boolean {
    return this.connectionsByExecutor.has(executorKey(appName, executorId));
  }

  send<TType extends ConductorMessageType>(
    appName: string,
    executorId: string,
    command: ConductorCommandInput<TType>,
  ): Promise<ExecutorResponseMap[TType]> {
    const connection = this.connectionsByExecutor.get(executorKey(appName, executorId));
    if (!connection) {
      return Promise.reject(
        new Error(`Executor ${executorId} is not connected for application ${appName}`),
      );
    }
    return this.request(connection, command);
  }

  request<TType extends ConductorMessageType>(
    connection: ConductorWebSocketConnection,
    command: ConductorCommandInput<TType>,
    timeoutMs = this.requestTimeoutMs,
  ): Promise<ExecutorResponseMap[TType]> {
    if (this.closed || this.disconnectedConnections.has(connection))
      return Promise.reject(new CommandNotSentError("Gateway closed"));
    if (
      this.pending.size >= 512 ||
      [...this.pending.values()].filter((p) => p.connection === connection).length >= 32
    )
      return Promise.reject(new CommandNotSentError("BACKPRESSURE"));
    const requestId = randomUUID();
    const message = { ...command, request_id: requestId } as ConductorCommand<TType>;

    return new Promise<ExecutorResponseMap[TType]>((resolve, reject) => {
      const timeout = setTimeout(
        () => {
          this.pending.delete(requestId);
          reject(new Error(`Conductor request ${requestId} timed out`));
        },
        Math.min(timeoutMs, this.requestTimeoutMs),
      );
      timeout.unref();
      this.pending.set(requestId, {
        connection,
        type: command.type,
        timeout,
        resolve,
        reject,
      } as PendingRequest);
      try {
        connection.send(message);
      } catch (error) {
        clearTimeout(timeout);
        this.pending.delete(requestId);
        reject(toError(error));
      }
    });
  }

  close(error: Error = new Error("Conductor gateway closed")): void {
    this.closed = true;
    for (const pending of new Set(this.pending.values())) {
      this.rejectPendingForConnection(pending.connection, error);
    }
    for (const connection of this.executorsByConnection.keys()) {
      connection.close(1001, "Conductor shutting down");
    }
  }

  private handleResponse(
    connection: ConductorWebSocketConnection,
    response: ExecutorResponse,
  ): void {
    const pending = this.pending.get(response.request_id);
    if (!pending) {
      validateResponse(response);
      return; // A late response does not close the connection with other pending requests.
    }
    if (pending.connection !== connection) {
      throw new Error(`Conductor response ${response.request_id} came from another executor`);
    }
    if (pending.type !== response.type) {
      throw new Error(
        `Conductor response ${response.request_id} has type ${response.type}; expected ${pending.type}`,
      );
    }

    validateResponse(response);
    clearTimeout(pending.timeout);
    this.pending.delete(response.request_id);
    pending.resolve(response);
  }

  private rejectPendingForConnection(connection: ConductorWebSocketConnection, error: Error): void {
    for (const [requestId, pending] of this.pending) {
      if (pending.connection !== connection) continue;
      clearTimeout(pending.timeout);
      this.pending.delete(requestId);
      pending.reject(error);
    }
  }
}

function executorKey(appName: string, executorId: string): string {
  return `${appName}\0${executorId}`;
}

function publicExecutor(executor: RegisteredExecutor): ConductorExecutor {
  const { connection: _connection, ...value } = executor;
  return value;
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function requireNonEmpty(value: string, field: string): void {
  if (!value.trim()) throw new Error(`Executor ${field} must not be empty`);
}
