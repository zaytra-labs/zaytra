import { sql, type SQL } from "drizzle-orm";
import { RetryableError } from "@zaytra/service-runtime";
import type { Database } from "../../infrastructure/db/database.js";
import type { Target } from "../../services/lifecycle/contracts.js";

function selectors({ organizationId, projectId }: Target) {
  const commands = sql`organization_id=${organizationId}
    ${projectId ? sql`AND project_id=${projectId}` : sql.empty()}`;
  const projects = sql`SELECT id::text FROM iam.project WHERE organization_id=${organizationId}
    ${projectId ? sql`AND id=${projectId}` : sql.empty()}`;
  const provision = sql`SELECT provision_id FROM iam.organization WHERE id=${organizationId}`;
  const ownership = sql`r.operation='ownershipProposal' AND (
    r.result#>>'{value,fact,organizationId}'=${organizationId}::text
    OR r.result#>>'{value,id}' IN (SELECT id::text FROM iam.owner_invitation
      WHERE accepted_provision_id=(${provision})))`;
  const applications = sql`r.operation LIKE 'applicationUpdate:%' AND EXISTS (
    SELECT FROM iam.command_result binding WHERE binding.command_id=r.command_id
    AND binding.operation='applicationUpdate.target' AND binding.result->>'value'=${organizationId}::text)`;
  return { commands, projects, provision, ownership, applications };
}

// Every test is scoped to the purged target. In particular an unrelated
// organization's outstanding event cannot keep a project in PURGING.
export async function requireSettled(db: Database, target: Target) {
  const { commands, projects, provision, ownership, applications } = selectors(target);
  const observed = (effect: string) => sql`EXISTS (
    SELECT FROM iam.command_result e WHERE e.command_id=r.command_id
    AND e.operation=${"effect:" + effect} AND e.result->'value'='true'::jsonb)`;
  const pending = await db.execute(sql`
    SELECT FROM iam.lifecycle_command WHERE ${commands} AND NOT settled
    UNION ALL SELECT FROM iam.command_result r
      WHERE ((r.operation='projectCreate.application' AND r.result#>>'{value,subject,id}' IN (${projects}))
        OR (r.operation='projectUpdate' AND r.result#>>'{value,result,projectId}' IN (${projects})
          AND r.result->'value' ? 'application')) AND NOT ${observed("publish")}
    ${
      target.projectId
        ? sql.empty()
        : sql`
      UNION ALL SELECT FROM iam.command_result r
        WHERE ${applications} AND EXISTS (
          SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.result->'value')='array'
            THEN r.result->'value' ELSE '[]'::jsonb END) AS step
          WHERE (jsonb_array_length(step#>'{changes,invalidations}')>0 AND NOT ${observed("invalidate")})
             OR EXISTS (SELECT FROM jsonb_array_elements(step#>'{changes,statusChanges}') AS change
               WHERE NOT EXISTS (SELECT FROM iam.command_result e
                 WHERE e.command_id=r.command_id AND e.operation='effect:status:' || (change->>'position')
                   AND e.result->'value'='true'::jsonb)))
      UNION ALL SELECT FROM iam.command_result r
        WHERE r.operation='applicationUserDelete'
          AND r.result#>>'{value,organizationId}'=${target.organizationId}::text
          AND r.result#>>'{value,deletedAt}' IS NOT NULL AND NOT ${observed("publish")}
      UNION ALL SELECT FROM iam.organization_update_result
        WHERE organization_id=${target.organizationId} AND completed_at IS NULL
      UNION ALL SELECT FROM iam.command_result r
        WHERE (r.command_id=(${provision}) AND r.operation='organizationCreate.application'
          AND NOT ${observed("activated")}) OR (${ownership} AND NOT ${observed("ownershipAudit")})`
    }
    LIMIT 1`);
  if (pending.rows.length) {
    throw new RetryableError("Unsettled tenant command");
  }
}

// Called only after final publication. Keep the input hash and the scoped
// identity, and return a terminal outcome on a later receipt-only replay.
export async function compactReceipts(db: Database, target: Target) {
  await requireSettled(db, target);
  const { organizationId, projectId } = target;
  const { commands, projects, provision, ownership, applications } = selectors(target);
  await db.execute(sql`UPDATE iam.lifecycle_command SET outcome='{"state":"PURGED"}'
    WHERE ${commands} AND settled`);
  await db.execute(sql`
    UPDATE iam.command_result SET result='{"value":{"result":{"state":"PURGED"}},"dates":[]}'
    WHERE operation='lifecycle' AND command_id IN
      (SELECT command_id FROM iam.lifecycle_command WHERE ${commands} AND settled)`);

  const purged = sql`jsonb_build_object('projectId',null,'applied',false,'userErrors',
    jsonb_build_array(jsonb_build_object('code','PURGED','message','Project purged','field',null)))`;
  await db.execute(sql`UPDATE iam.command_result r SET result=jsonb_build_object(
      'value',jsonb_build_object('result',${purged},'changes','[]'::jsonb),'dates','[]'::jsonb)
    WHERE r.operation='projectUpdate' AND r.result#>>'{value,result,projectId}' IN (${projects})`);
  await db.execute(sql`UPDATE iam.command_result r SET result=jsonb_build_object(
      'value',${purged},'dates','[]'::jsonb)
    WHERE r.operation='projectCreate' AND r.result#>>'{value,projectId}' IN (${projects})`);
  if (projectId) {
    return;
  }

  await db.execute(sql`UPDATE iam.command_result r SET result=jsonb_build_object(
    'value',(SELECT jsonb_agg(jsonb_build_object(
      'result',jsonb_build_object('type',item#>>'{result,type}','applied',false,
        'errors',jsonb_build_array(jsonb_build_object('code','PURGED','message','Application purged','field',null))),
      'changes',null) ORDER BY n)
      FROM jsonb_array_elements(r.result->'value') WITH ORDINALITY AS x(item,n)),
    'dates','[]'::jsonb) WHERE ${applications}`);
  const terminalOperation = (type: SQL) => sql`jsonb_build_object(
    'type',${type},'applied',false,'status','rejected',
    'errors',jsonb_build_array(jsonb_build_object('code','PURGED','message','Organization purged','field',null)))`;
  // A stopped writer may have reserved an attachment without ever committing
  // a result. The acknowledged closeLogoOwner fenced all such attachments.
  // Materialize the original group shape so replay and conflict detection still
  // work when the preparation (including file and attachment IDs) is removed.
  await db.execute(sql`
    INSERT INTO iam.organization_update_result
      (organization_id,actor_id,command_id,input_hash,created_at,completed_at,outcome)
    SELECT organization_id,actor_id,command_id,input_hash,created_at,clock_timestamp(),
      jsonb_build_object('kind','rejected','operations',(
        SELECT jsonb_agg(${terminalOperation(sql`op`)} ORDER BY n)
        FROM unnest(p.operation_types) WITH ORDINALITY AS x(op,n)))
    FROM iam.organization_logo_preparation p WHERE organization_id=${organizationId}
    ON CONFLICT (organization_id,actor_id,command_id) DO NOTHING`);
  await db.execute(sql`UPDATE iam.organization_update_result r SET outcome=jsonb_build_object(
    'kind','rejected','operations',(
      SELECT jsonb_agg(${terminalOperation(sql`item->>'type'`)} ORDER BY n)
      FROM jsonb_array_elements(r.outcome->'operations') WITH ORDINALITY AS x(item,n)))
    WHERE organization_id=${organizationId} AND completed_at IS NOT NULL`);
  await db.execute(sql`DELETE FROM iam.organization_logo_preparation p
    USING iam.organization_update_result r
    WHERE p.organization_id=${organizationId} AND r.organization_id=p.organization_id
      AND r.actor_id=p.actor_id AND r.command_id=p.command_id AND r.input_hash=p.input_hash
      AND r.completed_at IS NOT NULL`);
  const remaining = await db.execute(sql`SELECT FROM iam.organization_logo_preparation
    WHERE organization_id=${organizationId} LIMIT 1`);
  if (remaining.rows.length) {
    throw new RetryableError("Unsettled logo preparation");
  }

  await db.execute(sql`UPDATE iam.command_result r
    SET result='{"value":{"rejection":"PURGED"},"dates":[]}' WHERE ${ownership}`);
  await db.execute(
    sql`DELETE FROM iam.owner_invitation WHERE accepted_provision_id=(${provision})`,
  );
  await db.execute(sql`UPDATE iam.command_result
    SET result='{"value":{"organization":null,"userErrors":[{"code":"PURGED","message":"Organization purged","field":null}]},"dates":[]}'
    WHERE command_id=(${provision}) AND operation='organizationCreate'`);
  await db.execute(sql`UPDATE iam.command_result SET result='{"value":null,"dates":[]}'
    WHERE command_id=(${provision}) AND operation IN
      ('organizationCreate.decision','organizationCreate.application','organizationCreate.policy')`);
}
