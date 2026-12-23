import { AsyncLocalStorage } from "node:async_hooks";
import {
  recordAuthEffect,
  auditRevocation,
  assertAuthEffectsRecorded,
} from "../services/ApplicationAuthAuditService.js";
import { lockOperatorChanges } from "./user/operatorAccess.js";
import {
  lockSessions,
  prepareSessionClosure,
  sessionMode,
  unexpired,
} from "./auth-session/lockSessions.js";
import { createHash, randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { InvalidationScope, iamTags } from "@zaytra/cache";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { and, asc, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { ApplicationUserProjectionField } from "@zaytra/event-contracts";
import type { AuthRealmRuntime } from "../auth/AuthRealmFactory.js";
import {
  ACCOUNT_OPERATIONS,
  AccountError,
  inactiveAccount,
  insufficientScope,
  invalidAccountInput,
  type AccountCommand,
  type AccountSubject,
  type EnrollmentSubject,
} from "../auth/accountCommands.js";
import { isFreshApplicationSession } from "../auth/applicationAuthSessionPolicy.js";
import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import type { AuthDeliveryPort } from "../services/AuthDeliveryPort.js";
import { liveStateReason } from "../services/ApplicationTokenValidationService.js";
import { readGrantState } from "./ApplicationTokenValidationRepository.js";
import {
  account,
  applicationProfile,
  authConfiguration,
  authRealm,
  authUser,
  platformUser,
  session,
  twoFactor,
  verification,
} from "./models/index.js";

type Runtime = Pick<
  AuthRealmRuntime,
  "realm" | "issuer" | "policy" | "configurationRevision" | "defaultLocale" | "resource"
>;
type Owner = { realmId: string; userId: string; sessionId: string };
type Identity = typeof authUser.$inferSelect;
type Credential = Extract<AccountCommand, { currentPassword: string }>;
const assigned = sql<boolean>`EXISTS (SELECT FROM iam.operator_assignment a
  WHERE a.user_id = ${platformUser.id} AND ${unexpired})`;
const now = sql`clock_timestamp()`;

export type AccountResult =
  | { status: "setup"; totpURI: string; backupCodes: string[] }
  | { status: "factor_enabled" | "factor_disabled" }
  | { status: "revoked"; revoked: number }
  | { status: "verification_required" | "cancelled" | "password_changed" | "password_set" }
  | {
      status: "email_changed" | "profile_updated";
      updatedAt: Date;
      changedFields: readonly ApplicationUserProjectionField[];
    };

function ownerOf(runtime: Runtime, subject: AccountSubject | EnrollmentSubject): Owner {
  const { userId, sessionId } = "grant" in subject ? subject.grant : subject.enrollment;
  if (!userId || !sessionId) {
    throw inactiveAccount();
  }
  return { realmId: runtime.realm.id, userId, sessionId };
}
function assertCurrentPolicy(runtime: Runtime, policy: { revision: number; required: boolean }) {
  if (
    policy.revision !== runtime.configurationRevision ||
    policy.required !== runtime.policy.emailVerificationRequired
  ) {
    throw new AccountError(503, "temporarily_unavailable", "Authentication policy changed");
  }
}
function activeRealm({ realm }: Runtime) {
  return and(
    eq(authRealm.id, realm.id),
    eq(authRealm.enabled, true),
    eq(authRealm.kind, realm.kind),
    realm.kind === "platform"
      ? isNull(authRealm.applicationId)
      : and(
          eq(authRealm.applicationId, realm.applicationId),
          sql`EXISTS (
        SELECT FROM iam.application a JOIN iam.organization o ON o.id=a.organization_id
        WHERE a.id=${authRealm.applicationId} AND o.id=${realm.organizationId}
        AND a.deleted_at IS NULL AND o.deleted_at IS NULL AND NOT o.provisioning
            AND o.lifecycle_state='ACTIVE' AND NOT o.suspended
            AND NOT EXISTS (SELECT FROM iam.instance_settings WHERE maintenance))`,
        ),
  );
}
function identityFilter({ realmId, userId }: Owner) {
  return and(eq(authUser.id, userId), eq(authUser.realmId, realmId), eq(authUser.status, "active"));
}
function sessionsFilter({ realmId, userId }: Owner) {
  return and(eq(session.realmId, realmId), eq(session.userId, userId));
}
function credentialFilter({ realmId, userId }: Owner) {
  return and(
    eq(account.realmId, realmId),
    eq(account.userId, userId),
    eq(account.providerId, "credential"),
  );
}
function ticketFilter({ realmId, userId }: Owner) {
  return and(
    eq(verification.realmId, realmId),
    eq(verification.userId, userId),
    eq(verification.purpose, "change"),
  );
}
function identifier(subject: AccountSubject | EnrollmentSubject, ticket: string) {
  if (!("grant" in subject)) {
    throw invalidAccountInput();
  }
  const client = subject.grant.clientId;
  return (
    "email-change:" +
    createHash("sha256")
      .update(JSON.stringify([subject.channel, client, ticket]))
      .digest("base64url")
  );
}
function staleSession() {
  return new AccountError(
    403,
    "reauthentication_required",
    "Sign in again, review the updated device list and confirm the action again",
    "session_not_fresh",
  );
}
function passwordExists() {
  return new AccountError(
    409,
    "password_exists",
    "A password is already set. Change it with the current password instead",
    "account_conflict",
  );
}
function sessionNotFound() {
  return new AccountError(404, "session_not_found", "Session not found");
}
function invalidProof() {
  return new AccountError(
    403,
    "invalid_credentials",
    "Current password is incorrect",
    "invalid_credentials",
  );
}
function conflict() {
  return new AccountError(
    409,
    "email_unavailable",
    "The requested email is unavailable",
    "account_conflict",
  );
}
function factorUnavailable() {
  return new AccountError(
    503,
    "temporarily_unavailable",
    "Two-factor authentication is unavailable",
    "unknown",
  );
}

// Better Auth asks for the password again in its factor endpoints. Only reuse
// an exact, single-use verification inside the already revalidated transaction.
const factorProof = new AsyncLocalStorage<{ hash: string; password: string; used: boolean }>();
export async function verifyProviderPassword(input: { hash: string; password: string }) {
  const proof = factorProof.getStore();
  if (!proof) {
    return verifyPassword(input);
  }
  if (proof.used) {
    return false;
  }
  proof.used = true;
  return input.hash === proof.hash && input.password === proof.password;
}

function unavailable() {
  return new AccountError(
    503,
    "delivery_unavailable",
    "Email verification is unavailable",
    "delivery_unavailable",
  );
}
function invalidTicket() {
  return new AccountError(
    400,
    "invalid_ticket",
    "Open the confirmation link in the original browser or start a new email change after signing in",
  );
}

/** The password KDF never holds SQL locks. Validate this evidence again under the identity lock. */
export async function provePassword(
  db: Database,
  owner: Owner,
  change: { currentPassword: string },
  forFactor = false,
) {
  const [row] = await db
    .select({
      id: account.id,
      password: account.password,
      version: authUser.credentialsVersion,
      email: authUser.email,
    })
    .from(authUser)
    .innerJoin(
      session,
      and(sessionsFilter(owner), eq(session.id, owner.sessionId), gt(session.expiresAt, now)),
    )
    .leftJoin(account, credentialFilter(owner))
    .where(identityFilter(owner));
  if (!row) {
    throw inactiveAccount();
  }
  if (forFactor && (!row.id || !row.password)) {
    throw invalidAccountInput();
  }
  if (
    !row.id ||
    !row.password ||
    !(await verifyPassword({ hash: row.password, password: change.currentPassword }))
  ) {
    throw invalidProof();
  }
  return { ...row, id: row.id, password: row.password };
}
async function requirePasswordProof(
  tx: Database,
  owner: Owner,
  identity: Identity,
  proof: Awaited<ReturnType<typeof provePassword>>,
) {
  if (proof.version !== identity.credentialsVersion || proof.email !== identity.email) {
    throw invalidProof();
  }
  const [current] = await tx
    .select({ id: account.id, password: account.password })
    .from(account)
    .where(and(credentialFilter(owner), eq(account.id, proof.id)))
    .for("update");
  if (!current?.password || current.password !== proof.password) {
    throw invalidProof();
  }
  return current.id;
}

/** Deleting a session closes its grants and refresh families in the same PostgreSQL transaction. */
export async function closeSessions(
  tx: Database,
  owner: Owner,
  mode: "others" | "all" | { target: string },
  operatorSession?: boolean,
) {
  if (typeof mode === "object" && mode.target === owner.sessionId) {
    throw new AccountError(400, "current_session", "Use logout to end the current session");
  }
  let filter;
  if (mode === "others") {
    filter = ne(session.id, owner.sessionId);
  }
  if (typeof mode === "object") {
    filter = and(eq(session.id, mode.target), gt(session.expiresAt, now));
  }
  if (operatorSession !== undefined) {
    filter = and(filter, eq(session.operatorSession, operatorSession));
  }
  await prepareSessionClosure(
    tx,
    owner,
    filter,
    operatorSession === undefined && (mode === "all" || mode === "others"),
  );
  const ended = await tx
    .delete(session)
    .where(and(sessionsFilter(owner), filter))
    .returning({
      id: session.id,
      active: sql<boolean>`${session.expiresAt}>statement_timestamp()`,
    });
  if (typeof mode === "object" && !ended.length) {
    throw sessionNotFound();
  }
  return ended.filter((row) => row.active).length;
}

export class AuthAccountRepository {
  constructor(
    private readonly db: Database,
    private readonly delivery: AuthDeliveryPort,
  ) {}

  async sessions(runtime: Runtime, subject: AccountSubject) {
    const owner = ownerOf(runtime, subject);
    this.assertScope(runtime, subject, "sessions");
    // All devices, current-session membership, ordering and capabilities use a single snapshot.
    const rows = await this.db
      .select({
        id: session.id,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
        twoFactorEnabled: authUser.twoFactorEnabled,
        operator: assigned,
        syntheticEmail: authUser.syntheticEmail,
        revision: authRealm.revision,
        required: authConfiguration.emailVerificationRequired,
        credential: sql<boolean>`EXISTS (SELECT FROM iam.auth_account c
        WHERE c.realm_id=${session.realmId} AND c.user_id=${session.userId}
        AND c.provider_id='credential' AND c.password IS NOT NULL)`,
        pending: sql<boolean>`EXISTS (SELECT FROM iam.auth_verification v
        WHERE v.realm_id=${session.realmId} AND v.user_id=${session.userId}
        AND v.purpose='change' AND v.session_id=${owner.sessionId}
        AND v.address=${authUser.pendingEmail} AND v.expires_at>statement_timestamp())`,
      })
      .from(session)
      .innerJoin(authUser, identityFilter(owner))
      .innerJoin(authRealm, eq(authRealm.id, session.realmId))
      .innerJoin(authConfiguration, eq(authConfiguration.realmId, session.realmId))
      .leftJoin(
        platformUser,
        and(eq(platformUser.id, session.userId), eq(platformUser.realmId, session.realmId)),
      )
      .where(
        and(
          activeRealm(runtime),
          sessionsFilter(owner),
          sessionMode(runtime.realm.kind === "platform" && runtime.realm.mode === "OPERATOR"),
          gt(session.expiresAt, sql`statement_timestamp()`),
        ),
      )
      .orderBy(desc(session.createdAt), asc(session.id));
    const current = rows.find((row) => row.id === owner.sessionId);
    if (!current) {
      throw inactiveAccount();
    }
    assertCurrentPolicy(runtime, current);
    const credential = current.credential && runtime.policy.methods.password.signIn;
    const required = Boolean(current.required || current.operator);
    // A phone-only identity has no address to sign in with, so a password could never be used.
    const canSetPassword =
      !current.credential && runtime.policy.methods.password.signIn && !current.syntheticEmail;
    return {
      sessions: rows.map((row) => ({
        id: encodeGlobalIdByType(row.id, GlobalIdEntity.Session),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        isCurrent: row.id === owner.sessionId,
      })),
      reauthentication_required: !isFreshApplicationSession(current.createdAt),
      ...(runtime.realm.kind === "platform"
        ? { twoFactorEnabled: current.twoFactorEnabled, requireMfa: runtime.policy.requireMfa }
        : {}),
      canChangePassword: credential,
      canSetPassword,
      canChangeEmail:
        credential && (!required || (await this.delivery.available(runtime.realm, "email"))),
      emailChangePending: current.pending,
      emailConfirmationRequired: required,
    };
  }

  private assertScope(
    runtime: Runtime,
    subject: AccountSubject,
    operation: AccountCommand["operation"],
  ) {
    const { grant } = subject;
    if (
      grant.realm.id !== runtime.realm.id ||
      grant.audience !== runtime.resource ||
      grant.expiresAt <= new Date()
    ) {
      throw inactiveAccount();
    }
    if (!grant.scopes.includes(ACCOUNT_OPERATIONS[operation].scope)) {
      throw insufficientScope();
    }
  }

  async change(
    runtime: Runtime,
    subject: AccountSubject | EnrollmentSubject,
    command: Exclude<AccountCommand, { operation: "sessions" }>,
    factorProvider?: (path: string, fields: Record<string, string>) => Promise<Response>,
  ): Promise<AccountResult> {
    const owner = ownerOf(runtime, subject);
    const { userId, sessionId, realmId } = owner;
    if ("enrollment" in subject) {
      if (
        runtime.realm.kind !== "platform" ||
        !runtime.policy.requireMfa ||
        (command.operation !== "two-factor/enable" && command.operation !== "two-factor/confirm")
      ) {
        throw inactiveAccount();
      }
    } else {
      this.assertScope(runtime, subject, command.operation);
    }
    const credential: Credential | undefined = "currentPassword" in command ? command : undefined;
    const passwordInput =
      "password" in command ? { currentPassword: command.password } : credential;
    const proof = passwordInput
      ? await provePassword(this.db, owner, passwordInput, "password" in command)
      : undefined;
    // An active operator can require confirmation even when it is optional for the realm.
    // Resolve the project channel before taking row locks, then recheck the policy under lock.
    const needsChannelCheck =
      command.operation === "email/change" &&
      (runtime.policy.emailVerificationRequired || runtime.realm.kind === "platform");
    const emailAvailable =
      needsChannelCheck &&
      (await this.delivery.available(runtime.realm, "email").catch(() => false));
    if (needsChannelCheck && runtime.policy.emailVerificationRequired && !emailAvailable) {
      throw unavailable();
    }
    if (credential && !runtime.policy.methods.password.signIn) {
      throw invalidProof();
    }
    if (command.operation === "profile/update" && runtime.realm.kind !== "application") {
      throw invalidAccountInput();
    }
    if (command.operation === "password/set" && !runtime.policy.methods.password.signIn) {
      // Refuse before the expensive hash; the transaction checks the identity again.
      throw invalidAccountInput();
    }
    const newHash =
      command.operation === "password/change" || command.operation === "password/set"
        ? await hashPassword(command.newPassword)
        : undefined;
    const manager = iamTransactions(this.db);
    try {
      return await manager.run(async (): Promise<AccountResult> => {
        const tx = manager.getConnection();
        if (runtime.realm.kind === "platform" && command.operation.startsWith("email/")) {
          await lockOperatorChanges(tx);
        }
        const [policy] = await tx
          .select({
            revision: authRealm.revision,
            required: authConfiguration.emailVerificationRequired,
          })
          .from(authRealm)
          .innerJoin(authConfiguration, eq(authConfiguration.realmId, authRealm.id))
          .where(activeRealm(runtime))
          .for("share");
        if (!policy) {
          throw inactiveAccount();
        }
        assertCurrentPolicy(runtime, policy);
        const [identity] = await tx
          .select()
          .from(authUser)
          .where(identityFilter(owner))
          .for("update");
        if (!identity) {
          throw inactiveAccount();
        }
        const [profile] =
          runtime.realm.kind === "platform"
            ? await tx
                .select({ operator: assigned, locale: platformUser.locale })
                .from(platformUser)
                .where(and(eq(platformUser.realmId, realmId), eq(platformUser.id, userId)))
                .for("update")
            : [{ operator: false, locale: null }];
        const ops = runtime.realm.kind === "platform" && runtime.realm.mode === "OPERATOR";
        const devices = await lockSessions(tx, owner, sessionMode(ops));
        const live = devices.find((row) => row.id === sessionId);
        if (!profile || !live || live.expiresAt <= new Date()) {
          throw inactiveAccount();
        }
        if ("enrollment" in subject) {
          if (live.factorState !== "setup" || identity.twoFactorEnabled) {
            throw inactiveAccount();
          }
        } else {
          const state = await readGrantState(tx, { ...subject.grant, now: new Date() }, true);
          this.assertScope(runtime, subject, command.operation);
          if (
            liveStateReason(state, new Date()) ||
            !subject.grant.scopes.every((scope) => state.scopes.includes(scope))
          ) {
            throw inactiveAccount();
          }
          if (!state.scopes.includes(ACCOUNT_OPERATIONS[command.operation].scope)) {
            throw insufficientScope();
          }
        }
        if (
          (command.operation.startsWith("sessions/") ||
            command.operation.startsWith("two-factor/") ||
            command.operation === "password/set") &&
          !isFreshApplicationSession(live.createdAt)
        ) {
          throw staleSession();
        }
        switch (command.operation) {
          case "sessions/revoke":
          case "sessions/revoke-all":
          case "sessions/revoke-others": {
            let target: string | undefined;
            if (command.operation === "sessions/revoke") {
              try {
                target = decodeGlobalIdByType(command.sessionId, GlobalIdEntity.Session);
                if (
                  !target ||
                  encodeGlobalIdByType(target, GlobalIdEntity.Session) !== command.sessionId
                ) {
                  throw sessionNotFound();
                }
              } catch {
                throw sessionNotFound();
              }
            }
            const mode = command.operation === "sessions/revoke-all" ? "all" : "others";
            const revoked = await closeSessions(tx, owner, target ? { target } : mode, ops);
            auditRevocation(revoked, userId);
            return { status: "revoked", revoked };
          }
          case "two-factor/enable":
          case "two-factor/confirm":
          case "two-factor/disable": {
            if (
              runtime.realm.kind !== "platform" ||
              !runtime.policy.methods.password.signIn ||
              !factorProvider ||
              (runtime.policy.requireMfa && command.operation === "two-factor/disable") ||
              identity.twoFactorEnabled !== (command.operation === "two-factor/disable")
            ) {
              throw invalidAccountInput();
            }
            const owned = and(eq(twoFactor.realmId, realmId), eq(twoFactor.userId, userId));
            const confirming = command.operation === "two-factor/confirm";
            if (confirming) {
              const [pending] = await tx
                .select({ id: twoFactor.id })
                .from(twoFactor)
                .where(
                  and(
                    owned,
                    eq(twoFactor.verified, false),
                    eq(twoFactor.setupSessionId, sessionId),
                  ),
                )
                .for("update");
              if (!pending) {
                throw invalidAccountInput();
              }
            }
            if (!confirming) {
              await requirePasswordProof(tx, owner, identity, proof!);
            }
            const response = confirming
              ? await factorProvider("/two-factor/verify-totp", { code: command.code })
              : await factorProof.run(
                  { hash: proof!.password, password: command.password, used: false },
                  () => factorProvider("/" + command.operation, { password: command.password }),
                );
            assertAuthEffectsRecorded();
            if (response.status >= 500) {
              throw factorUnavailable();
            }
            if (!response.ok) {
              throw new AccountError(
                403,
                "invalid_credentials",
                "Factor request rejected",
                "invalid_credentials",
              );
            }
            if (command.operation === "two-factor/enable") {
              const { totpURI, backupCodes } = await response.json().catch(() => ({}));
              if (
                typeof totpURI !== "string" ||
                !Array.isArray(backupCodes) ||
                !backupCodes.length ||
                !backupCodes.every((code) => typeof code === "string")
              ) {
                throw factorUnavailable();
              }
              const [pending] = await tx
                .update(twoFactor)
                .set({ setupSessionId: sessionId })
                .where(and(owned, eq(twoFactor.verified, false)))
                .returning({ id: twoFactor.id });
              if (!pending) {
                throw factorUnavailable();
              }
              await recordAuthEffect(tx, realmId, "account_changed", userId);
              return { status: "setup", totpURI, backupCodes };
            }
            if (confirming) {
              const [confirmed] = await tx
                .update(twoFactor)
                .set({ setupSessionId: null })
                .where(and(owned, eq(twoFactor.verified, true)))
                .returning({ id: twoFactor.id });
              if (!confirmed) {
                throw factorUnavailable();
              }
            }
            const [updated] = await tx
              .select({ enabled: authUser.twoFactorEnabled })
              .from(authUser)
              .where(identityFilter(owner));
            if (updated?.enabled !== confirming) {
              throw factorUnavailable();
            }
            // The provider rotates its own session. Retire that replacement and
            // all existing OAuth sessions before requiring a new sign-in.
            const ended = await closeSessions(tx, owner, "all");
            await recordAuthEffect(tx, realmId, "sessions_closed", userId, { affected: ended });
            return { status: confirming ? "factor_enabled" : "factor_disabled" };
          }
          case "password/change": {
            const id = await requirePasswordProof(tx, owner, identity, proof!);
            await recordAuthEffect(tx, realmId, "account_changed", userId);
            await tx
              .update(account)
              .set({ password: newHash!, updatedAt: new Date() })
              .where(and(credentialFilter(owner), eq(account.id, id)));
            const ended = await closeSessions(tx, owner, "others");
            await recordAuthEffect(tx, realmId, "sessions_closed", userId, { affected: ended });
            InvalidationScope.touch(iamTags.user(userId));
            return { status: "password_changed" };
          }
          case "password/set": {
            if (!runtime.policy.methods.password.signIn || identity.syntheticEmail) {
              throw invalidAccountInput();
            }
            const [existing] = await tx
              .select({ id: account.id, password: account.password })
              .from(account)
              .where(credentialFilter(owner))
              .for("update");
            if (existing?.password) {
              throw passwordExists();
            }
            if (existing) {
              // The password trigger advances the credentials version.
              await tx
                .update(account)
                .set({ password: newHash!, updatedAt: new Date() })
                .where(and(credentialFilter(owner), eq(account.id, existing.id)));
            } else {
              await tx.insert(account).values({
                id: sql`uuidv7()::text`,
                realmId,
                userId,
                accountId: userId,
                providerId: "credential",
                password: newHash!,
              });
              // A new credential invalidates outstanding proofs like a password change does.
              await tx
                .update(authUser)
                .set({
                  credentialsVersion: sql`${authUser.credentialsVersion} + 1`,
                  pendingEmail: null,
                  updatedAt: new Date(),
                })
                .where(identityFilter(owner));
            }
            InvalidationScope.touch(iamTags.user(userId));
            return { status: "password_set" };
          }
          case "profile/update": {
            const profileFilter = and(
              eq(applicationProfile.realmId, realmId),
              eq(applicationProfile.id, userId),
            );
            const [before] = await tx
              .select({
                firstName: applicationProfile.firstName,
                lastName: applicationProfile.lastName,
              })
              .from(applicationProfile)
              .where(profileFilter)
              .for("update");
            if (!before) {
              throw inactiveAccount();
            }
            const changedFields = (["firstName", "lastName"] as const).filter(
              (field) => before[field] !== command[field],
            );
            const updatedAt = new Date();
            if (changedFields.length === 0) {
              return { status: "profile_updated", updatedAt, changedFields };
            }
            await tx
              .update(applicationProfile)
              .set({ firstName: command.firstName, lastName: command.lastName })
              .where(profileFilter);
            await tx.update(authUser).set({ updatedAt }).where(identityFilter(owner));
            InvalidationScope.touch(iamTags.user(userId));
            return { status: "profile_updated", updatedAt, changedFields };
          }
          case "email/cancel": {
            const [removed] = await tx
              .delete(verification)
              .where(and(ticketFilter(owner), eq(verification.sessionId, sessionId)))
              .returning({ id: verification.id });
            if (!removed) {
              throw invalidTicket();
            }
            await recordAuthEffect(tx, realmId, "account_changed", userId);
            await tx.update(authUser).set({ pendingEmail: null }).where(identityFilter(owner));
            InvalidationScope.touch(iamTags.user(userId));
            return { status: "cancelled" };
          }
          case "email/confirm": {
            const [ticket] = await tx
              .delete(verification)
              .where(
                and(
                  ticketFilter(owner),
                  eq(verification.sessionId, sessionId),
                  eq(verification.credentialsVersion, identity.credentialsVersion),
                  eq(verification.value, identity.email),
                  eq(verification.identifier, identifier(subject, command.ticket)),
                  isNull(verification.consumedAt),
                  gt(verification.expiresAt, now),
                ),
              )
              .returning({ address: verification.address });
            if (!ticket?.address || ticket.address !== identity.pendingEmail) {
              throw invalidTicket();
            }
            return this.replaceEmail(tx, owner, ticket.address, true);
          }
          case "email/change": {
            await requirePasswordProof(tx, owner, identity, proof!);
            if (identity.email === command.newEmail) {
              throw new AccountError(400, "email_unchanged", "Choose a different email address");
            }
            if (!profile.operator && !policy.required) {
              return this.replaceEmail(tx, owner, command.newEmail, false);
            }
            const [existing] = await tx
              .select({ id: authUser.id })
              .from(authUser)
              .where(and(eq(authUser.realmId, realmId), eq(authUser.email, command.newEmail)));
            if (existing) {
              throw conflict();
            }
            if (!command.confirm_uri) {
              throw invalidAccountInput();
            }
            if (!emailAvailable) {
              throw unavailable();
            }
            const link = new URL(command.confirm_uri);
            const token = randomBytes(32).toString("base64url");
            link.searchParams.set("ticket", token);
            await tx.delete(verification).where(ticketFilter(owner));
            await tx
              .update(authUser)
              .set({ pendingEmail: command.newEmail })
              .where(identityFilter(owner));
            const [ticket] = await tx
              .insert(verification)
              .values({
                id: sql`uuidv7()::text`,
                realmId,
                userId,
                sessionId,
                purpose: "change",
                identifier: identifier(subject, token),
                credentialsVersion: identity.credentialsVersion,
                value: identity.email,
                address: command.newEmail,
                expiresAt: new Date(Date.now() + 900_000),
              })
              .returning();
            if (!ticket) {
              throw unavailable();
            }
            try {
              await this.delivery.enqueue(tx, {
                realm: runtime.realm,
                purpose: "change",
                verification: ticket,
                recipient: command.newEmail,
                secret: link.toString(),
                locale: profile.locale ?? runtime.defaultLocale,
              });
            } catch {
              throw unavailable();
            }
            await recordAuthEffect(tx, realmId, "account_changed", userId);
            InvalidationScope.touch(iamTags.user(userId));
            return { status: "verification_required" };
          }
        }
      });
    } catch (error) {
      const dbError = error as { code?: string; cause?: { code?: string } };
      const duplicate = dbError.code === "23505" || dbError.cause?.code === "23505";
      if (command.operation.startsWith("email/") && duplicate) {
        throw conflict();
      }
      // A concurrent request created the credential first.
      if (command.operation === "password/set" && duplicate) {
        throw passwordExists();
      }
      throw error;
    }
  }

  private async replaceEmail(
    tx: Database,
    owner: Owner,
    email: string,
    verified: boolean,
  ): Promise<AccountResult> {
    // The realm/email unique index arbitrates concurrent claims for this address.
    const updatedAt = new Date();
    await tx
      .update(authUser)
      .set({ email, emailVerified: verified, syntheticEmail: false, pendingEmail: null, updatedAt })
      .where(identityFilter(owner));
    await recordAuthEffect(tx, owner.realmId, "account_changed", owner.userId);
    const ended = await closeSessions(tx, owner, "others");
    await recordAuthEffect(tx, owner.realmId, "sessions_closed", owner.userId, { affected: ended });
    InvalidationScope.touch(iamTags.user(owner.userId));
    return { status: "email_changed", updatedAt, changedFields: ["email", "emailVerified"] };
  }
}
