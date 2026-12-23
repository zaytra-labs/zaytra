import type { Pool, PoolClient } from "pg";
import {
  buildIdempotencyKey,
  hashContent,
  IdempotencyConflictError,
  InvalidTimeWindowIdempotencyContextError,
  type TimeWindowIdempotencyContext,
  type ClientIdempotencyContext,
} from "../idempotency/index.js";

type Choice = {
  state: string;
  scope: unknown;
  command_id: string;
  request_hash: string;
  first_ms: string;
  expires_ms: string;
};

/** Bound external waits under the window lock. Only the caller writes the acknowledgement. */
export async function windowResponse<T>(response: Promise<T>, message: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      response,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), 30000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

export async function withWindowLock<T>(
  pool: Pool,
  key: string,
  work: (tx: PoolClient) => Promise<T>,
) {
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
    const value = await work(tx);
    await tx.query("COMMIT");
    return value;
  } catch (error) {
    await tx.query("ROLLBACK");
    throw error;
  } finally {
    tx.release();
  }
}

/** The reservation commits independently of DBOS. Never wait for workflow completion here. */
export async function acceptWindow<T>(
  pool: Pool,
  application: string,
  workflow: string,
  input:
    | TimeWindowIdempotencyContext
    | (ClientIdempotencyContext & { resourceId: string; operation: string }),
  requestHash: string,
  source: unknown,
  scope: unknown,
  accept: (commandId: string, original: unknown) => Promise<T>,
  deliveryId?: string,
  authorizeNew?: () => Promise<void>,
): Promise<T> {
  const candidate = buildIdempotencyKey(workflow, input);
  const { organizationId, actorId, resourceId, operation } = input;
  // Client keys have one durable reservation per principal and scope. No wall
  // clock enters identity selection, and the raw caller key is never persisted.
  const t = input.source === "client" ? 0 : input.requestTimestamp;
  const windowMs = input.source === "client" ? Number.MAX_SAFE_INTEGER : input.windowMs;
  if (!operation.trim() || !resourceId.trim() || !Number.isSafeInteger(t + windowMs)) {
    throw new InvalidTimeWindowIdempotencyContextError("Invalid target or expiry");
  }
  const key = JSON.stringify([
    workflow,
    input.callerService ?? null,
    input.instanceId ?? null,
    organizationId ?? null,
    input.projectId ?? null,
    actorId ?? null,
    resourceId,
    operation,
    input.source === "client" ? candidate : (input.contentHash ?? hashContent(input.content)),
    input.source === "client" ? "client" : windowMs,
  ]);
  const identity = [application, key];
  const lock = JSON.stringify(identity);
  function match(row: Choice | undefined) {
    if (!row || row.request_hash !== requestHash) {
      throw new IdempotencyConflictError();
    }
    return row.command_id;
  }
  const lookup = async (tx: Pool | PoolClient) => {
    // Prefer an interval covering t, then the nearest later reservation (out-of-order arrival).
    const { rows } = await tx.query<Choice>(
      `SELECT state,command_id,request_hash,first_ms,expires_ms FROM workflow_runtime.command_window
     WHERE application=$1 AND semantic_key=$2 AND expires_ms>$3
     ORDER BY expires_ms LIMIT 1`,
      [...identity, t],
    );
    const row = rows[0];
    if (row) {
      if (Number(row.first_ms) >= t + windowMs) {
        throw new InvalidTimeWindowIdempotencyContextError("Request predates the retained window");
      }
      match(row);
      return row;
    }
    return undefined;
  };
  // Policy checks may involve another service. Never hold a connection during them.
  const previous = deliveryId ? undefined : await lookup(pool);
  let selected = deliveryId ?? previous?.command_id;
  if (previous?.state === "reserved") {
    await authorizeNew?.();
  }
  if (!selected) {
    await authorizeNew?.();
    selected = await withWindowLock(pool, lock, async (tx) => {
      const winner = await lookup(tx);
      if (winner) {
        return winner.command_id;
      }
      await tx.query(
        `INSERT INTO workflow_runtime.command_window
      (application,semantic_key,first_ms,expires_ms,command_id,request_hash,source_service,scope,state)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'reserved')`,
        [...identity, t, t + windowMs, candidate, requestHash, source, JSON.stringify(scope ?? {})],
      );
      return candidate;
    });
  }
  const commandId = selected;
  return withWindowLock(pool, lock, async (tx) => {
    const args = [...identity, commandId];
    const { rows } = await tx.query<Choice>(
      `SELECT command_id, request_hash,state,scope FROM workflow_runtime.command_window
      WHERE application=$1 AND semantic_key=$2 AND command_id=$3 FOR UPDATE`,
      args,
    );
    match(rows[0]);
    if (deliveryId && rows[0]?.state !== "accepted") {
      throw new IdempotencyConflictError();
    }
    const handle = await windowResponse(
      accept(commandId, rows[0]!.scope),
      "Workflow acceptance timed out",
    );
    await tx.query(
      `UPDATE workflow_runtime.command_window SET state='accepted'
      WHERE application=$1 AND semantic_key=$2 AND command_id=$3 AND state='reserved'`,
      args,
    );
    return handle;
  });
}
