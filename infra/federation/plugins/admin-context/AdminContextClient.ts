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

  async resolve(input: {
    readonly accessToken: string;
    readonly organizationId?: string;
    readonly projectName?: string;
    readonly requestId: string;
  }): Promise<ResolvedAdminAccessContext | null> {
    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.serviceToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new AdminContextResolverError("Admin context resolver request failed", {
        cause: error,
      });
    }
    if (response.status === 401) {
      const body = await readBody(response);
      if (readErrorCode(body) === "ADMIN_CONTEXT_INVALID") {
        return null;
      }
      throw new AdminContextResolverError("Admin context resolver authentication failed", {
        statusCode: response.status,
        responseBody: body?.slice(0, MAX_RESPONSE_BODY),
      });
    }
    if (!response.ok) {
      throw new AdminContextResolverError(`Admin context resolver returned ${response.status}`, {
        statusCode: response.status,
        responseBody: (await readBody(response))?.slice(0, MAX_RESPONSE_BODY),
      });
    }
    return parseResolvedAdminAccessContextEnvelope(await response.json());
  }
}

/**
 * Resolver failure with the upstream status and a bounded body for diagnostics. `statusCode` is
 * deliberately not `status`: the gateway maps a `status` property onto its own HTTP response.
 */
export class AdminContextResolverError extends Error {
  readonly statusCode?: number;
  readonly responseBody?: string;
  constructor(
    message: string,
    options: { statusCode?: number; responseBody?: string; cause?: unknown },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "AdminContextResolverError";
    this.statusCode = options.statusCode;
    this.responseBody = options.responseBody;
  }
}

const MAX_RESPONSE_BODY = 2_000;

async function readBody(response: Response): Promise<string | undefined> {
  try {
    return await response.text();
  } catch {
    await discardResponse(response);
    return undefined;
  }
}

function readErrorCode(body: string | undefined): string | undefined {
  try {
    const value = JSON.parse(body ?? "") as unknown;
    return isRecord(value) && typeof value.code === "string" ? value.code : undefined;
  } catch {
    return undefined;
  }
}

async function discardResponse(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The body may already be consumed or locked by a failed read.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
