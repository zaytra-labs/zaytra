const knownCodes = new Set([
  "BROKER_TRANSPORT_ERROR",
  "BROKER_DEADLINE_EXCEEDED",
  "BROKER_UNAVAILABLE",
  "BROKER_HTTP_ERROR",
  "BROKER_PROTOCOL_ERROR",
  "BROKER_ROUTE_ERROR",
  "BROKER_INTERNAL_ERROR",
  "IAM_AUDIT_DEADLINE",
  "IAM_AUDIT_CONFLICT",
  "IAM_AUDIT_ATTEMPT_MISMATCH",
]);

// Database exceptions can include the SQL and its parameters. Only return
// recognized categories, including the driver cause wrapped by Drizzle.
export function auditFailureCode(error: unknown): string {
  for (let depth = 0; depth < 3 && error instanceof Error; depth++) {
    if (
      "code" in error &&
      typeof error.code === "string" &&
      (knownCodes.has(error.code) || /^[0-9]{2}[0-9A-Z]{3}$/.test(error.code))
    ) {
      return error.code;
    }
    if (
      error.message === "Connection terminated due to connection timeout" ||
      error.message === "timeout exceeded when trying to connect"
    ) {
      return "AUDIT_CONNECTION_TIMEOUT";
    }
    if (error.message === "Missing Audit protections") {
      return "AUDIT_PROTECTIONS_MISSING";
    }
    if (error.message === "IAM_AUDIT_STATUS_MISMATCH") {
      return error.message;
    }
    if (error.name === "ZodError") {
      return "INVALID_REPLY";
    }
    error = error.cause;
  }
  return "AUDIT_STORAGE_ERROR";
}
