import { instantParam } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";

type Selection = {
  organizationId?: string;
  projectId?: string;
  projectName?: string;
  subject?: string;
  scheduledFor?: string;
};

// No caches. Membership gates the diagnostic for a human requester. The IAM
// authorization snapshot remains the only source of grants. An inactive project
// can still be read. Its action-specific policy controls writes.
export async function admission(db: Database, selection: Selection) {
  const { organizationId, projectId, projectName, subject, scheduledFor } = selection;
  if (!organizationId && !projectName) {
    return "denied";
  }
  const project = !!(projectId || projectName);
  const [row] = (
    await db.execute<{ blocked: boolean }>(sql`
    SELECT o.suspended OR o.lifecycle_state <> 'ACTIVE'
      ${project ? sql`OR p.suspended OR p.lifecycle_state <> 'ACTIVE'` : sql.empty()}
      OR EXISTS(SELECT FROM iam.instance_settings WHERE maintenance
        ${scheduledFor ? sql`OR resumed_at > ${instantParam(scheduledFor)}` : sql.empty()})
      ${
        scheduledFor
          ? sql`OR coalesce(greatest(o.resumed_at
        ${project ? sql`,p.resumed_at` : sql.empty()}) > ${instantParam(scheduledFor)}, false)`
          : sql.empty()
      }
      AS blocked
    FROM iam.organization o
    ${
      project
        ? sql`JOIN iam.project p ON p.organization_id=o.id
      AND NOT p.provisioning
      ${projectId ? sql`AND p.id=${projectId}` : sql.empty()}
      ${projectName ? sql`AND p.name=${projectName} AND p.deleted_at IS NULL` : sql.empty()}`
        : sql.empty()
    }
    ${subject ? sql`JOIN iam.organization_member m ON m.organization_id=o.id AND m.user_id=${subject}` : sql.empty()}
    WHERE NOT o.provisioning
      ${organizationId ? sql`AND o.id=${organizationId}` : sql.empty()}
      AND (o.deleted_at IS NULL OR o.lifecycle_state IN ('PURGING','PURGED'))
      ${project ? sql`AND (p.deleted_at IS NULL OR p.lifecycle_state IN ('PURGING','PURGED'))` : sql.empty()}
    LIMIT 1`)
  ).rows;
  if (!row) {
    return "denied";
  }
  return row.blocked ? "suspended" : "allowed";
}
