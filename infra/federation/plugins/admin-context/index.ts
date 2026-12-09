import { adminContextQuery } from "@zaytra/request-context";
import { CacheSession, closeCache, configureCache, getCache, startCache } from "@zaytra/cache";
import { getConfig } from "@zaytra/service-config";
import { createHash } from "node:crypto";
import { decodeJwt } from "jose";
import type { GatewayConfig, GatewayPlugin } from "@graphql-hive/gateway";
import { randomUUID } from "node:crypto";
import { GraphQLError } from "graphql";
import { createWebSocketRequest, isWebSocketGatewayContext } from "../WebSocketRequest.js";
import { AdminContextClient } from "./AdminContextClient.js";
import { AdminContextSigner } from "./AdminContextSigner.js";
import {
  ADMIN_REQUEST_ID_HEADER,
  parseAdminRequest,
  parseAdminRequestId,
  requestError,
} from "./AdminRequestHeaders.js";

type RequestIdConfig = Exclude<GatewayConfig["requestId"], boolean | undefined>;

const ADMIN_WEBSOCKET_HEADERS = new Set([
  "authorization",
  "traceparent",
  "tracestate",
  "user-agent",
  ADMIN_REQUEST_ID_HEADER,
  "x-project-name",
  "x-organization-id",
]);

/** Structural subset of the gateway logger (Hive `Logger`); optional when logging is disabled. */
export interface GatewayFailureLogger {
  error(attrs: Record<string, any>, message: string): void;
  warn(attrs: Record<string, any>, message: string): void;
}

export function createAdminContextPlugin(options: { logger?: GatewayFailureLogger } = {}) {
  // The admin context is cached with IAM tags: tag versions live in the business database; the
  // version pool and the channel listener take credentials from the gateway's `PG*` environment.
  configureCache({ ...getConfig().cache, database: {} });
  void startCache();
  const client = new AdminContextClient(
    required("ADMIN_CONTEXT_RESOLVER_URL"),
    required("ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN"),
    Number(process.env.ADMIN_CONTEXT_RESOLVE_TIMEOUT_MS ?? 5_000),
  );
  const signer = new AdminContextSigner(
    required("ADMIN_CONTEXT_ACTIVE_KID"),
    required("ADMIN_CONTEXT_PRIVATE_KEY"),
  );
  const generatedRequestIds = new WeakMap<Request, string>();
  const contexts = new WeakMap<Request, string>();
  const requestTimestamps = new WeakMap<Request, number>();
  const requestId: RequestIdConfig = {
    headerName: ADMIN_REQUEST_ID_HEADER,
    generateRequestId({ request }) {
      const value = globalThis.crypto.randomUUID();
      generatedRequestIds.set(request, value);
      requestTimestamps.set(request, Date.now());
      return value;
    },
  };
  const plugin: GatewayPlugin = {
    async onRequest({ request, fetchAPI, endResponse }) {
      if (new URL(request.url).pathname === "/health") {
        return;
      }
      if (!requestTimestamps.has(request)) {
        requestTimestamps.set(request, Date.now());
      }
      try {
        const signedContext = await resolveRequest(
          request,
          generatedRequestIds.get(request),
          false,
        );
        if (signedContext) {
          contexts.set(request, signedContext);
        }
      } catch (error) {
        const known = error as {
          status?: number;
          code?: string;
        };
        const status = known.status ?? 503;
        const code = known.code ?? "ADMIN_CONTEXT_UNAVAILABLE";
        if (status >= 500) logResolveFailure(error, code, status, request);
        endResponse(
          new fetchAPI.Response(
            JSON.stringify({
              data: null,
              errors: [{ message: code, extensions: { code } }],
            }),
            {
              status,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
    },
    async onContextBuilding({ context, extendContext }) {
      if (!isWebSocketGatewayContext(context)) {
        return;
      }

      try {
        const request = createWebSocketRequest(context.connectionParams, ADMIN_WEBSOCKET_HEADERS);
        const requestId = parseAdminRequestId(request) ?? randomUUID();
        request.headers.set(ADMIN_REQUEST_ID_HEADER, requestId);
        requestTimestamps.set(request, Date.now());
        const signedContext = await resolveRequest(request, requestId, true);
        if (!signedContext) {
          throw new Error("Admin WebSocket context is unavailable");
        }
        contexts.set(request, signedContext);
        extendContext({ request });
      } catch (error) {
        if ((error as { status?: number }).status === undefined)
          logResolveFailure(error, "ADMIN_CONTEXT_UNAVAILABLE", 503);
        throw websocketError(error, "ADMIN_CONTEXT_UNAVAILABLE");
      }
    },
    // The version pool and the channel listener connection: a busy socket would keep the process
    // alive after shutdown.
    onDispose: () => closeCache(),
  };

  function logResolveFailure(error: unknown, code: string, status: number, request?: Request) {
    try {
      const upstream = error as { statusCode?: unknown; responseBody?: unknown };
      options.logger?.error(
        {
          operation: "admin_context.resolve",
          result_code: code,
          status_code: status,
          upstream_status_code: upstream.statusCode,
          response_body: upstream.responseBody,
          request_id: request
            ? (parseAdminRequestId(request) ?? generatedRequestIds.get(request))
            : undefined,
          error,
        },
        "Admin context resolution failed",
      );
    } catch {
      // A logging sink cannot change the gateway response.
    }
  }

  async function resolveRequest(
    request: Request,
    fallbackRequestId: string | undefined,
    requireAccessToken: boolean,
  ): Promise<string | undefined> {
    const parsed = parseAdminRequest(request);
    if (!parsed.accessToken) {
      if (!requireAccessToken) {
        return undefined;
      }
      throw requestError(401, "ADMIN_ACCESS_TOKEN_REQUIRED", "An admin access token is required");
    }
    const accessToken = parsed.accessToken;
    const requestId = parseAdminRequestId(request) ?? fallbackRequestId;
    if (!requestId) {
      throw new Error("Gateway request ID is unavailable");
    }
    let payload: ReturnType<typeof decodeJwt>;
    try {
      payload = decodeJwt(parsed.accessToken);
    } catch {
      throw requestError(401, "ADMIN_CONTEXT_INVALID", "Invalid access token");
    }
    if (
      typeof payload.sub !== "string" ||
      typeof payload.sid !== "string" ||
      typeof payload.exp !== "number" ||
      payload.exp * 1000 <= Date.now()
    )
      throw requestError(401, "ADMIN_CONTEXT_INVALID", "Invalid access token");
    const args = {
      tokenHash: createHash("sha256").update(parsed.accessToken).digest("base64url"),
      sub: payload.sub,
      sid: payload.sid,
      organizationId: parsed.organizationId ?? null,
      projectName: parsed.projectName ?? null,
    };
    const context = await CacheSession.run(() =>
      getCache().get(adminContextQuery, args, async () => {
        getCache().expireAt(payload.exp! * 1000);
        const value = await client.resolve({
          accessToken,
          ...(parsed.organizationId ? { organizationId: parsed.organizationId } : {}),
          ...(parsed.projectName ? { projectName: parsed.projectName } : {}),
          requestId,
        });
        if (!value)
          throw requestError(401, "ADMIN_CONTEXT_INVALID", "Invalid admin access context");
        return value;
      }),
    );
    if (!context) {
      throw requestError(401, "ADMIN_CONTEXT_INVALID", "Invalid admin access context");
    }
    return signer.sign(context, requestId);
  }

  return {
    plugin,
    requestId,
    contextFor(request: Request): string | undefined {
      return contexts.get(request);
    },
    requestTimestampFor(request: Request): string | undefined {
      const timestamp = requestTimestamps.get(request);
      return timestamp === undefined ? undefined : String(timestamp);
    },
  };
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function websocketError(error: unknown, fallbackCode: string): GraphQLError {
  const known = error as { code?: string };
  const code = known.code ?? fallbackCode;
  return new GraphQLError(code, { extensions: { code } });
}
