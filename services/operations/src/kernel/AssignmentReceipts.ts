import type { ApplyEntitlementsResult } from "../workflows/apply-entitlements/dto/index.js";
import { sql } from "drizzle-orm";
import { hashContent, KernelError } from "@zaytra/service-runtime";
import type { AssignmentEvent, AssignmentRow, Kernel, Request } from "./Kernel.js";

function scopedKey(k: Kernel, { principal, change, operator }: Request) {
  return hashContent([
    k.instance,
    operator ? "operator" : "service",
    operator?.subject ?? principal,
    change.kind,
    change.target,
    change.commandKey,
  ]);
}

export async function bindAssignment(k: Kernel, request: Request, commandId: string) {
  await k.db.execute(sql`
    INSERT INTO operations.assignment_command(scoped_key,target,command_id,input_digest)
    VALUES (${scopedKey(k, request)},${request.change.target},${commandId},${hashContent(request.change)})`);
}

// The caller has already been resolved by the broker or the Ops endpoint.
// A terminal receipt takes precedence over a DBOS result still under retention.
export async function terminalAssignment(k: Kernel, request: Request) {
  const [receipt] = (
    await k.db.execute<{ digest: string; state: string | null }>(sql`
    SELECT c.input_digest AS digest,r.result#>>'{value,state}' AS state
    FROM operations.assignment_command c JOIN operations.command_result r USING(command_id)
    WHERE c.scoped_key=${scopedKey(k, request)} AND r.operation='mutate'`)
  ).rows;
  if (!receipt) {
    return false;
  }
  if (receipt.digest !== hashContent(request.change)) {
    throw new KernelError("Assignment input changed", "IDEMPOTENCY_CONFLICT");
  }
  return receipt.state === "PURGED";
}

const unpublished = sql`r.operation='mutate' AND r.result->'value' ? 'event'
  AND NOT EXISTS (SELECT FROM operations.command_result e
    WHERE e.command_id=r.command_id AND e.operation='effect:publish'
      AND e.result->'value'='true'::jsonb)`;

// The group may have committed just before its worker stopped. Recovery needs
// the original actor and event identity, never an operator session.
export async function outstandingAssignments(k: Kernel, target: string) {
  return (
    await k.db.execute<{ event: AssignmentEvent; requestHash: string }>(sql`
    SELECT r.result#>'{value,event}' AS event,r.input_hash AS "requestHash"
    FROM operations.assignment_command c JOIN operations.command_result r USING(command_id)
    WHERE c.target=${target} AND ${unpublished}
    ORDER BY r.created_at,r.command_id LIMIT 32`)
  ).rows;
}

// The assignment write and retirement both take this row lock. A writer that
// won the race has its own obligation. A later one sees the cancellation fence.
export async function settleAssignment(k: Kernel, row: AssignmentRow) {
  const locked = await k.db.execute<{ ready: boolean }>(sql`
    UPDATE operations.assignment SET purging=true,active=false,activation_error='PUBLICATION_PENDING'
    WHERE target=${row.target} AND provision IS NOT DISTINCT FROM ${row.provision}
      AND NOT cancelled RETURNING initial_event IS NULL AS ready`);
  if (!locked.rows[0]?.ready || (await outstandingAssignments(k, row.target)).length) {
    return false;
  }
  await k.db.execute(sql`
    UPDATE operations.command_result r SET result='{"value":{"state":"PURGED"},"dates":[]}'
    FROM operations.assignment_command c WHERE c.target=${row.target}
      AND r.command_id=c.command_id AND r.operation='mutate'`);
  await k.db.execute(sql`
    UPDATE operations.assignment SET cancelled=true,activation_error=NULL,version_id=NULL,overrides='[]',scheduled='[]'
    WHERE target=${row.target}`);
  // Acknowledgements take the snapshot lock before updating observations.
  await k.db.execute(sql`DELETE FROM operations.snapshot
    WHERE scope='organization' AND target=${row.target}`);
  await k.db.execute(sql`DELETE FROM operations.observation
    WHERE scope='organization' AND target=${row.target}`);
  return true;
}

export function assignmentIdentity({ principal, change }: Request) {
  return {
    source: "client" as const,
    clientKey: change.commandKey,
    apiKeyId: JSON.stringify([principal, change.kind, change.target]),
    requestHash: hashContent(change),
  };
}

export async function publishedAssignment(k: Kernel, request: Request) {
  const [row] = (
    await k.db.execute<{
      digest: string;
      commandId: string;
      requestHash: string;
    }>(sql`SELECT c.input_digest AS digest, c.command_id AS "commandId", r.input_hash AS "requestHash"
    FROM operations.assignment_command c JOIN operations.command_result r USING(command_id)
    WHERE c.scoped_key=${scopedKey(k, request)} AND r.operation='mutate' AND NOT (${unpublished})`)
  ).rows;
  if (!row) {
    return;
  }
  if (row.digest !== hashContent(request.change)) {
    throw new KernelError("Assignment input changed", "IDEMPOTENCY_CONFLICT");
  }
  return (await k.commandResults.read<ApplyEntitlementsResult>(row, "mutate"))?.value;
}
