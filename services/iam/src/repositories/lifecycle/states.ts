import { sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";
import type { Target } from "../../services/lifecycle/contracts.js";

export interface Layer {
  active: boolean;
  generation: number;
  actor: string;
  reason: string;
  changedAt: string;
  externalRef?: string;
}
export type Resource = {
  id: string;
  name: string;
  state: string;
  generation: number;
  suspended: boolean;
  holds: Partial<Record<"BILLING" | "OPERATOR", Layer>>;
  requestId: string | null;
  cutoffAt: string | null;
  purgeDeadlineAt: string | null;
  withinRecovery: boolean;
};

const columns = sql`r.id,r.name,r.lifecycle_state AS state,r.lifecycle_generation AS generation,
  r.holds,r.suspended,r.request_id AS "requestId",
  coalesce(r.purge_deadline_at > statement_timestamp(), false) AS "withinRecovery",
  to_char(r.cutoff_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cutoffAt",
  to_char(r.purge_deadline_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "purgeDeadlineAt"`;

export function table(target: Target) {
  return target.projectId ? sql`iam.project` : sql`iam.organization`;
}

export async function lockResource(db: Database, target: Target) {
  const project = target.projectId;
  const result = await db.execute<Resource>(sql`
    SELECT ${columns} FROM ${table(target)} r
    WHERE r.id=${project ?? target.organizationId} AND r.deleted_at IS NULL AND NOT r.provisioning
    ${project ? sql`AND r.organization_id=${target.organizationId}` : sql.empty()}
    FOR UPDATE OF r`);
  return result.rows[0] as Resource | undefined;
}

function effectiveState(state: string, parent: string, suspended: boolean, status: string) {
  if (state === "PURGED") {
    return state;
  }
  if (parent === "PURGING" || parent === "PURGED") {
    return parent;
  }
  if (state !== "ACTIVE") {
    return state;
  }
  if (parent !== "ACTIVE") {
    return parent;
  }
  return suspended ? "SUSPENDED" : status;
}

function view(r: Resource, inherited = false, parent = "ACTIVE", status = "ACTIVE") {
  const suspended = r.suspended || inherited;
  return {
    handle: r.name,
    lifecycle: r.state,
    lifecycleGeneration: r.generation,
    effectiveState: effectiveState(r.state, parent, suspended, status),
    effectiveSuspended: suspended,
    holds: Object.entries(r.holds).map(([source, layer]) => ({
      source,
      active: layer.active,
      generation: layer.generation,
      changedAt: layer.changedAt,
      reason: layer.reason,
    })),
    deletionRequest:
      r.state === "PENDING_DELETION"
        ? {
            requestId: r.requestId,
            cutoffAt: r.cutoffAt,
            purgeDeadlineAt: r.purgeDeadlineAt,
            withinRecovery: r.withinRecovery && parent !== "PURGING" && parent !== "PURGED",
          }
        : null,
  };
}

interface Page {
  organizationId?: string;
  cursor?: string;
  limit: number;
}

export async function organizationStates(db: Database, query: Page) {
  const result = await db.execute<Resource & { owner: string | null }>(sql`
    SELECT ${columns},m.user_id AS owner FROM iam.organization r
    LEFT JOIN iam.organization_member m ON m.organization_id=r.id AND m.is_owner
    WHERE true
    ${query.organizationId ? sql`AND r.id=${query.organizationId}` : sql.empty()}
    ${query.cursor ? sql`AND r.id>${query.cursor}` : sql.empty()}
    ORDER BY r.id LIMIT ${query.limit + 1}`);
  const page = result.rows.slice(0, query.limit);
  return {
    items: page.map((r) => ({
      organizationId: r.id,
      ownerUserId: r.owner,
      ...view(r),
    })),
    nextCursor: result.rows.length > query.limit ? page.at(-1)!.id : null,
  };
}

export async function projectStates(db: Database, query: Page) {
  const result = await db.execute<
    Resource & {
      parent: string;
      parentLifecycle: string;
      inherited: boolean;
      status: string;
    }
  >(sql`
    SELECT ${columns},o.id AS parent,o.lifecycle_state AS "parentLifecycle",o.suspended AS inherited,r.status
    FROM iam.project r JOIN iam.organization o ON o.id=r.organization_id
    WHERE NOT r.provisioning AND (r.deleted_at IS NULL OR r.lifecycle_state IN ('PURGING','PURGED'))
    ${query.organizationId ? sql`AND r.organization_id=${query.organizationId}` : sql.empty()}
    ${query.cursor ? sql`AND r.id>${query.cursor}` : sql.empty()}
    ORDER BY r.id LIMIT ${query.limit + 1}`);
  const page = result.rows.slice(0, query.limit);
  return {
    items: page.map((r) => ({
      organizationId: r.parent,
      parentLifecycle: r.parentLifecycle,
      inheritedSuspension: r.inherited,
      projectId: r.id,
      status: r.status.toUpperCase(),
      ...view(r, r.inherited, r.parentLifecycle, r.status.toUpperCase()),
    })),
    nextCursor: result.rows.length > query.limit ? page.at(-1)!.id : null,
  };
}
