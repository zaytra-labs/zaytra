import { measureAuthorization } from "@zaytra/rbac";
import type { GatewayConfig, GatewayPlugin } from "@graphql-hive/gateway";
import { AdminContextClient } from "./AdminContextClient.js";
import { AdminContextSigner } from "./AdminContextSigner.js";
import {
  ADMIN_REQUEST_ID_HEADER,
  parseAdminRequest,
  parseAdminRequestId,
  AdminRequestError,
} from "./AdminRequestHeaders.js";

type RequestIdConfig = Exclude<GatewayConfig["requestId"], boolean | undefined>;

/** Structural subset of the gateway logger (Hive `Logger`); optional when logging is disabled. */
export interface GatewayFailureLogger {
  error(attrs: Record<string, any>, message: string): void;
  warn(attrs: Record<string, any>, message: string): void;
}

export function createAdminContextPlugin(options: { logger?: GatewayFailureLogger } = {}) {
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
  // Only the isolated gateway preload supplies a clock. Never derive admission time from client headers.
  const admissionTime =
    (globalThis as typeof globalThis & { zaytraAdmissionClock?: () => number })
      .zaytraAdmissionClock ?? Date.now;
  const requestTimestamps = new WeakMap<Request, number>();
  const requestId: RequestIdConfig = {
    headerName: ADMIN_REQUEST_ID_HEADER,
    generateRequestId({ request }) {
      const value = globalThis.crypto.randomUUID();
      generatedRequestIds.set(request, value);
      requestTimestamps.set(request, admissionTime());
      return value;
    },
  };
  const plugin: GatewayPlugin = {
    async onRequest({ request, fetchAPI, endResponse }) {
      if (new URL(request.url).pathname === "/health") {
        return;
      }
      if (!requestTimestamps.has(request)) {
        requestTimestamps.set(request, admissionTime());
      }
      try {
        if (request.headers.has("x-zaytra-owner-recovery")) {
          // Terminate here. Never combine a recovery decision with ordinary GraphQL execution.
          const parsed = parseAdminRequest(request);
          if (!parsed.accessToken) {
            throw new AdminRequestError(401, "TOKEN_INVALID");
          }
          if (parsed.organizationId || parsed.projectId || parsed.projectName) {
            throw new AdminRequestError(403, "FORBIDDEN");
          }
          const input = await accountOperation(request);
          const result = await client.ownerRecovery(parsed.accessToken, input);
          endResponse(
            new fetchAPI.Response(JSON.stringify(result), {
              headers: {
                "content-type": "application/json",
                "cache-control": "no-store",
                "x-content-type-options": "nosniff",
                "referrer-policy": "no-referrer",
              },
            }),
          );
          return;
        }
        const signedContext = await resolveRequest(request, generatedRequestIds.get(request));
        if (signedContext) {
          contexts.set(request, signedContext);
        }
      } catch (error) {
        const { status, code, retryAfter, logCode } =
          error instanceof AdminRequestError
            ? error
            : new AdminRequestError(503, "AUTH_UNAVAILABLE");
        if (status >= 500) {
          logResolveFailure(logCode, status, request);
        }
        endResponse(
          new fetchAPI.Response(
            JSON.stringify({
              data: null,
              errors: [{ message: code, extensions: { code } }],
            }),
            {
              status,
              headers: {
                "content-type": "application/json",
                "cache-control": "no-store",
                "x-zaytra-execution": "rejected",
                ...(retryAfter === undefined ? {} : { "retry-after": retryAfter }),
              },
            },
          ),
        );
      }
    },
  };

  function logResolveFailure(code: string, status: number, request?: Request) {
    try {
      options.logger?.error(
        {
          operation: "admin_context.resolve",
          result_code: code,
          status_code: status,
          request_id: request
            ? (parseAdminRequestId(request) ?? generatedRequestIds.get(request))
            : undefined,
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
  ): Promise<string | undefined> {
    const parsed = parseAdminRequest(request);
    if (!parsed.accessToken) {
      return undefined;
    }
    const accessToken = parsed.accessToken;
    const requestId = parseAdminRequestId(request) ?? fallbackRequestId;
    if (!requestId) {
      throw new Error("Gateway request ID is unavailable");
    }
    // A cached result (or a shared in-flight request) could survive a revocation commit.
    return measureAuthorization("gateway", async () => {
      const context = await client.resolve({
        accessToken,
        organizationId: parsed.organizationId,
        projectId: parsed.projectId,
        projectName: parsed.projectName,
        requestId,
      });
      return signer.sign(context, requestId);
    });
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

export async function accountOperation(request: Request) {
  const invalid = () => new AdminRequestError(400, "INVALID_REQUEST");
  if (
    request.method !== "POST" ||
    request.headers.get("x-zaytra-owner-recovery") !== "1" ||
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")
  ) {
    throw invalid();
  }
  const reader = request.body?.getReader();
  if (!reader) {
    throw invalid();
  }
  const bytes = new Uint8Array(4096);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read().catch(() => {
      throw invalid();
    });
    if (done) {
      break;
    }
    if (length + value.length > bytes.length) {
      await reader.cancel().catch(() => undefined);
      throw invalid();
    }
    bytes.set(value, length);
    length += value.length;
  }
  try {
    const input = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)),
    );
    const fields = Object.keys(input).sort().join(",");
    if (input.operation === "list" && fields === "operation") {
      return input;
    }
    if (
      typeof input.organizationId === "string" &&
      input.organizationId.length <= 512 &&
      input.organizationId.trim()
    ) {
      if (input.operation === "balance" && fields === "operation,organizationId") {
        return input;
      }
      if (
        input.operation === "payment" &&
        fields === "commandKey,operation,organizationId" &&
        typeof input.commandKey === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          input.commandKey,
        )
      ) {
        return input;
      }
    }
  } catch {
    throw invalid();
  }
  throw invalid();
}
