import { sql } from "drizzle-orm";
import { platformRealmId } from "../models/auth.js";
import type { Database } from "../../infrastructure/db/database.js";

const owner = sql`from iam.organization o
  join iam.organization_member m on m.organization_id=o.id and m.is_owner
  join iam.auth_user u on u.id=m.user_id and u.realm_id=${platformRealmId}
  where not o.provisioning and o.deleted_at is null and u.status='active'
    and u.email_verified and not u.synthetic_email`;

export async function ownerContact(db: Database, organizationId: string, ownerUserId: string) {
  const [row] = (
    await db.execute<{ email: string }>(sql`select u.email ${owner}
    and o.id=${organizationId} and m.user_id=${ownerUserId}
    and o.lifecycle_state in ('ACTIVE','PENDING_DELETION')`)
  ).rows;
  if (!row) {
    throw Error("FORBIDDEN");
  }
  return { email: row.email };
}

/** The sole live exception to a billing hold. Never used for tenant or project admission. */
export async function recoveryOrganizations(db: Database, subject: string, id?: string) {
  return (
    await db.execute<{ id: string; name: string }>(sql`select o.id, o.name ${owner}
    and m.user_id=${subject} and o.lifecycle_state='ACTIVE'
    and o.holds #>> '{BILLING,active}'='true'
    and coalesce(o.holds #>> '{OPERATOR,active}', 'false')='false'
    ${id ? sql`and o.id=${id}` : sql.empty()}
    order by o.id`)
  ).rows;
}
