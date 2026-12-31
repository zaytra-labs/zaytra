import { pgInstant } from "@zaytra/drizzle-query";
import { LimitsService, type Snapshot, type Observation } from "@zaytra/service-config";
import { PolicyStore } from "@zaytra/service-runtime";
import { sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";
import { iamGauges } from "../../gauges.js";
const evaluator = new LimitsService("iam", iamGauges);
export async function hasInstancePolicy(db: Database, instance: string) {
  return (
    (
      await db.execute(
        sql`select from iam.policy_snapshots where scope='instance' and target=${instance}`,
      )
    ).rows.length > 0
  );
}
export function policy(db: Database, scope: Snapshot["scope"], target: string) {
  return new PolicyStore(db, evaluator).lock(scope, target);
}
export function install(db: Database, next: Snapshot, target: string, scope: Snapshot["scope"]) {
  return new PolicyStore(db, evaluator).install(next, scope, target);
}
// Resource rows are the counters. The policy lock serializes increases and replacement.
// Transitions and final deletion cannot increase the total of live and reserved rows.
export async function projectCapacity(db: Database, id: string) {
  const current = await policy(db, "organization", id);
  const [{ n }] = (
    await db.execute<{ n: number }>(
      sql`select count(*)::int n from iam.project where organization_id=${id} and deleted_at is null`,
    )
  ).rows;
  return evaluator.admission(current, "iam.projects", n);
}
export async function memberBudget(db: Database, organizationId: string) {
  const snapshot = await policy(db, "organization", organizationId);
  const [{ n }] = (
    await db.execute<{ n: number }>(sql`
    select count(*)::int n from iam.organization_member where organization_id=${organizationId}`)
  ).rows;
  return (priorDelta: number) => evaluator.admission(snapshot, "iam.members", n + priorDelta, 1);
}

const applicationIdentities = (organizationId: string) => sql`
  from iam.auth_user u join iam.auth_realm r on r.id=u.realm_id
  join iam.application a on a.id=r.application_id
  where r.kind='application' and a.organization_id=${organizationId}`;

export async function applicationCapacity(db: Database, applicationId: string, realmId?: string) {
  // Derive the organization from the stored application, including for non-HTTP imports.
  const [owner] = (
    await db.execute<{ id: string }>(sql`
    select a.organization_id as id from iam.application a
    join iam.auth_realm r on r.application_id=a.id and r.kind='application'
    where a.id=${applicationId} and a.deleted_at is null
      ${realmId ? sql`and r.id=${realmId}` : sql.empty()}`)
  ).rows;
  if (!owner) {
    throw Error("Invalid application realm");
  }
  const snapshot = await policy(db, "organization", owner.id);
  const [{ n }] = (
    await db.execute<{ n: number }>(sql`select count(*)::int n ${applicationIdentities(owner.id)}`)
  ).rows;
  return evaluator.admission(snapshot, "iam.applicationUsers", n);
}

export async function ownerCapacity(db: Database, instance: string, user: string, from?: string) {
  const current = await policy(db, "instance", instance);
  if (!current) {
    return "POLICY_UNAVAILABLE";
  }
  for (const id of (from ? [user, from] : [user]).sort()) {
    await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"iam.owner:" + id},0))`);
  }
  const [totals] = (
    await db.execute<{ n: number; owned: number }>(
      sql`select count(*)::int n,count(m.user_id)::int owned from iam.organization o left join iam.organization_member m on m.organization_id=o.id and m.is_owner and m.user_id=${user} where o.deleted_at is null`,
    )
  ).rows;
  return (
    (!from && evaluator.admission(current, "iam.organizations", totals.n)) ||
    evaluator.admission(current, "iam.organizationsPerUser", totals.owned)
  );
}
export async function report(db: Database, next: Snapshot, instance: string) {
  if (
    next.scope === "organization" &&
    !(
      await db.execute(
        sql`select from iam.organization where id=${next.target} and not provisioning and deleted_at is null`,
      )
    ).rows.length
  ) {
    throw Error("Invalid policy target");
  }
  const installed = await install(
    db,
    next,
    next.scope === "instance" ? instance : next.target,
    next.scope,
  );
  const base = (
    await db.execute<{ revision: number; time: string }>(
      sql`select nextval('iam.observation_revision')::float8 revision,clock_timestamp() as time`,
    )
  ).rows[0];
  const rows = (
    await db.execute<Pick<Observation, "key" | "target" | "value" | "reserved">>(
      next.scope === "organization"
        ? sql`
 select 'iam.projects' as key,${next.target}::text target,count(*)::int value,
 count(*) filter(where provisioning)::int reserved
 from iam.project where organization_id=${next.target} and deleted_at is null
 union all
 select 'iam.members',${next.target}::text,count(*)::int,0
 from iam.organization_member where organization_id=${next.target}
 union all
 select 'iam.applicationUsers',${next.target}::text,count(*)::int,0
 ${applicationIdentities(next.target)}`
        : sql`
 select 'iam.organizations' as key,${instance}::text target,count(*)::int value,
 count(*) filter(where provisioning)::int reserved from iam.organization where deleted_at is null
 union all
 select 'iam.organizationsPerUser',m.user_id,count(*) filter(where m.is_owner)::int,
 count(*) filter(where m.is_owner and o.provisioning)::int
 from iam.organization_member m join iam.organization o on o.id=m.organization_id
 where o.deleted_at is null group by m.user_id`,
    )
  ).rows;
  const observations: Observation[] = rows.map((row) => ({
    ...row,
    revision: base.revision,
    observedAt: pgInstant(base.time),
  }));
  return {
    installed,
    unavailableKeys: evaluator.unavailable(installed),
    observations,
    completeRevision: base.revision,
  };
}
