import { pgInstant, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { snapshotRbacCatalog } from "@zaytra/rbac";
import type { TransactionManager, WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import { and, eq, inArray, sql } from "drizzle-orm";
import { isFreshApplicationSession } from "../../auth/applicationAuthSessionPolicy.js";
import type { UserRepository } from "./UserRepository.js";
import type { Database } from "../../infrastructure/db/database.js";
import { liveStateReason } from "../../services/ApplicationTokenValidationService.js";
import { readGrantState } from "../ApplicationTokenValidationRepository.js";
import {
  lockSessionOwner,
  lockSessions,
  prepareSessionClosure,
  unexpired,
} from "../auth-session/lockSessions.js";
import { platformRealmId, session } from "../models/auth.js";
import {
  ADMIN_CLIENT_ID,
  ADMIN_RESOURCE,
  OPS_CLIENT_ID,
  OPS_RESOURCE,
} from "../../auth/platformBootstrap.js";

type Manager = TransactionManager<Database>;
type Operator = Extract<WorkflowAuthorizationContext, { kind: "operator" }>;
type Account = Extract<WorkflowAuthorizationContext, { kind: "account" }>;

export async function lockOperatorChanges(tx: Database) {
  const { rows } = await tx.execute<{ initialized: boolean }>(sql`
    SELECT bootstrapped_at IS NOT NULL AS initialized
    FROM iam.operator_state WHERE singleton FOR UPDATE`);
  if (!rows[0]) {
    throw new Error("Missing operator state");
  }
  return rows[0].initialized;
}

async function eligible(tx: Database, userId: string) {
  const { rows } = await tx.execute<{ email: string }>(sql`
    SELECT u.email FROM iam.auth_user u WHERE u.id = ${userId}
    AND u.realm_id = ${platformRealmId} AND u.status = 'active' AND u.email_verified
    AND NOT u.synthetic_email AND EXISTS (SELECT FROM iam.platform_user p
      WHERE p.id = u.id AND p.realm_id = u.realm_id) FOR UPDATE OF u`);
  return rows[0];
}

export interface OperatorFact {
  command: string;
  target: string;
  actor: string;
  source: "OPERATOR" | "TENANT" | "SYSTEM";
  role: string | null;
  epoch: number | null;
}
export type Capture = (fact: OperatorFact) => void;

async function record(
  capture: Capture | undefined,
  tx: Database,
  actor: Operator | Account | string,
  command: string,
  target: string,
) {
  const ops = typeof actor !== "string" && actor.kind === "operator" ? actor : undefined;
  const role = ops ? (await operatorProfile(tx, ops.subject))?.role : null;
  if (ops && !role) {
    deny();
  }
  capture?.({
    command,
    target,
    actor: typeof actor === "string" ? actor : actor.subject,
    source: typeof actor === "string" ? "SYSTEM" : actor.mode,
    role: role ?? null,
    epoch: ops?.roleEpoch ?? null,
  });
}

export function bootstrapOperator(
  manager: Manager,
  userId: string,
  operatorId: string,
  capture?: Capture,
  digest?: string,
) {
  if (!userId.trim() || !operatorId.trim()) {
    throw new Error("Operator ID and user ID are required");
  }
  return manager.run(async () => {
    const tx = manager.getConnection();
    if ((await lockOperatorChanges(tx)) || !(await eligible(tx, userId))) {
      return false;
    }
    if (digest !== undefined) {
      const proof = await tx.execute(sql`SELECT 1 FROM iam.operator_state WHERE singleton
        AND bootstrap_digest=${digest} AND bootstrap_expires>clock_timestamp()`);
      if (!proof.rows.length) {
        return false;
      }
    }
    await tx.execute(sql`UPDATE iam.operator_state SET bootstrap_digest=NULL,bootstrap_expires=NULL,bootstrap_actor = ${operatorId.trim()},
      bootstrap_user = ${userId}, bootstrapped_at = clock_timestamp() WHERE singleton`);
    await tx.execute(sql`INSERT INTO iam.operator_assignment (user_id, role, assigned_by, purpose)
      VALUES (${userId}, 'Owner', ${operatorId.trim()}, 'Initial instance Owner')`);
    await record(capture, tx, operatorId.trim(), "bootstrapOwner", userId);
    return true;
  });
}

export async function operatorProfile(tx: Database, userId: string) {
  const { rows } = await tx.execute<{ role: string; epoch: number }>(sql`
    SELECT a.role, a.role_epoch AS epoch FROM iam.operator_assignment a
    JOIN iam.platform_identity u ON u.id = a.user_id WHERE a.user_id = ${userId}
    AND u.realm_id = ${platformRealmId} AND u.status = 'active' AND u.email_verified
    AND NOT u.synthetic_email AND ${unexpired}`);
  const row = rows[0];
  if (!row) {
    return null;
  }
  const capabilities = snapshotRbacCatalog().operatorCapabilities(row.role);
  return capabilities?.length ? { ...row, capabilities } : null;
}

function deny(): never {
  throw new Error("OPERATOR_ACCESS_DENIED");
}

/** Caller supplies the original, verified authority. Take locks before checking grant state. */
export async function authorize(
  tx: Database,
  auth: Operator | Account,
  capability = "operators:manage",
) {
  if (!(await lockOperatorChanges(tx))) {
    deny();
  }
  const ops = auth.kind === "operator";
  if (
    ops
      ? auth.mode !== "OPERATOR" || auth.target
      : auth.kind !== "account" ||
        auth.mode !== "TENANT" ||
        !auth.grant.scopes.includes("account.credentials.write")
  ) {
    deny();
  }
  const owner = await lockSessionOwner(tx, { userId: auth.subject, realmId: platformRealmId });
  if (!owner || owner.status !== "active") {
    deny();
  }
  const devices = await lockSessions(tx, owner, eq(session.id, auth.sessionId));
  if (!devices.length) {
    deny();
  }
  const state = await readGrantState(
    tx,
    {
      realm: { kind: "platform", id: owner.realmId, mode: ops ? "OPERATOR" : undefined },
      audience: ops ? OPS_RESOURCE : ADMIN_RESOURCE,
      clientId: ops ? OPS_CLIENT_ID : ADMIN_CLIENT_ID,
      sessionId: auth.sessionId,
      userId: auth.subject,
      tokenFamilyId: auth.grant.id,
      now: fromEpochMilliseconds(Date.now()),
    },
    true,
  );
  const now = fromEpochMilliseconds(Date.now());
  if (
    liveStateReason(state, now) ||
    !auth.grant.scopes.length ||
    fromEpochMilliseconds(auth.grant.expiresAt) > state.sessionExpiresAt! ||
    fromEpochMilliseconds(auth.grant.expiresAt) > state.grantExpiresAt! ||
    !(fromEpochMilliseconds(auth.grant.expiresAt) > now) ||
    !auth.grant.scopes.every((scope) => state.scopes.includes(scope))
  ) {
    deny();
  }
  if (ops) {
    const profile = await operatorProfile(tx, auth.subject);
    if (
      !profile ||
      state.operatorEpoch !== auth.roleEpoch ||
      profile.epoch !== auth.roleEpoch ||
      !profile.capabilities.includes(capability)
    ) {
      deny();
    }
  }
}

/** Whether the Ops session began with a sign-in recent enough for a sensitive operation. */
export async function hasFreshOperatorSession(db: Database, userId: string, sessionId: string) {
  const [device] = await db
    .select({ createdAt: session.createdAt })
    .from(session)
    .where(
      and(
        eq(session.realmId, platformRealmId),
        eq(session.userId, userId),
        eq(session.id, sessionId),
        eq(session.operatorSession, true),
      ),
    );
  return !!device && isFreshApplicationSession(device.createdAt);
}

/** The remote audit must have been accepted before opening this read transaction. */
export function organizationDirectory(
  manager: Manager,
  auth: Operator,
  q: string,
  ownerId: string | null,
) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth, "directory:read");
    const rows = await tx.execute<{
      id: string;
      handle: string;
      displayName: string;
      state: string;
      owner: string | null;
    }>(sql`
       select * from (select o.id,o.name as handle,o.display_name as "displayName",case when o.lifecycle_state='ACTIVE' and o.suspended then 'SUSPENDED' else lifecycle_state end state,m.user_id as owner
       from iam.organization o left join iam.organization_member m on m.organization_id=o.id and m.is_owner where o.lifecycle_state<>'CANCELLED'
       union all select id,handle,display_name,'INVITED',null from iam.owner_invitation where accepted_by is null and expires_at>now()) directory
       where strpos(lower(handle),lower(${q}))>0 or strpos(lower("displayName"),lower(${q}))>0
       or owner=${ownerId} order by handle,id limit 100`);
    return rows.rows;
  });
}

export function listOperators(manager: Manager, auth: Operator, after?: string) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth);
    const result = await tx.execute<{
      userId: string;
      role: string;
      purpose: string;
      approvedBy: string;
      approverIsUser: boolean;
      assignedAt: string;
      expiresAt: string | null;
      expired: boolean;
    }>(sql`
      SELECT a.user_id AS "userId", a.role, a.purpose, a.assigned_by AS "approvedBy",
        EXISTS (SELECT FROM iam.platform_user p WHERE p.id = a.assigned_by) AS "approverIsUser",
        a.assigned_at AS "assignedAt", a.expires_at AS "expiresAt", NOT ${unexpired} AS expired
      FROM iam.operator_assignment a
      WHERE a.user_id > ${after ?? ""} ORDER BY a.user_id LIMIT 100`);
    // Raw timestamptz columns arrive as strings.
    return result.rows.map((row) => ({
      ...row,
      assignedAt: pgInstant(row.assignedAt),
      expiresAt: row.expiresAt && pgInstant(row.expiresAt),
    }));
  });
}

/** What the approving Owner grants. A permanent assignment has no `expiresInHours`. */
export interface OperatorGrant {
  role: string;
  purpose: string;
  expiresInHours: number | null;
}

/** Rules that do not depend on the invited account. They hold before the approval is recorded. */
export function canGrant(
  issuerId: string,
  userId: string,
  { role, expiresInHours }: Omit<OperatorGrant, "purpose">,
) {
  return (
    userId !== issuerId &&
    Boolean(snapshotRbacCatalog().operatorCapabilities(role)?.length) &&
    (expiresInHours === null
      ? role === "Owner"
      : Number.isInteger(expiresInHours) && expiresInHours >= 1 && expiresInHours <= 8760)
  );
}

export function inviteOperator(
  manager: Manager,
  auth: Operator,
  userId: string,
  { role, purpose, expiresInHours }: OperatorGrant,
  capture?: Capture,
) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth);
    if (!canGrant(auth.subject, userId, { role, expiresInHours })) {
      deny();
    }
    const target = await eligible(tx, userId);
    if (!target) {
      deny();
    }
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO iam.operator_invitation
        (user_id, email, role, purpose, access_hours, invited_by, issuer_epoch, expires_at)
      VALUES (${userId}, ${target.email}, ${role}, ${purpose}, ${expiresInHours}, ${auth.subject},
              ${auth.roleEpoch}, clock_timestamp() + interval '24 hours')
      ON CONFLICT (user_id) DO UPDATE SET id = excluded.id, email = excluded.email,
        role = excluded.role, purpose = excluded.purpose, access_hours = excluded.access_hours,
        invited_by = excluded.invited_by,
        issuer_epoch = excluded.issuer_epoch, expires_at = excluded.expires_at
      RETURNING id`);
    await record(capture, tx, auth, "inviteOperator", userId);
    await tx.execute(sql`INSERT INTO iam.system_mail (purpose, user_id, invitation_id, expires_at)
      SELECT 'invitation', user_id, id, expires_at FROM iam.operator_invitation WHERE id = ${rows[0]!.id}`);
  });
}

export function cancelOperatorInvitation(
  manager: Manager,
  auth: Operator,
  userId: string,
  capture?: Capture,
) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth);
    // Acceptance takes the same lock. If it won, leave the resulting assignment alone.
    const { rows } = await tx.execute(sql`
      DELETE FROM iam.operator_invitation
      WHERE user_id = ${userId} AND expires_at > clock_timestamp()
      RETURNING id`);
    if (!rows.length) {
      return false;
    }
    await record(capture, tx, auth, "cancelOperatorInvitation", userId);
    return true;
  });
}

export async function hasPendingOperatorInvitation(tx: Database, userId: string, id: string) {
  const { rows } = await tx.execute(sql`
    SELECT 1 FROM iam.operator_invitation
    WHERE id = ${id} AND user_id = ${userId} AND expires_at > clock_timestamp()`);
  return rows.length > 0;
}

// The caller holds operator_state and the identity lock, excluding concurrent session creation.
async function closeOperatorSessions(tx: Database, userId: string) {
  const devices = await prepareSessionClosure(
    tx,
    { realmId: platformRealmId, userId },
    eq(session.operatorSession, true),
  );
  if (devices.length) {
    await tx.delete(session).where(
      inArray(
        session.id,
        devices.map(({ id }) => id),
      ),
    );
  }
}

export function acceptOperatorInvitation(
  manager: Manager,
  auth: Account,
  invitationId: string,
  capture?: Capture,
) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth);
    const target = await eligible(tx, auth.subject);
    if (!target) {
      deny();
    }
    const { rows } = await tx.execute<{
      role: string;
      invited_by: string;
      purpose: string;
      access_hours: number | null;
    }>(sql`
      DELETE FROM iam.operator_invitation i USING iam.operator_assignment a, iam.platform_identity u
      WHERE i.id = ${invitationId} AND i.user_id = ${auth.subject} AND i.email = ${target.email}
      AND i.expires_at > clock_timestamp() AND i.invited_by = a.user_id AND a.role = 'Owner'
      AND ${unexpired} AND a.role_epoch = i.issuer_epoch AND u.id = a.user_id AND u.status = 'active'
      AND u.email_verified RETURNING i.role, i.invited_by, i.purpose, i.access_hours`);
    const invitation = rows[0];
    if (!invitation || !snapshotRbacCatalog().operatorCapabilities(invitation.role)?.length) {
      deny();
    }
    await closeOperatorSessions(tx, auth.subject);
    await record(capture, tx, auth, "acceptOperator", auth.subject);
    await tx.execute(sql`INSERT INTO iam.operator_assignment
        (user_id, role, assigned_by, purpose, expires_at)
      VALUES (${auth.subject}, ${invitation.role}, ${invitation.invited_by}, ${invitation.purpose},
        clock_timestamp() + make_interval(hours => ${invitation.access_hours}::integer))
      ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, role_epoch = DEFAULT,
      assigned_by = excluded.assigned_by, assigned_at = clock_timestamp(),
      purpose = excluded.purpose, expires_at = excluded.expires_at`);
    await tx.execute(
      sql`INSERT INTO iam.system_mail (purpose, user_id) VALUES ('security', ${auth.subject})`,
    );
  });
}

export function revokeOperator(
  manager: Manager,
  auth: Operator,
  userId: string,
  capture?: Capture,
) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth);
    const existing =
      await tx.execute(sql`SELECT 1 FROM iam.operator_assignment WHERE user_id=${userId}
      UNION ALL SELECT 1 FROM iam.operator_invitation WHERE user_id=${userId} OR invited_by=${userId} LIMIT 1`);
    if (!existing.rows.length) {
      return false;
    }
    const owner = await lockSessionOwner(tx, { userId, realmId: platformRealmId });
    if (!owner) {
      return false;
    }
    await closeOperatorSessions(tx, userId);
    await record(capture, tx, auth, "revokeOperator", userId);
    await tx.execute(sql`DELETE FROM iam.operator_invitation
      WHERE user_id = ${userId} OR invited_by = ${userId}`);
    await tx.execute(sql`WITH removed AS (
      DELETE FROM iam.operator_assignment WHERE user_id = ${userId} RETURNING user_id
    ) INSERT INTO iam.system_mail (purpose, user_id) SELECT 'security', user_id FROM removed`);
    return true;
  });
}

export async function hasOperatorAssignment(tx: Database, userId: string) {
  const result = await tx.execute(
    sql`SELECT 1 FROM iam.operator_assignment a WHERE a.user_id = ${userId} AND ${unexpired}`,
  );
  return result.rows.length > 0;
}

export function setPlatformBlock(
  manager: Manager,
  users: UserRepository,
  auth: Operator,
  userId: string,
  blocked: boolean,
  capture?: Capture,
) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth, "users:block");
    if (userId === auth.subject) {
      deny();
    }
    // Only an Owner can alter another operator’s access, including via the identity.
    if (
      (await hasOperatorAssignment(tx, userId)) &&
      !(await operatorProfile(tx, auth.subject))?.capabilities.includes("operators:manage")
    ) {
      deny();
    }
    const changed = await users.setStatus(userId, blocked ? "blocked" : "active");
    if (changed) {
      await record(capture, tx, auth, blocked ? "blockUser" : "unblockUser", userId);
      await tx.execute(
        sql`INSERT INTO iam.system_mail (purpose, user_id) VALUES ('security', ${userId})`,
      );
    }
    return changed;
  });
}

export function queueTestMail(manager: Manager, auth: Operator, capture?: Capture) {
  return manager.run(async () => {
    const tx = manager.getConnection();
    await authorize(tx, auth);
    await record(capture, tx, auth, "testSystemMail", auth.subject);
    await tx.execute(
      sql`INSERT INTO iam.system_mail (purpose, user_id) VALUES ('test', ${auth.subject})`,
    );
  });
}
