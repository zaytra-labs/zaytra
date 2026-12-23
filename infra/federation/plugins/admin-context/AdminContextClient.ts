import { AdminRequestError } from "./AdminRequestHeaders.js";
import {
  parseResolvedAdminAccessContextEnvelope,
  type ResolvedAdminAccessContext,
} from "@zaytra/request-context";

export class AdminContextClient {
  private readonly endpoint: URL;

  constructor(
    origin: string,
    private readonly serviceToken: string,
    private readonly timeoutMs = 5_000,
  ) {
    if (!origin || !serviceToken) {
      throw new Error("Admin context resolver configuration is required");
    }
    if (Buffer.byteLength(serviceToken, "utf8") < 32) {
      throw new Error("ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN must be at least 32 bytes");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
      throw new Error("ADMIN_CONTEXT_RESOLVE_TIMEOUT_MS must be an integer between 1 and 60000");
    }
    const parsedOrigin = new URL(origin);
    if (
      (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") ||
      parsedOrigin.username ||
      parsedOrigin.password
    ) {
      throw new Error("ADMIN_CONTEXT_RESOLVER_URL is invalid");
    }
    this.endpoint = new URL("/internal/admin-context/resolve", parsedOrigin);
  }

  /** Separate account path. No general admin context is minted for this operation. */
  async ownerRecovery(accessToken: string, input: unknown) {
    const response = await fetch(new URL("/internal/admin-context/owner-recovery", this.endpoint), {
      method: "POST",
      redirect: "error",
      headers: { authorization: `Bearer ${this.serviceToken}`, "content-type": "application/json" },
      body: JSON.stringify({ accessToken, input }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      if (response.status === 400) {
        throw new AdminRequestError(400, "INVALID_REQUEST");
      }
      if (response.status === 401) {
        const body = await response.json().catch(() => null);
        const code = body && typeof body === "object" && "code" in body ? body.code : undefined;
        if (code === "TOKEN_EXPIRED" || code === "TOKEN_INVALID") {
          throw new AdminRequestError(401, code);
        }
        throw new AdminRequestError(
          503,
          "AUTH_UNAVAILABLE",
          undefined,
          "RECOVERY_SERVICE_AUTH_FAILED",
        );
      }
      if (response.status === 403) {
        throw new AdminRequestError(403, "FORBIDDEN");
      }
      throw new AdminRequestError(503, "AUTH_UNAVAILABLE");
    }
    return response.json();
  }

  async resolve(input: {
    readonly accessToken: string;
    readonly organizationId?: string;
    readonly projectId?: string;
    readonly projectName?: string;
    readonly requestId: string;
  }): Promise<ResolvedAdminAccessContext> {
    const response = await fetch(this.endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${this.serviceToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.status === 200) {
      return parseResolvedAdminAccessContextEnvelope(body);
    }
    const code = body && typeof body === "object" && "code" in body ? body.code : undefined;
    if (
      response.status === 401 &&
      (code === "TOKEN_EXPIRED" ||
        code === "TOKEN_INVALID" ||
        code === "SESSION_INVALID" ||
        code === "GRANT_REVOKED")
    ) {
      throw new AdminRequestError(401, code);
    }
    if (
      response.status === 403 &&
      (code === "ADMIN_CONTEXT_SCOPE_INVALID" || code === "TENANT_SUSPENDED")
    ) {
      throw new AdminRequestError(403, code);
    }
    if (response.status === 401 && code === "UNAUTHORIZED") {
      throw new AdminRequestError(503, "AUTH_UNAVAILABLE", undefined, "AUTH_CONFIGURATION_ERROR");
    }
    // Never forward upstream bodies or arbitrary error codes to the browser or logger.
    const retry = response.headers.get("retry-after");
    const seconds = retry && /^\d{1,9}$/u.test(retry) ? retry : undefined;
    if (response.status === 429) {
      throw new AdminRequestError(429, "RATE_LIMITED", seconds);
    }
    throw new AdminRequestError(503, "AUTH_UNAVAILABLE", seconds);
  }
}
