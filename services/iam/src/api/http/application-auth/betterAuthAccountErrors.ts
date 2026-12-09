import type { ApplicationAuthAuditReasonCategory } from "../../../services/ApplicationAuthAuditService.js";

/** Audit reason of a Better Auth account link/unlink error code. */
export function mapBetterAuthAccountError(code: string | null): ApplicationAuthAuditReasonCategory {
  switch (code?.toUpperCase()) {
    case "SESSION_NOT_FRESH":
      return "session_not_fresh";
    case "FAILED_TO_UNLINK_LAST_ACCOUNT":
      return "last_login_method";
    case "ACCOUNT_NOT_FOUND":
      return "invalid_request";
    case "LINKING_DIFFERENT_EMAILS_NOT_ALLOWED":
      return "email_mismatch";
    case "LINKING_FAILED":
      return "linking_failed";
    default:
      return "unknown";
  }
}
