import {
  operatorAssigned,
  platformSessionAuthorized,
} from "../repositories/auth-session/lockSessions.js";
import { platformBinding } from "./platformBootstrap.js";
import { OAuthInvariantError } from "./OAuthInvariantError.js";
import { and, eq, gt, isNull, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { iamTags, InvalidationScope } from "@zaytra/cache";
import type { Database } from "../infrastructure/db/database.js";
import { readGrantState } from "../repositories/ApplicationTokenValidationRepository.js";
import {
  applicationOauthClient as client,
  applicationOauthConsent as consent,
  applicationOauthRefreshToken as refresh,
  applicationOauthAccessToken as access,
  authConfiguration,
  authRealm,
  authUser,
  oauthGrant,
  session,
} from "../repositories/models/index.js";
import type { AuthRealm } from "./AuthScope.js";
import { hasExactStringValues } from "./applicationOAuthPolicy.js";

export interface ExchangeRequest {
  readonly realm: AuthRealm;
  readonly clientId: string;
  readonly audience: string;
  readonly grantType: "authorization_code" | "refresh_token";
  readonly key: string;
  readonly revision: number;
  readonly clientRevision: number;
  readonly previousSecret: boolean;
  readonly requestedScopes?: readonly string[];
}

export interface GrantBinding {
  readonly realmId: string;
  readonly grantId: string;
  readonly clientId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly audience: string;
  readonly codeId: string;
  readonly scopes: readonly string[];
  readonly predecessorId?: string;
  // Retain PostgreSQL precision when capping the successor.
  readonly deadline: string;
  readonly deadlineSeconds: number;
}

// Only PostgreSQL interprets the timestamp text. JWT NumericDate uses whole seconds.
function grantDeadline(timestamp: SQL) {
  return {
    deadline: sql<string>`${timestamp}::text`,
    deadlineSeconds: sql<number>`floor(extract(epoch FROM ${timestamp}))::float8`,
  };
}

// FOR UPDATE OF accepts only an unqualified relation name, so lock the grant through an alias.
const lockedGrant = alias(oauthGrant, "locked_grant");

export class InvalidGrant extends Error {}
export class InvalidClient extends Error {}

export async function lockRealm(db: Database, request: ExchangeRequest) {
  const { realm, audience, revision } = request;
  // Serialize issuance with a hold or deletion even if a runtime was resolved
  // before the transition. A project never closes the application realm.
  if (realm.kind === "application") {
    const activeOwner = await db.execute(sql`SELECT FROM iam.organization o
      JOIN iam.application a ON a.organization_id=o.id
      WHERE o.id=${realm.organizationId} AND a.id=${realm.applicationId}
        AND a.deleted_at IS NULL AND o.deleted_at IS NULL AND NOT o.provisioning
        AND o.lifecycle_state='ACTIVE' AND NOT o.suspended
        AND NOT EXISTS (SELECT FROM iam.instance_settings WHERE maintenance)
      FOR SHARE OF o`);
    if (!activeOwner.rows.length) {
      throw new InvalidGrant("Application unavailable");
    }
  }
  // Realm closure locks the realm before its identities.
  const [active] = await db
    .select({ id: authRealm.id })
    .from(authRealm)
    .innerJoin(authConfiguration, eq(authRealm.id, authConfiguration.realmId))
    .where(
      and(
        eq(authRealm.id, realm.id),
        eq(authRealm.kind, realm.kind),
        eq(authRealm.enabled, true),
        eq(authRealm.revision, revision),
        realm.kind === "platform"
          ? sql`${platformBinding(realm).resource === audience && platformBinding(realm).clientId === request.clientId}`
          : eq(authConfiguration.resource, audience),
        realm.kind === "application"
          ? eq(authRealm.applicationId, realm.applicationId)
          : isNull(authRealm.applicationId),
      ),
    )
    .for("share");
  if (!active) {
    throw new OAuthInvariantError("Authentication policy changed");
  }
}

async function lockOwner(
  db: Database,
  request: ExchangeRequest,
  userId: string,
  sessionId: string,
) {
  // Keep the owner-before-session order of revocation, but allow independent grants
  // on the same device to make progress while policy and ownership are stable.
  const realmId = request.realm.id;
  const [owner] = await db
    .select({ id: authUser.id })
    .from(authUser)
    .where(
      and(eq(authUser.realmId, realmId), eq(authUser.id, userId), eq(authUser.status, "active")),
    )
    .for("share");
  if (!owner) {
    throw new InvalidGrant();
  }
  const [source] = await db
    .select(grantDeadline(sql`${session.expiresAt}`))
    .from(session)
    .where(
      and(
        eq(session.id, sessionId),
        request.realm.kind === "platform" ? platformSessionAuthorized() : undefined,
        eq(
          session.operatorSession,
          request.realm.kind === "platform" && request.realm.mode === "OPERATOR",
        ),
        request.realm.kind === "platform" && request.realm.mode === "OPERATOR"
          ? sql`${operatorAssigned(session.userId, session.operatorEpoch)}
            AND EXISTS (SELECT FROM iam.auth_user u WHERE u.id=${session.userId} AND u.email_verified AND NOT u.synthetic_email)`
          : undefined,
        eq(session.realmId, realmId),
        eq(session.userId, userId),
        gt(session.expiresAt, sql`clock_timestamp()`),
      ),
    )
    .for("share");
  if (!source) {
    throw new InvalidGrant();
  }
  return source;
}

async function lockClient(db: Database, request: ExchangeRequest) {
  const { realm, clientId, audience } = request;
  const locked = db
    .select({ skip: client.skipConsent, previousExpiry: client.previousClientSecretExpiresAt })
    .from(client)
    .where(
      and(
        eq(client.realmId, realm.id),
        eq(client.clientId, clientId),
        eq(client.revision, request.clientRevision),
        eq(client.resourceAudience, audience),
        eq(client.disabled, false),
        isNull(client.deletedAt),
      ),
    )
    .for("share")
    .as("locked_client");
  // Read the clock outside the locking subquery, after waiting for any writer.
  const [policy] = await db
    .select({
      skip: locked.skip,
      previousActive: sql<boolean | null>`${locked.previousExpiry} > clock_timestamp()`,
    })
    .from(locked);
  if (!policy || (request.previousSecret && !policy.previousActive)) {
    throw new InvalidClient();
  }
  return policy;
}

export async function requireLiveGrant(
  db: Database,
  realm: AuthRealm,
  binding: Pick<
    GrantBinding,
    "audience" | "clientId" | "userId" | "sessionId" | "grantId" | "scopes"
  >,
  lock: boolean | "policy" = false,
) {
  const state = await readGrantState(
    db,
    {
      realm,
      audience: binding.audience,
      clientId: binding.clientId,
      userId: binding.userId,
      sessionId: binding.sessionId,
      tokenFamilyId: binding.grantId,
    },
    lock,
  );
  if (
    !state.clientActive ||
    !state.userActive ||
    !state.tokenFamilyActive ||
    !state.sessionExpiresAt ||
    binding.scopes.some((scope) => !state.scopes.includes(scope))
  ) {
    throw new InvalidGrant();
  }
}

export async function createCodeGrant(
  db: Database,
  request: ExchangeRequest,
  userId: string,
  sessionId: string,
  scopes: readonly string[],
  grantId: string,
): Promise<GrantBinding> {
  const { realm, clientId, audience, key: codeId } = request;
  const source = await lockOwner(db, request, userId, sessionId);
  const { skip } = await lockClient(db, request);
  const [approved] = skip
    ? []
    : await db
        .select({ id: consent.id })
        .from(consent)
        .where(
          and(
            eq(consent.realmId, realm.id),
            eq(consent.clientId, clientId),
            eq(consent.userId, userId),
            eq(consent.referenceId, realm.id),
            sql`${consent.scopes} @> ${sql.param([...scopes], consent.scopes)}::text[]`,
            sql`(${consent.resources} IS NULL OR ${audience}=ANY(${consent.resources}))`,
          ),
        )
        .limit(1)
        .for("share");
  if (!skip && !approved) {
    throw new InvalidGrant();
  }
  const [grant] = await db
    .insert(oauthGrant)
    .values({
      id: grantId,
      realmId: realm.id,
      clientId,
      userId,
      sessionId,
      authorizationCodeId: codeId,
      consentId: approved?.id,
      resources: [audience],
      scopes: [...scopes],
      expiresAt: sql`${source.deadline}::timestamptz`,
    })
    .returning({ id: oauthGrant.id });
  const binding = Object.freeze({
    realmId: realm.id,
    grantId: grant.id,
    clientId,
    userId,
    sessionId,
    audience,
    codeId,
    scopes: Object.freeze([...scopes]),
    ...source,
  });
  await requireLiveGrant(db, realm, binding, true);
  return binding;
}

type Preflight =
  | { kind: "code" }
  | { kind: "refresh"; source: GrantBinding; original: typeof refresh.$inferSelect }
  | { kind: "replay"; source: GrantBinding };

export async function prepareExchange(db: Database, request: ExchangeRequest): Promise<Preflight> {
  const { realm, clientId, key, audience } = request;
  const realmId = realm.id;
  // A stale client must receive the same decision even for an unknown credential.
  await lockClient(db, request);
  const code = request.grantType === "authorization_code";
  if (code) {
    // At READ COMMITTED the next statement sees the prior exchange's commit.
    const lockKey = JSON.stringify([realmId, clientId, key]);
    await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
  }
  const [found] = code
    ? await db
        .select({
          grantId: oauthGrant.id,
          userId: oauthGrant.userId,
          sessionId: oauthGrant.sessionId,
          codeId: oauthGrant.authorizationCodeId,
        })
        .from(oauthGrant)
        .where(
          and(
            eq(oauthGrant.realmId, realmId),
            eq(oauthGrant.clientId, clientId),
            eq(oauthGrant.authorizationCodeId, key),
          ),
        )
    : await db
        .select({
          grantId: refresh.grantId,
          userId: refresh.userId,
          sessionId: refresh.sessionId,
          codeId: refresh.authorizationCodeId,
          refreshId: refresh.id,
        })
        .from(refresh)
        .where(
          and(eq(refresh.realmId, realmId), eq(refresh.clientId, clientId), eq(refresh.token, key)),
        );
  if (!found && code) {
    return { kind: "code" };
  }
  if (!found?.sessionId) {
    throw new InvalidGrant();
  }
  const { userId, sessionId, grantId, codeId } = found;
  await lockOwner(db, request, userId, sessionId);
  const identity = { realmId, userId, sessionId, grantId, clientId, codeId, audience };
  // Lock the policy (including any consent) before the grant, like a policy writer.
  await requireLiveGrant(db, realm, { ...identity, scopes: [] }, "policy");
  const [grant] = await db
    .select({
      scopes: lockedGrant.scopes,
      ...grantDeadline(sql`least(${lockedGrant.expiresAt}, ${session.expiresAt})`),
    })
    .from(lockedGrant)
    .innerJoin(session, and(eq(session.id, lockedGrant.sessionId), eq(session.realmId, realmId)))
    .where(
      and(
        eq(lockedGrant.realmId, realmId),
        eq(lockedGrant.id, grantId),
        eq(lockedGrant.clientId, clientId),
        eq(lockedGrant.userId, userId),
        eq(lockedGrant.sessionId, sessionId),
        eq(lockedGrant.authorizationCodeId, codeId),
        isNull(lockedGrant.revokedAt),
        gt(lockedGrant.expiresAt, sql`clock_timestamp()`),
        gt(session.expiresAt, sql`clock_timestamp()`),
      ),
    )
    .for("update", { of: lockedGrant });
  if (!grant) {
    throw new InvalidGrant();
  }
  // The overlap may have ended while waiting on a conflicting writer.
  if (request.previousSecret) {
    await lockClient(db, request);
  }
  if (code) {
    return { kind: "replay", source: { ...identity, ...grant } };
  }
  if (!("refreshId" in found) || typeof found.refreshId !== "string") {
    throw new InvalidGrant();
  }
  const [row] = await db
    .select()
    .from(refresh)
    .where(
      and(
        eq(refresh.realmId, realmId),
        eq(refresh.grantId, grantId),
        eq(refresh.id, found.refreshId),
      ),
    )
    .for("update");
  if (
    !row ||
    row.token !== key ||
    row.userId !== userId ||
    row.sessionId !== sessionId ||
    row.clientId !== clientId ||
    row.referenceId !== realmId ||
    row.authorizationCodeId !== codeId ||
    !hasExactStringValues(row.resources, [audience]) ||
    !row.scopes.length ||
    row.scopes.some((scope) => !grant.scopes.includes(scope))
  ) {
    throw new InvalidGrant();
  }
  const source = Object.freeze({
    ...identity,
    deadline: grant.deadline,
    deadlineSeconds: grant.deadlineSeconds,
    predecessorId: row.id,
    scopes: Object.freeze(row.scopes),
  });
  await requireLiveGrant(db, realm, source);
  if (row.revoked) {
    if (row.endReason === "rotated" || row.endReason === "consumed") {
      return { kind: "replay", source };
    }
    throw new InvalidGrant();
  }
  const [live] = await db.select({ id: refresh.id }).from(refresh).where(livePredecessor(source));
  if (!live) {
    throw new InvalidGrant();
  }
  return { kind: "refresh", source, original: row };
}

export function livePredecessor(source: GrantBinding) {
  if (!source.predecessorId) {
    throw new OAuthInvariantError("Missing refresh predecessor");
  }
  return and(
    eq(refresh.realmId, source.realmId),
    eq(refresh.grantId, source.grantId),
    eq(refresh.id, source.predecessorId),
    isNull(refresh.revoked),
    gt(refresh.expiresAt, sql`clock_timestamp()`),
  );
}

export async function closeReplayedGrant(db: Database, source: GrantBinding) {
  const { realmId, grantId } = source;
  const [closed] = await db
    .update(oauthGrant)
    .set({ revokedAt: sql`clock_timestamp()` })
    .where(
      and(
        eq(oauthGrant.realmId, realmId),
        eq(oauthGrant.id, grantId),
        isNull(oauthGrant.revokedAt),
        gt(oauthGrant.expiresAt, sql`clock_timestamp()`),
      ),
    )
    .returning({ id: oauthGrant.id });
  if (!closed) {
    throw new InvalidGrant();
  }
  InvalidationScope.touch(iamTags.grant(grantId));
  await db
    .update(refresh)
    .set({ revoked: sql`clock_timestamp()`, endReason: "replay" })
    .where(
      and(eq(refresh.realmId, realmId), eq(refresh.grantId, grantId), isNull(refresh.revoked)),
    );
  await db.delete(access).where(and(eq(access.realmId, realmId), eq(access.grantId, grantId)));
}
