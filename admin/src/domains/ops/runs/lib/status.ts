export const RUN_STATUSES = [
  "ENQUEUED",
  "PENDING",
  "SUCCESS",
  "ERROR",
  "RETRIES_EXCEEDED",
  "MAX_RECOVERY_ATTEMPTS_EXCEEDED",
  "CANCELLED",
] as const;

export function runStatusVariant(status: string) {
  switch (status) {
    case "SUCCESS":
      return "success" as const;
    case "ERROR":
    case "RETRIES_EXCEEDED":
    case "MAX_RECOVERY_ATTEMPTS_EXCEEDED":
      return "error" as const;
    case "PENDING":
      return "info" as const;
    case "ENQUEUED":
      return "muted" as const;
    default:
      return "warning" as const;
  }
}

export function runStatusLabel(status: string) {
  return status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ");
}
