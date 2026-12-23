import { z } from "zod";
import { KernelError, type BrokerCallContext } from "@zaytra/service-runtime";

const reference = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.number().int().nonnegative();
const provider = z.enum(["google", "facebook"]);
const method = z.enum(["password", "email_otp", "phone_otp"]);
const transaction = z.strictObject({
  source: z.uuid(),
  xid: z
    .string()
    .regex(/^[1-9][0-9]{0,19}$/)
    .refine((value) => value.length < 20 || value <= "18446744073709551615"),
});
const base = {
  schemaVersion: z.literal(1),
  eventId: z.uuid(),
};

const failure = z.enum([
  "provider_email_missing",
  "provider_disabled",
  "registration_disabled",
  "implicit_linking_blocked",
  "email_mismatch",
  "account_conflict",
  "session_missing",
  "session_not_fresh",
  "last_login_method",
  "callback_state_invalid",
  "provider_error",
  "linking_failed",
  "invalid_request",
  "insufficient_scope",
  "invalid_credentials",
  "verification_required",
  "user_exists",
  "user_blocked",
  "rate_limited",
  "transaction_expired",
  "delivery_unavailable",
  "invalid_client",
  "access_denied",
  "unavailable",
  "unknown",
]);

const action = z.enum([
  "provider_callback",
  "sessions_read",
  "sessions_revoke",
  "credentials_change",
  "credentials_set",
  "profile_update",
  "email_change",
  "email_confirm",
  "email_cancel",
  "connections_read",
  "account_link",
  "account_unlink",
  "transaction_start",
  "factor_challenge",
  "sign_in",
  "sign_up",
  "otp_request",
  "password_reset_request",
  "password_reset",
  "email_verification_resend",
  "logout",
  "factor_enable",
  "factor_confirm",
  "factor_disable",
  "factor_recovery",
  "oauth_exchange",
  "oauth_refresh",
  "oauth_revoke",
  "oauth_introspect",
  "oauth_userinfo",
  "email_verify",
  "reset_link",
  "social_start",
  "social_launch",
  "social_return",
  "link_start",
  "link_launch",
  "operator_invitation_accept",
  "operator_bootstrap",
  "operator_admission",
]);

const attempt = {
  ...base,
  attemptId: z.uuid(),
  mode: z.enum(["platform", "ops", "application"]),
  realmKind: z.enum(["platform", "application"]),
  providerEntered: z.boolean(),
};

const boundary = z.strictObject({
  ...attempt,
  category: z.literal("auth_boundary"),
  phase: z.literal("rejected"),
  action: z.literal("auth_boundary"),
  providerEntered: z.literal(false),
  actorType: z.literal("anonymous"),
  outcome: z.literal("failure"),
  reasonCategory: failure,
  safeDiff: z.strictObject({ channel: z.literal("boundary") }),
});

const authentication = z.strictObject({
  ...attempt,
  category: z.enum(["application_auth_security", "platform_auth_security"]),
  realmId: z.uuid(),
  keyVersion: z.number().int().positive(),
  organizationId: z.uuid().optional(),
  applicationId: z.uuid().optional(),
  actorType: z.enum(["anonymous", "application_user", "platform_user"]),
  actorId: reference.optional(),
  safeDiff: z.strictObject({
    channel: z.enum(["headless", "oauth", "callback", "ops", "platform"]),
    clientId: reference.optional(),
    method: method.or(z.enum(["social", "two_factor"])).optional(),
    provider: provider.optional(),
  }),
});

const start = authentication.extend({
  phase: z.literal("started"),
  action,
  outcome: z.literal("started"),
  reasonCategory: z.literal("started"),
  providerEntered: z.literal(false),
});
const result = authentication.extend({
  phase: z.literal("result"),
  action,
  outcome: z.enum(["success", "failure"]),
  reasonCategory: failure.or(z.literal("success")),
  affected: count.optional(),
});
const pending = {
  outcome: z.literal("pending"),
  reasonCategory: z.literal("pending"),
  transaction,
};
const effect = authentication.extend({
  ...pending,
  phase: z.literal("effect"),
  action: z.enum([
    "identity_created",
    "session_created",
    "sessions_closed",
    "account_attached",
    "account_detached",
    "account_changed",
    "password_replaced",
    "backup_consumed",
    "grant_issued",
    "grant_refreshed",
    "replay_revoked",
  ]),
  affected: count.optional(),
});

const identifier = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/);
const administration = z.strictObject({
  ...base,
  phase: z.literal("administration"),
  occurredAt: z.iso.datetime(),
  category: z.enum(["application_auth_admin", "iam_resource_admin"]),
  action: z.enum([
    "application_create",
    "application_update",
    "application_archive",
    "auth_configuration_update",
    "auth_realm_enabled_set",
    "auth_method_update",
    "provider_configure",
    "provider_update",
    "provider_credentials_rotate",
    "provider_credentials_delete",
    "provider_validate",
    "oauth_client_create",
    "oauth_client_update",
    "oauth_client_enabled_set",
    "oauth_client_secret_rotate",
    "application_user_block",
    "application_user_unblock",
    "application_user_sessions_revoke_all",
    "application_user_account_unlink",
    "application_user_privacy_delete",
  ]),
  organizationId: z.uuid().nullable(),
  applicationId: z.uuid().nullable(),
  actorType: z.enum(["platform_admin", "external_service", "anonymous"]),
  actorId: reference.nullable(),
  requestId: reference,
  targetId: reference.optional(),
  targetType: z.enum([
    "application",
    "auth_configuration",
    "auth_method",
    "provider",
    "oauth_client",
    "application_user",
    "linked_account",
  ]),
  safeDiff: z.strictObject({
    clientType: z.literal("confidential").optional(),
    environment: z.enum(["development", "production"]).optional(),
    enabled: z.boolean().optional(),
    skipConsent: z.boolean().optional(),
    redirectUriCount: count.optional(),
    changedFields: z
      .array(
        z.enum([
          "name",
          "environment",
          "redirectUris",
          "enabled",
          "skipConsent",
          "clientSecret",
          "archived",
          "displayName",
          "description",
          "realmEnabled",
          "registrationMode",
          "emailVerificationRequired",
          "accessTokenTtlSeconds",
          "idTokenTtlSeconds",
          "refreshTokenTtlSeconds",
          "sessionTtlSeconds",
          "defaultLocale",
          "trustedOrigins",
          "emailDelivery",
          "credentials",
          "scopes",
          "status",
          "sessions",
          "linkedAccount",
        ]),
      )
      .max(32)
      .optional(),
    status: z.enum(["active", "blocked", "archived"]).optional(),
    provider: provider.optional(),
    methodId: method.optional(),
    enabledCapabilities: z
      .array(z.enum(["sign_in", "sign_up", "password_reset"]))
      .max(3)
      .optional(),
    enabledMethods: z.array(method).max(3).optional(),
    trustedOriginCount: count.optional(),
    scopeCount: count.optional(),
    revokedCount: count.optional(),
    blockedByServiceLinkedBinding: z.boolean().optional(),
    resourceKind: z.literal("application").optional(),
    linkedService: identifier.optional(),
    linkedOwnerType: identifier.optional(),
    serviceLinkedBindingCreated: z.boolean().optional(),
  }),
});

const adminFailure = administration.extend({
  outcome: z.literal("failure"),
  reasonCategory: z.enum([
    "authorization",
    "unauthenticated",
    "forbidden",
    "scope_not_found",
    "client_not_found",
    "target_not_found",
    "invalid_input",
    "invalid_uri",
    "first_party_required",
    "invalid_client_state",
    "invalid_target_state",
    "audit_unavailable",
    "internal_error",
  ]),
});
const adminChange = administration.extend({
  ...pending,
  organizationId: z.uuid(),
  applicationId: z.uuid(),
  actorId: reference,
});

const providerValidation = administration.extend({
  category: z.literal("application_auth_admin"),
  action: z.literal("provider_validate"),
  targetType: z.literal("provider"),
  actorType: z.literal("platform_admin"),
  actorId: reference,
  organizationId: z.uuid(),
  applicationId: z.uuid(),
  outcome: z.literal("success"),
  reasonCategory: z.literal("success"),
  safeDiff: z.strictObject({ provider }),
});

const command = administration.extend({
  category: z.literal("application_auth_admin"),
  commandAttemptId: z.uuid(),
  actorType: z.enum(["platform_admin", "external_service"]),
  actorId: reference,
  organizationId: z.uuid(),
  applicationId: z.uuid(),
});
const commandStart = command.extend({
  outcome: z.literal("started"),
  reasonCategory: z.literal("started"),
  safeDiff: z.strictObject({}),
});
const commandSuccess = command.extend({
  outcome: z.literal("success"),
  reasonCategory: z.literal("success"),
});
const commandRefusal = command.extend({
  outcome: z.literal("failure"),
  reasonCategory: adminFailure.shape.reasonCategory.or(z.enum(["rolled_back", "skipped"])),
  safeDiff: z.strictObject({}),
});

const securityEvent = z
  .union([
    start,
    result,
    effect,
    boundary,
    adminFailure,
    adminChange,
    providerValidation,
    commandStart,
    commandSuccess,
    commandRefusal,
  ])
  .refine((e) => {
    if (e.phase === "administration") {
      if (
        e.action === "provider_validate" &&
        (e.outcome === "pending" || "commandAttemptId" in e)
      ) {
        return false;
      }
      if ("commandAttemptId" in e) {
        return (e.outcome === "started") === (e.eventId === e.commandAttemptId);
      }
      return (
        (e.actorType === "anonymous") === (e.actorId === null) &&
        (e.category !== "iam_resource_admin" ||
          (e.action === "application_create" && e.actorType === "external_service"))
      );
    }
    if ((e.phase === "started" || e.phase === "rejected") !== (e.eventId === e.attemptId)) {
      return false;
    }
    const application = e.mode === "application";
    if (e.realmKind !== (application ? "application" : "platform")) {
      return false;
    }
    if (e.phase === "rejected") {
      return true;
    }
    const userType = application ? "application_user" : "platform_user";
    if (e.phase === "result") {
      if (e.outcome === "failure" && e.reasonCategory === "success") {
        return false;
      }
      const challenged =
        e.reasonCategory === "verification_required" &&
        (e.action === "factor_challenge" || e.action === "sign_up");
      if (e.outcome === "success" && e.reasonCategory !== "success" && !challenged) {
        return false;
      }
    }
    return (
      e.category === (application ? "application_auth_security" : "platform_auth_security") &&
      application === !!e.organizationId &&
      application === !!e.applicationId &&
      e.actorType === (e.actorId ? userType : "anonymous")
    );
  });

export type IamSecurityEvent = z.infer<typeof securityEvent>;

export function iamCaller(context: BrokerCallContext) {
  return (
    context.caller.kind === "action" &&
    context.caller.service === "iam" &&
    !context.app &&
    !context.adminContext &&
    !context.eventHandler
  );
}

const probe = z.strictObject({ instanceId: z.string().min(1) });
const input = probe.extend({ event: securityEvent });

export function iamSecurityInput(raw: unknown, ctx: BrokerCallContext, instanceId: string) {
  if (!iamCaller(ctx) || !instanceId?.trim()) {
    throw new KernelError("IAM_AUDIT_FORBIDDEN", "IAM_AUDIT_FORBIDDEN");
  }
  const parsed = input.safeParse(raw);
  if (!parsed.success || parsed.data.instanceId !== instanceId) {
    throw new KernelError("IAM_AUDIT_INVALID", "IAM_AUDIT_INVALID");
  }
  return parsed.data.event;
}

export function authorizeProbe(raw: unknown, ctx: BrokerCallContext, instanceId: string) {
  const request = probe.safeParse(raw);
  if (
    !iamCaller(ctx) ||
    !instanceId?.trim() ||
    !request.success ||
    request.data.instanceId !== instanceId
  ) {
    throw new KernelError("IAM_AUDIT_FORBIDDEN", "IAM_AUDIT_FORBIDDEN");
  }
}
