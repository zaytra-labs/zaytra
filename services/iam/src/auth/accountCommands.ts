import { z } from "zod";
import type { AccountScope } from "./applicationOAuthPolicy.js";
import type { AuthMethodPolicy } from "./authMethods.js";
import { AUTH_FORM, credentialPassword, emailAddress, passwordField } from "./authMethods.js";
import type {
  ApplicationAuthAuditAction,
  ApplicationAuthAuditReasonCategory,
} from "../services/ApplicationAuthAuditService.js";
import type { ActiveApplicationTokenValidationResult } from "../services/ApplicationTokenValidationService.js";

export type AccountSubject = { channel: "headless"; grant: ActiveApplicationTokenValidationResult };

/** Internal only. A fresh setup session can configure its own factor, never an account grant. */
export type EnrollmentSubject = {
  channel: "headless";
  enrollment: { userId: string; sessionId: string; clientId: string };
};

export const ACCOUNT_OPERATIONS = {
  "two-factor/enable": { scope: "account.credentials.write", action: "factor_enable" },
  "two-factor/confirm": { scope: "account.credentials.write", action: "factor_confirm" },
  "two-factor/disable": { scope: "account.credentials.write", action: "factor_disable" },
  sessions: { scope: "account.sessions.read", action: "sessions_read" },
  "sessions/revoke": { scope: "account.sessions.revoke", action: "sessions_revoke" },
  "sessions/revoke-others": { scope: "account.sessions.revoke", action: "sessions_revoke" },
  "sessions/revoke-all": { scope: "account.sessions.revoke", action: "sessions_revoke" },
  "password/change": { scope: "account.credentials.write", action: "credentials_change" },
  "email/change": { scope: "account.credentials.write", action: "email_change" },
  "email/confirm": { scope: "account.credentials.write", action: "email_confirm" },
  "email/cancel": { scope: "account.credentials.write", action: "email_cancel" },
  "password/set": { scope: "account.credentials.write", action: "credentials_set" },
  "profile/update": { scope: "account.profile.write", action: "profile_update" },
} as const satisfies Record<string, { scope: AccountScope; action: ApplicationAuthAuditAction }>;

export type AccountOperation = keyof typeof ACCOUNT_OPERATIONS;

/** Platform profiles are edited through the Admin GraphQL API, not through the realm. */
export const APPLICATION_ACCOUNT_OPERATIONS: ReadonlySet<AccountOperation> = new Set([
  "profile/update",
]);

/** Two-factor authentication is offered to platform users only. */
export const PLATFORM_ACCOUNT_OPERATIONS: ReadonlySet<AccountOperation> = new Set([
  "two-factor/enable",
  "two-factor/confirm",
  "two-factor/disable",
]);

export function isAccountOperationAvailable(
  kind: "platform" | "application",
  operation: AccountOperation,
): boolean {
  return kind === "application"
    ? !PLATFORM_ACCOUNT_OPERATIONS.has(operation)
    : !APPLICATION_ACCOUNT_OPERATIONS.has(operation);
}

const profileName = z.string().trim().min(1).max(AUTH_FORM.nameMaxLength);

export function accountOperation(path: string): AccountOperation | undefined {
  return Object.hasOwn(ACCOUNT_OPERATIONS, path) ? (path as AccountOperation) : undefined;
}

export class AccountError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly reason: ApplicationAuthAuditReasonCategory = "invalid_request",
  ) {
    super(message);
  }
}

export function accountCommand(
  policy: AuthMethodPolicy,
  operation: AccountOperation,
  body: unknown,
) {
  const shape = z.discriminatedUnion("operation", [
    z.object({ operation: z.literal("two-factor/enable"), password: credentialPassword }).strict(),
    z.object({ operation: z.literal("two-factor/disable"), password: credentialPassword }).strict(),
    z
      .object({ operation: z.literal("two-factor/confirm"), code: z.string().regex(/^[0-9]{6}$/u) })
      .strict(),
    z.object({ operation: z.literal("sessions") }).strict(),
    z
      .object({ operation: z.literal("sessions/revoke"), sessionId: z.string().min(1).max(1024) })
      .strict(),
    z.object({ operation: z.literal("sessions/revoke-others") }).strict(),
    z.object({ operation: z.literal("sessions/revoke-all") }).strict(),
    z
      .object({
        operation: z.literal("password/change"),
        currentPassword: credentialPassword,
        newPassword: passwordField(policy.methods.password),
      })
      .strict(),
    z
      .object({
        operation: z.literal("email/change"),
        currentPassword: credentialPassword,
        newEmail: emailAddress.max(254),
        confirm_uri: z.string().url().max(2048).optional(),
      })
      .strict(),
    z
      .object({
        operation: z.literal("email/confirm"),
        ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
      })
      .strict(),
    z.object({ operation: z.literal("email/cancel") }).strict(),
    z
      .object({
        operation: z.literal("password/set"),
        newPassword: passwordField(policy.methods.password),
      })
      .strict(),
    z
      .object({
        operation: z.literal("profile/update"),
        // BR-8qp5: the first name is required; only the last name may be cleared.
        firstName: profileName,
        lastName: profileName.nullable(),
      })
      .strict(),
  ]);
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.hasOwn(body, "operation")
  ) {
    throw invalidAccountInput();
  }
  const result = shape.safeParse({ ...body, operation });
  if (!result.success) {
    throw invalidAccountInput();
  }
  return result.data;
}

export type AccountCommand = ReturnType<typeof accountCommand>;

export function invalidAccountInput() {
  return new AccountError(400, "invalid_request", "Invalid account request");
}
export function inactiveAccount() {
  return new AccountError(
    401,
    "invalid_token",
    "An active session in this realm is required",
    "session_missing",
  );
}
export function insufficientScope() {
  return new AccountError(
    403,
    "insufficient_scope",
    "The account operation requires additional permission",
    "insufficient_scope",
  );
}
