import { validateResponse } from "./protocolValidation.js";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { FastifyInstance } from "fastify";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import {
  conductorWebSocketPath,
  isConductorMessageType,
  type ConductorCommand,
  type ConductorMessageType,
  type ExecutorResponse,
  type ExecutorResponseMap,
} from "./conductorWebSocketProtocol.js";

export interface ConductorWebSocketConnection {
  readonly appName: string;
  /** Secret credential from the SDK connection path. Never log or persist it as plaintext. */
  readonly conductorKey: string;
  readonly request: IncomingMessage;
  readonly socket: WebSocket;
  send<TType extends ConductorMessageType>(command: ConductorCommand<TType>): void;
  close(code?: number, reason?: string): void;
}

export type ExecutorResponseHandlers = {
  [TType in ConductorMessageType]: (
    connection: ConductorWebSocketConnection,
    response: ExecutorResponseMap[TType],
  ) => void | Promise<void>;
};

/** Lifecycle and exhaustive response handlers supplied by the future control-plane implementation. */
export interface ConductorWebSocketHandlers {
  authorize(input: {
    appName: string;
    conductorKey: string;
    request: IncomingMessage;
  }): boolean | Promise<boolean>;
  connected(connection: ConductorWebSocketConnection): void | Promise<void>;
  heartbeat(connection: ConductorWebSocketConnection): void | Promise<void>;
  disconnected(
    connection: ConductorWebSocketConnection,
    code: number,
    reason: string,
  ): void | Promise<void>;
  invalidMessage(
    connection: ConductorWebSocketConnection,
    payload: unknown,
    error: Error,
  ): void | Promise<void>;
  error(connection: ConductorWebSocketConnection | null, error: Error): void | Promise<void>;
  responses: ExecutorResponseHandlers;
}

export interface ConductorWebSocketApi {
  close(): Promise<void>;
}

export class ConductorUpgradeError extends Error {
  constructor(
    readonly status: 403 | 503,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Attach the DBOS SDK-compatible WebSocket endpoint to Fastify's HTTP server.
 *
 * This adapter only owns upgrade, framing, envelope validation, and dispatch. Authentication policy,
 * correlation, persistence, recovery, and command semantics belong to the supplied handlers.
 */
export function registerConductorWebSocketApi(
  app: FastifyInstance,
  handlers: ConductorWebSocketHandlers,
): ConductorWebSocketApi {
  const server = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  let closed = false;

  const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const parameters = parseConnectionPath(request.url);
    if (!parameters) {
      return;
    }

    void authorizeAndUpgrade(server, handlers, request, socket, head, parameters).catch((error) => {
      rejectUpgrade(socket, 500, "Internal Server Error");
      void handlers.error(null, toError(error));
    });
  };

  app.server.on("upgrade", upgrade);

  return {
    async close(): Promise<void> {
      if (closed) {
        return;
      }
      closed = true;
      app.server.off("upgrade", upgrade);
      for (const socket of server.clients) {
        socket.terminate();
      }
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

async function authorizeAndUpgrade(
  server: WebSocketServer,
  handlers: ConductorWebSocketHandlers,
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  parameters: { appName: string; conductorKey: string },
): Promise<void> {
  let authorized: boolean;
  try {
    authorized = await handlers.authorize({ ...parameters, request });
  } catch (error) {
    const status = error instanceof ConductorUpgradeError ? error.status : 503;
    rejectUpgrade(socket, status, status === 403 ? "Forbidden" : "Service Unavailable");
    await handlers.error(null, toError(error));
    return;
  }
  if (!authorized) {
    rejectUpgrade(socket, 401, "Unauthorized");
    return;
  }

  server.handleUpgrade(request, socket, head, (webSocket) => {
    server.emit("connection", webSocket, request);
    attachConnection(webSocket, request, parameters, handlers);
  });
}

function attachConnection(
  socket: WebSocket,
  request: IncomingMessage,
  parameters: { appName: string; conductorKey: string },
  handlers: ConductorWebSocketHandlers,
): void {
  const connection: ConductorWebSocketConnection = {
    ...parameters,
    request,
    socket,
    send: (command) => {
      if (socket.readyState !== WebSocket.OPEN) {
        throw new Error("Cannot send a Conductor command over a closed WebSocket");
      }
      socket.send(JSON.stringify(command));
    },
    close: (code, reason) => socket.close(code, reason),
  };

  socket.on(
    "message",
    (data, isBinary) => void dispatchMessage(connection, data, isBinary, handlers),
  );
  socket.on("ping", () => settle(handlers.heartbeat(connection), connection, handlers));
  socket.on("close", (code, reason) => {
    settle(handlers.disconnected(connection, code, reason.toString("utf8")), connection, handlers);
  });
  socket.on("error", (error) => settle(handlers.error(connection, error), null, handlers));
  settle(handlers.connected(connection), connection, handlers);
}

async function dispatchMessage(
  connection: ConductorWebSocketConnection,
  data: RawData,
  isBinary: boolean,
  handlers: ConductorWebSocketHandlers,
): Promise<void> {
  let payload: unknown;
  try {
    if (isBinary) {
      throw new Error("Expected a UTF-8 JSON text frame");
    }
    payload = JSON.parse(rawDataToString(data));
    validateResponse(payload);
    if (!isResponseEnvelope(payload)) {
      throw new Error("Expected a DBOS executor response envelope");
    }
  } catch (error) {
    await handlers.invalidMessage(connection, payload, toError(error));
    return;
  }

  try {
    await dispatchResponse(connection, payload, handlers.responses);
  } catch (error) {
    await handlers.error(connection, toError(error));
  }
}

function dispatchResponse<TType extends ConductorMessageType>(
  connection: ConductorWebSocketConnection,
  response: ExecutorResponse<TType>,
  handlers: ExecutorResponseHandlers,
): void | Promise<void> {
  const handler = handlers[response.type] as (
    connection: ConductorWebSocketConnection,
    response: ExecutorResponse<TType>,
  ) => void | Promise<void>;
  return handler(connection, response);
}

function isResponseEnvelope(value: unknown): value is ExecutorResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const envelope = value as { type?: unknown; request_id?: unknown };
  return isConductorMessageType(envelope.type) && typeof envelope.request_id === "string";
}

function parseConnectionPath(
  requestUrl: string | undefined,
): { appName: string; conductorKey: string } | null {
  if (!requestUrl) {
    return null;
  }
  const pathname = new URL(requestUrl, "http://localhost").pathname;
  const pattern = conductorWebSocketPath
    .replace("{appName}", "([^/]+)")
    .replace("{conductorKey}", "([^/]+)");
  const match = new RegExp(`^${pattern}$`).exec(pathname);
  if (!match) {
    return null;
  }
  try {
    return { appName: decodeURIComponent(match[1]), conductorKey: decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}

function rawDataToString(data: RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf8");
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data).toString("utf8");
  }
  return data.toString("utf8");
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  if (socket.destroyed) {
    return;
  }
  socket.end(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function settle(
  result: void | Promise<void>,
  connection: ConductorWebSocketConnection | null,
  handlers: ConductorWebSocketHandlers,
): void {
  void Promise.resolve(result)
    .catch((error) => handlers.error(connection, toError(error)))
    .catch(() => undefined);
}
