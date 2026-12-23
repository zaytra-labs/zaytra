import { and, eq, inArray, isNull, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { iamTags, InvalidationScope } from "@zaytra/cache";
import type { Database } from "../../infrastructure/db/database.js";
import {
  authUser,
  oauthGrant,
  session,
  applicationOauthRefreshToken as refresh,
  applicationOauthAccessToken as access,
} from "../models/index.js";

type Owner = { realmId: string | SQL<string>; userId: string };

/** A setup session can only be used by the enrollment transaction, even if
 * the policy subsequently becomes optional. Never infer proof from the user. */
export function platformSessionAuthorized() {
  return sql`(${session.factorState} = 'verified' OR (
    ${session.factorState} = 'primary' AND NOT EXISTS (
      SELECT FROM iam.instance_settings WHERE settings->>'requireMfa'='true'
    )
  ))`;
}

/** Condition on `iam.operator_assignment a`: an expired assignment is a record and grants nothing. */
export const unexpired = sql`(a.expires_at IS NULL OR a.expires_at > clock_timestamp())`;

/** The assignment that opened the session has the same role epoch and is still in force. */
export function operatorAssigned(userId: SQLWrapper, epoch: SQLWrapper) {
  return sql`EXISTS (SELECT FROM iam.operator_assignment a
    WHERE a.user_id = ${userId} AND a.role_epoch = ${epoch} AND ${unexpired})`;
}

/** Filter both device lists and locked account writes by the current role epoch. */
export function sessionMode(operator: boolean) {
  return operator
    ? and(
        eq(session.operatorSession, true),
        operatorAssigned(session.userId, session.operatorEpoch),
      )!
    : eq(session.operatorSession, false);
}

/** The session insert trigger takes a share lock on this same identity. Take the
 * exclusive lock before selecting any devices, even when the selection is empty. */
export async function lockSessionOwner(tx: Database, owner: Owner) {
  const [identity] = await tx
    .select({
      realmId: authUser.realmId,
      userId: authUser.id,
      status: authUser.status,
    })
    .from(authUser)
    .where(and(eq(authUser.realmId, owner.realmId), eq(authUser.id, owner.userId)))
    .for("update");
  return identity;
}

/** The owner must already be locked. Match the lock order of account commands and rotation. */
export function lockSessions(tx: Database, owner: Owner, filter?: SQL) {
  return tx
    .select({
      id: session.id,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      factorState: session.factorState,
    })
    .from(session)
    .where(and(eq(session.realmId, owner.realmId), eq(session.userId, owner.userId), filter))
    .orderBy(session.id)
    .for("update");
}

/** Capture dependencies before close_session_grants clears the session references.
 * PostgreSQL remains the single writer for session-triggered grant closure. */
export async function lockSessionGrants(tx: Database, owner: Owner, sessionIds: string[]) {
  if (!sessionIds.length) {
    return [];
  }
  const grants = await tx
    .select({ id: oauthGrant.id, revokedAt: oauthGrant.revokedAt })
    .from(oauthGrant)
    .where(
      and(
        eq(oauthGrant.realmId, owner.realmId),
        eq(oauthGrant.userId, owner.userId),
        inArray(oauthGrant.sessionId, sessionIds),
      ),
    )
    .orderBy(oauthGrant.id)
    .for("update");
  for (const grant of grants) {
    if (!grant.revokedAt) {
      InvalidationScope.touch(iamTags.grant(grant.id));
    }
  }
  return grants.map(({ id }) => id);
}

/** A nullable historical reference is outside any surviving session. Mark only
 * still-live, detached records of the locked owner or locked realm. Never erase rotation history. */
async function endDetachedTokens(
  tx: Database,
  owner: Owner | { realmId: string; allUsers: true },
  grantIds?: string[],
) {
  const now = new Date();
  const closedRefresh = await tx
    .update(refresh)
    .set({ revoked: now, endReason: "session" })
    .where(
      and(
        eq(refresh.realmId, owner.realmId),
        "allUsers" in owner ? undefined : eq(refresh.userId, owner.userId),
        grantIds ? inArray(refresh.grantId, grantIds) : undefined,
        isNull(refresh.sessionId),
        isNull(refresh.revoked),
      ),
    )
    .returning({ grantId: refresh.grantId });
  const closedAccess = await tx
    .update(access)
    .set({ revoked: now })
    .where(
      and(
        eq(access.realmId, owner.realmId),
        "allUsers" in owner ? undefined : eq(access.userId, owner.userId),
        grantIds ? inArray(access.grantId, grantIds) : undefined,
        isNull(access.sessionId),
        isNull(access.revoked),
      ),
    )
    .returning({ grantId: access.grantId });
  for (const { grantId } of [...closedRefresh, ...closedAccess]) {
    InvalidationScope.touch(iamTags.grant(grantId));
  }
}

/** The caller owns the identity lock. Trigger-based deletion and explicit
 * deletion must account for the same sessions and grants before clearing sid. */
export async function prepareSessionClosure(
  tx: Database,
  owner: Owner,
  filter?: SQL,
  includeDetached = false,
) {
  const targets = await lockSessions(tx, owner, filter);
  const grantIds = await lockSessionGrants(
    tx,
    owner,
    targets.map((row) => row.id),
  );
  if (includeDetached) {
    await endDetachedTokens(tx, owner);
  } else if (grantIds.length) {
    // A scoped logout may only close detached tokens of the selected devices.
    await endDetachedTokens(tx, owner, grantIds);
  }
  for (const { id } of targets) {
    InvalidationScope.touch(iamTags.session(id));
  }
  return targets;
}

/** A provider predicate can describe one device, several devices, or an entire
 * identity (password reset). Restrict deletion to the rows locked on this pass. */
export async function lockProviderSessions(
  tx: Database,
  realmId: string,
  predicate: SQL | undefined,
  allForUser?: string,
) {
  const matched = tx
    .select({ id: session.userId })
    .from(session)
    .where(and(eq(session.realmId, realmId), predicate));
  const owners = await tx
    .select({ realmId: authUser.realmId, userId: authUser.id })
    .from(authUser)
    .where(
      and(
        eq(authUser.realmId, realmId),
        allForUser !== undefined ? eq(authUser.id, allForUser) : inArray(authUser.id, matched),
      ),
    )
    .orderBy(authUser.id)
    .for("update");
  const ids: string[] = [];
  for (const owner of owners) {
    const devices = await prepareSessionClosure(tx, owner, predicate, allForUser !== undefined);
    for (const device of devices) {
      ids.push(device.id);
    }
  }
  return ids;
}

/** The realm row is already locked by its policy writer. The session insert
 * trigger cannot attach a new session until this operation commits. */
export async function prepareRealmClosure(tx: Database, realmId: string) {
  await tx
    .select({ id: authUser.id })
    .from(authUser)
    .where(eq(authUser.realmId, realmId))
    .orderBy(authUser.id)
    .for("update");
  const devices = await tx
    .select({ id: session.id })
    .from(session)
    .where(eq(session.realmId, realmId))
    .orderBy(session.id)
    .for("update");
  const grants = await tx
    .select({ id: oauthGrant.id })
    .from(oauthGrant)
    .where(and(eq(oauthGrant.realmId, realmId), isNull(oauthGrant.revokedAt)))
    .orderBy(oauthGrant.id)
    .for("update");
  for (const { id } of devices) {
    InvalidationScope.touch(iamTags.session(id));
  }
  for (const { id } of grants) {
    InvalidationScope.touch(iamTags.grant(id));
  }
  await endDetachedTokens(tx, { realmId, allUsers: true });
}
