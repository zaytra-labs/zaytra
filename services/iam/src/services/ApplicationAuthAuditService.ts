import { AsyncLocalStorage } from "node:async_hooks";
import type { Database } from "../infrastructure/db/database.js";
import type { AuthRealm } from "../auth/AuthScope.js";
import { createHmac, randomUUID } from "node:crypto";
import { reportSecuritySignal, type Logger } from "@zaytra/service-runtime";
import type { ApplicationAuthProviderName } from "../auth/applicationSocialProviders.js";
import type { ApplicationAuthSecretService } from "./ApplicationAuthSecretService.js";

export const APPLICATION_AUTH_AUDIT_PORT = Symbol.for("zaytra.iam.application-auth-audit-port");

export type ApplicationAuthAuditAction =
  | "provider_callback"
  | "sessions_read"
  | "sessions_revoke"
  | "credentials_change"
  | "credentials_set"
  | "profile_update"
  | "email_change"
  | "email_confirm"
  | "email_cancel"
  | "connections_read"
  | "account_link"
  | "account_unlink"
  | "transaction_start"
  | "factor_challenge"
  | "sign_in"
  | "sign_up"
  | "otp_request"
  | "password_reset_request"
  | "password_reset"
  | "email_verification_resend"
  | "logout"
  | "factor_enable"
  | "factor_confirm"
  | "factor_disable"
  | "factor_recovery"
  | "oauth_exchange"
  | "oauth_refresh"
  | "oauth_revoke"
  | "oauth_introspect"
  | "oauth_userinfo"
  | "email_verify"
  | "reset_link"
  | "social_start"
  | "social_launch"
  | "social_return"
  | "link_start"
  | "link_launch"
  | "operator_invitation_accept"
  | "operator_bootstrap"
  | "operator_admission"
  | "auth_boundary";

export type ApplicationAuthAuditChannel =
  "headless" | "oauth" | "callback" | "ops" | "platform" | "boundary";

/** Sign-in method; never the identifier itself. */
export type ApplicationAuthAuditMethod =
  "password" | "email_otp" | "phone_otp" | "social" | "two_factor";

export type ApplicationAuthAuditReasonCategory =
  | "success"
  | "provider_email_missing"
  | "provider_disabled"
  | "registration_disabled"
  | "implicit_linking_blocked"
  | "email_mismatch"
  | "account_conflict"
  | "session_missing"
  | "session_not_fresh"
  | "last_login_method"
  | "callback_state_invalid"
  | "provider_error"
  | "linking_failed"
  | "invalid_request"
  | "insufficient_scope"
  | "invalid_credentials"
  | "verification_required"
  | "user_exists"
  | "user_blocked"
  | "rate_limited"
  | "transaction_expired"
  | "delivery_unavailable"
  | "invalid_client"
  | "access_denied"
  | "unavailable"
  | "unknown";

export type AuthSecurityEffect =
  | "identity_created"
  | "session_created"
  | "sessions_closed"
  | "account_attached"
  | "account_detached"
  | "account_changed"
  | "password_replaced"
  | "backup_consumed"
  | "grant_issued"
  | "grant_refreshed"
  | "replay_revoked";

type Mode = "platform" | "ops" | "application";
type Outcome = "success" | "failure";
export type AuditDetails = {
  action: ApplicationAuthAuditAction;
  channel: ApplicationAuthAuditChannel;
  method?: ApplicationAuthAuditMethod;
  provider?: ApplicationAuthProviderName;
  clientId?: string;
  actorId?: string;
};

type Result = {
  outcome: Outcome;
  reasonCategory: ApplicationAuthAuditReasonCategory;
};

export type RecordApplicationAuthAuditEventInput = Omit<AuditDetails, "channel"> &
  Result & {
    realm: AuthRealm;
    secretKeyVersion: number;
    requestId: string;
    channel?: ApplicationAuthAuditChannel;
  };

type AuditScope =
  | {
      category: "application_auth_security";
      organizationId: string;
      applicationId: string;
      actorType: "anonymous" | "application_user";
    }
  | { category: "platform_auth_security"; actorType: "anonymous" | "platform_user" }
  | { category: "auth_boundary"; actorType: "anonymous" };

export type ApplicationAuthAuditEvent = AuditScope & {
  eventId: string;
  attemptId: string;
  schemaVersion: 1;
  mode: Mode;
  realmId?: string;
  realmKind: AuthRealm["kind"];
  keyVersion?: number;
  action: ApplicationAuthAuditAction | AuthSecurityEffect;
  phase: "started" | "result" | "effect" | "rejected";
  outcome: Outcome | "started" | "pending";
  reasonCategory: ApplicationAuthAuditReasonCategory | "started" | "pending";
  actorId?: string;
  affected?: number;
  providerEntered: boolean;
  safeDiff: Readonly<{
    provider?: ApplicationAuthProviderName;
    channel: ApplicationAuthAuditChannel;
    clientId?: string;
    method?: ApplicationAuthAuditMethod;
  }>;
};

/** Audit must acknowledge a pending effect before the supplied IAM transaction may commit. */
export interface ApplicationAuthAuditPort {
  assertReady(): Promise<void>;
  append(event: ApplicationAuthAuditEvent, tx?: Database): Promise<void>;
}

export interface AuditAttempt {
  run<T>(operation: () => Promise<T>): Promise<T>;
  finish(status: number): Promise<void>;
}

interface Pending {
  realmId: string;
  details: AuditDetails;
  providerEntered: boolean;
  result?: Result;
  affected?: number;
  effectFailed?: boolean;
  effect(
    tx: Database,
    action: AuthSecurityEffect,
    userId: string,
    evidence?: Evidence,
  ): Promise<void>;
}

// The public HTTP boundary owns the attempt. Nested provider calls can identify an
// actor or stage an effect, but cannot independently declare a login successful.
const attempts = new AsyncLocalStorage<Pending>();

/** Only the official before hook can mark entry into a Better Auth endpoint. */
export function markProviderEntry(realmId: string) {
  const attempt = attempts.getStore();
  if (attempt?.realmId === realmId) {
    attempt.providerEntered = true;
  }
}

export function identifyAuthActor(realmId: string, userId: string) {
  const attempt = attempts.getStore();
  if (attempt?.realmId === realmId) {
    attempt.details.actorId = userId;
  }
}

export function auditRevocation(affected: number, actorId?: string) {
  const attempt = attempts.getStore();
  if (attempt) {
    attempt.affected = affected;
    if (actorId) {
      attempt.details.actorId = actorId;
    }
  }
}

export function rejectAuthAttempt(reasonCategory: ApplicationAuthAuditReasonCategory) {
  const attempt = attempts.getStore();
  if (attempt) {
    // Exhausting the retry budget changes the HTTP response, not the cause.
    if (reasonCategory === "transaction_expired" && attempt.result?.outcome === "failure") {
      return;
    }
    attempt.result = { outcome: "failure", reasonCategory };
  }
}

export function selectAuditAction(action: ApplicationAuthAuditAction) {
  const attempt = attempts.getStore();
  if (attempt) {
    attempt.details.action = action;
  }
}

export function identifyAuthClient(clientId: string) {
  const attempt = attempts.getStore();
  if (attempt) {
    attempt.details.clientId = clientId;
  }
}

interface Evidence {
  affected?: number;
}

export function recordAuthEffect(
  tx: Database,
  realmId: string,
  action: AuthSecurityEffect,
  userId: string,
  evidence?: Evidence,
) {
  const attempt = attempts.getStore();
  // Internal maintenance and DBOS commands have their own primary facts.
  if (!attempt) {
    return;
  }
  if (attempt.realmId !== realmId) {
    attempt.effectFailed = true;
    throw new Error("Security event realm mismatch");
  }
  return attempt.effect(tx, action, userId, evidence);
}

// A provider may translate an adapter exception to a normal refusal inside an
// outer transaction. The transaction owner must still propagate a failed write.
export function assertAuthEffectsRecorded() {
  if (attempts.getStore()?.effectFailed) {
    throw new Error("Missing Audit receipt");
  }
}

export function statusReason(status: number): ApplicationAuthAuditReasonCategory {
  if (status >= 500) {
    return "unavailable";
  }
  if (status === 429) {
    return "rate_limited";
  }
  if (status === 401) {
    return "invalid_credentials";
  }
  if (status === 403) {
    return "access_denied";
  }
  if (status === 404) {
    return "provider_disabled";
  }
  if (status >= 400) {
    return "invalid_request";
  }
  return "success";
}

function modeOf(realm: AuthRealm): Mode {
  return realm.kind === "platform" && realm.mode === "OPERATOR" ? "ops" : realm.kind;
}

export class ApplicationAuthAuditService {
  constructor(
    private readonly secrets: ApplicationAuthSecretService,
    private readonly logger: Logger,
    private readonly port: ApplicationAuthAuditPort,
  ) {}

  assertReady() {
    return this.port.assertReady();
  }

  /** An early refusal never asserts ownership of an application taken from the URL. */
  async reject(mode: Mode, status: number) {
    const id = randomUUID();
    await this.append({
      eventId: id,
      attemptId: id,
      schemaVersion: 1,
      mode,
      realmKind: mode === "application" ? "application" : "platform",
      providerEntered: false,
      category: "auth_boundary",
      actorType: "anonymous",
      action: "auth_boundary",
      phase: "rejected",
      outcome: "failure",
      reasonCategory: statusReason(status),
      safeDiff: { channel: "boundary" },
    });
  }

  async begin(realm: AuthRealm, keyVersion: number, intent: AuditDetails): Promise<AuditAttempt> {
    const details = { ...intent };
    const attemptId = randomUUID();
    const secret = this.secrets.derivePurposeSecret(realm, keyVersion, "security-audit");
    const pseudonym = (kind: "actor" | "client", id: string) =>
      createHmac("sha256", secret).update(kind).update("\0").update(id).digest("hex");
    const event = (
      fields: Pick<
        ApplicationAuthAuditEvent,
        "phase" | "action" | "outcome" | "reasonCategory" | "affected"
      >,
    ): ApplicationAuthAuditEvent => {
      const { actorId, clientId, channel, method, provider } = details;
      const scope: AuditScope =
        realm.kind === "platform"
          ? {
              category: "platform_auth_security",
              actorType: actorId ? "platform_user" : "anonymous",
            }
          : {
              category: "application_auth_security",
              applicationId: realm.applicationId,
              organizationId: realm.organizationId,
              actorType: actorId ? "application_user" : "anonymous",
            };
      return {
        ...scope,
        ...fields,
        eventId: fields.phase === "started" ? attemptId : randomUUID(),
        attemptId,
        schemaVersion: 1,
        mode: modeOf(realm),
        providerEntered: attempt.providerEntered,
        realmId: realm.id,
        realmKind: realm.kind,
        keyVersion,
        ...(actorId ? { actorId: pseudonym("actor", actorId) } : {}),
        safeDiff: {
          channel,
          ...(method ? { method } : {}),
          ...(provider ? { provider } : {}),
          ...(clientId ? { clientId: pseudonym("client", clientId) } : {}),
        },
      };
    };
    const attempt: Pending = {
      realmId: realm.id,
      providerEntered: false,
      details,
      effect: async (tx, action, userId, evidence) => {
        details.actorId = userId;
        await this.append(
          event({
            action,
            phase: "effect",
            outcome: "pending",
            reasonCategory: "pending",
            affected: evidence?.affected,
          }),
          tx,
        ).catch((error) => {
          // A provider can translate a failed adapter call into a routine
          // refusal. Preserve the infrastructure failure independently.
          attempt.effectFailed = true;
          throw error;
        });
      },
    };
    const logRevocation = (status: number) => {
      reportSecuritySignal({ kind: "iam_unrecorded_revocation" });
      this.logger.error(
        { attemptId, action: details.action, status, affected: attempt.affected },
        "Reconcile a revocation attempted during a security journal outage",
      );
    };
    const restrictive =
      details.action === "logout" ||
      details.action === "sessions_revoke" ||
      details.action === "oauth_revoke";
    try {
      await this.append(
        event({
          action: details.action,
          phase: "started",
          outcome: "started",
          reasonCategory: "started",
        }),
      );
    } catch (error) {
      // Only the three fixed credential-reducing routes may continue without the
      // journal. Their live revocation checks and owner locks still apply.
      if (!restrictive) {
        throw error;
      }
      attempt.effect = async () => {
        throw new Error("Cannot expand authority while the journal is unavailable", {
          cause: error,
        });
      };
      return {
        run: (operation) => attempts.run(attempt, operation),
        finish: async (status) => logRevocation(status),
      };
    }
    return {
      run: (operation) => attempts.run(attempt, operation),
      finish: async (status) => {
        // A later rejection (including a failed challenge binding) overrides a
        // preliminary provider success. A generic 200 can mask a delivery failure.
        const fallback = statusReason(status);
        const reason = attempt.result?.reasonCategory;
        const override =
          status >= 500 ||
          status === 429 ||
          (status >= 400 && attempt.result?.outcome !== "failure");
        const result: Result = {
          outcome: status >= 400 ? "failure" : (attempt.result?.outcome ?? "success"),
          reasonCategory:
            override && reason !== "delivery_unavailable" ? fallback : (reason ?? fallback),
        };
        if (attempt.effectFailed) {
          result.outcome = "failure";
          result.reasonCategory = "unavailable";
        }
        try {
          await this.append(
            event({
              action: details.action,
              phase: "result",
              affected: attempt.affected,
              ...result,
            }),
          );
        } catch (error) {
          if (!restrictive) {
            throw error;
          }
          logRevocation(status);
        }
        if (attempt.effectFailed) {
          throw new Error("Unconfirmed security effect");
        }
      },
    };
  }

  /** Select the authoritative provider or IAM result before Fastify sends the response. */
  async record(input: RecordApplicationAuthAuditEventInput): Promise<void> {
    const attempt = attempts.getStore();
    if (!attempt || attempt.realmId !== input.realm.id) {
      throw new Error("Missing security audit attempt");
    }
    const { details } = attempt;
    details.action = input.action;
    if (input.method) {
      details.method = input.method;
    }
    if (input.provider) {
      details.provider = input.provider;
    }
    if (input.actorId) {
      details.actorId = input.actorId;
    }
    if (input.clientId) {
      details.clientId = input.clientId;
    }
    attempt.result = { outcome: input.outcome, reasonCategory: input.reasonCategory };
  }

  private async append(event: ApplicationAuthAuditEvent, tx?: Database) {
    try {
      await this.port.append(event, tx);
    } catch {
      this.logger.error(
        { attemptId: event.attemptId, action: event.action, phase: event.phase },
        "Audit service unavailable",
      );
      throw new Error("Audit service unavailable");
    }
  }
}
