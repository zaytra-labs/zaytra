export type SafeHttpErrorCode =
  "URL_INVALID" | "FORBIDDEN_NETWORK" | "DNS" | "CONNECT" | "TLS" | "TIMEOUT";

/** Failure of a guarded outbound request, classified for retry and logging decisions. */
export class SafeHttpError extends Error {
  constructor(
    readonly code: SafeHttpErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "SafeHttpError";
  }
}

const TLS_ERROR_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_SSL_WRONG_VERSION_NUMBER",
  "EPROTO",
]);

/** Maps a Node socket error to the transport class a caller retries or reports. */
export function classifyTransportError(error: unknown): SafeHttpError {
  if (error instanceof SafeHttpError) {
    return error;
  }
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (typeof code === "string") {
    if (TLS_ERROR_CODES.has(code) || code.startsWith("ERR_TLS") || code.startsWith("ERR_SSL")) {
      return new SafeHttpError("TLS", message, { cause: error });
    }
    if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
      return new SafeHttpError("DNS", message, { cause: error });
    }
    if (code === "ETIMEDOUT") {
      return new SafeHttpError("TIMEOUT", message, { cause: error });
    }
  }
  return new SafeHttpError("CONNECT", message, { cause: error });
}
