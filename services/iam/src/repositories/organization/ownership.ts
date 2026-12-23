import { sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";
import type { WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import { authorize, operatorProfile, lockOperatorChanges } from "../user/operatorAccess.js";
import { ownerCapacity, policy } from "./capacity.js";
import { platformRealmId } from "../models/auth.js";
import { z } from "zod";
import { slugSchema, organizationNameSchema } from "../../authorization/organizationInput.js";
export const proposal = z.strictObject({
  kind: z.literal("propose"),
  target: z.uuid(),
  recipient: z.string().min(1).max(512),
});
export const invitation = z.strictObject({
  kind: z.literal("invite"),
  email: z.email().max(320),
  handle: slugSchema,
  displayName: organizationNameSchema,
  profileCode: z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/),
});
export type OwnerRequest = z.infer<typeof proposal> | z.infer<typeof invitation>;
async function currentOwner(db: Database, id: string, recipient: string, lock: boolean) {
  const row = (
    await db.execute<{ user_id: string; id: string }>(
      sql`select m.user_id,m.id from iam.organization o join iam.organization_member m on m.organization_id=o.id and m.is_owner where o.id=${id} and o.deleted_at is null and o.lifecycle_state='ACTIVE' and not o.suspended ${lock ? sql`for update of o,m` : sql``}`,
    )
  ).rows[0];
  if (!row || row.user_id === recipient) {
    return null;
  }
  const eligible = await db.execute(
    sql`select from iam.user_role a join iam.role r on a.role_id=r.id and a.organization_id=r.organization_id join iam.auth_user u on u.id=a.user_id where a.organization_id=${id} and a.user_id=${recipient} and a.domain='org' and r.name='admin' and r.is_system and u.status='active' and u.realm_id=${platformRealmId} ${lock ? sql`for share of u,a,r` : sql``}`,
  );
  return eligible.rows.length ? row : null;
}
async function verified(db: Database, user: string, lock: boolean) {
  return !!(
    await db.execute(
      sql`select from iam.auth_user where realm_id=${platformRealmId} and id=${user} and status='active' and email_verified and not synthetic_email ${lock ? sql`for share` : sql``}`,
    )
  ).rows.length;
}
export class OwnershipRefusal extends Error {
  constructor(readonly code: "INVALID_TRANSFER" | "FORBIDDEN" | "PURGED") {
    super(code);
  }
}

export async function initiate(
  db: Database,
  auth: WorkflowAuthorizationContext,
  input: OwnerRequest,
) {
  const actor = auth.subject;
  if (auth.kind === "operator") {
    await authorize(db, auth, input.kind === "invite" ? "owners:invite" : "ownership:transfer");
  } else if (
    input.kind !== "propose" ||
    auth.kind !== "tenant" ||
    auth.organizationId !== input.target ||
    !(await verified(db, actor, true))
  ) {
    throw new OwnershipRefusal("FORBIDDEN");
  }
  if (input.kind === "invite") {
    const i = invitation.parse(input);
    return (
      await db.execute<{ id: string }>(
        sql`insert into iam.owner_invitation(email,handle,display_name,profile_code,initiator) values(${i.email},${i.handle},${i.displayName},${i.profileCode},${actor}) returning id`,
      )
    ).rows[0].id;
  }
  const { target, recipient } = proposal.parse(input);
  const owner = await currentOwner(db, target, recipient, true);
  if (!owner || actor === recipient || (auth.kind !== "operator" && owner.user_id !== actor)) {
    throw new OwnershipRefusal("INVALID_TRANSFER");
  }
  return (
    await db.execute<{ id: string }>(
      sql`insert into iam.transfer_proposal(organization_id,previous_owner,recipient,initiator,operator_epoch) values(${target},${owner.user_id},${recipient},${actor},${auth.kind === "operator" ? auth.roleEpoch : null}) returning id`,
    )
  ).rows[0].id;
}
export async function acceptance(
  db: Database,
  instance: string,
  id: string,
  proposalId: string,
  user: string,
  session: string,
  lock: boolean,
) {
  const read = async () =>
    (
      await db.execute<{
        previous_owner: string;
        initiator: string;
        operator_epoch: number | null;
        fresh: boolean;
      }>(sql`
 select p.previous_owner,p.initiator,p.operator_epoch,exists(
   select from iam.auth_session s where s.user_id=p.recipient and s.id=${session} and s.realm_id=${platformRealmId}
   and not s.operator_session and s.created_at>=p.created_at and s.expires_at>clock_timestamp()
 ) as fresh from iam.transfer_proposal p
 where p.id=${proposalId} and p.organization_id=${id} and p.recipient=${user} and not p.closed`)
    ).rows[0];
  const p = await read();
  if (!p) {
    return { error: "STALE_PROPOSAL" } as const;
  }
  if (!p.fresh) {
    return { error: "REAUTHENTICATION_REQUIRED" } as const;
  }
  let capacity: string | null | false = null;
  if (lock) {
    capacity = await ownerCapacity(db, instance, user, p.previous_owner);
    // A grouped acceptance may also invite members. Take both policies before the parent.
    await policy(db, "organization", id);
    if (p.operator_epoch !== null) {
      await lockOperatorChanges(db);
    }
    await db.execute(sql`select from iam.organization where id=${id} for update`);
    const current = await read();
    if (!current) {
      return { error: "STALE_PROPOSAL" } as const;
    }
    if (!current.fresh) {
      return { error: "REAUTHENTICATION_REQUIRED" } as const;
    }
  }
  const owner = await currentOwner(db, id, user, lock);
  if (!owner || owner.user_id !== p.previous_owner) {
    return { error: "STALE_PROPOSAL" } as const;
  }
  if (p.operator_epoch !== null) {
    const profile = await operatorProfile(db, p.initiator);
    if (
      !profile ||
      profile.epoch !== p.operator_epoch ||
      !profile.capabilities.includes("ownership:transfer")
    ) {
      return { error: "FORBIDDEN" } as const;
    }
  } else if (p.initiator !== owner.user_id || !(await verified(db, p.initiator, lock))) {
    return { error: "FORBIDDEN" } as const;
  }
  if (capacity) {
    return { error: capacity };
  }
  return { from: { userId: owner.user_id, membershipId: owner.id, organizationId: id } };
}
