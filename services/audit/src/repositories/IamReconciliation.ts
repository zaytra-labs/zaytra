import { instantParam } from "@zaytra/drizzle-query";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./models/index.js";
import type { Database } from "../infrastructure/db/database.js";

const response = z.strictObject({
  instanceId: z.string(),
  transactions: z
    .array(
      z.strictObject({
        source: z.uuid(),
        xid: z.string().regex(/^[1-9][0-9]{0,19}$/),
        status: z.enum(["committed", "aborted", "in progress"]).nullable(),
      }),
    )
    .max(500),
});

type Lookup = (input: {
  instanceId: string;
  transactions: { source: string; xid: string }[];
}) => Promise<unknown>;

const pageSize = 500;
type Position = { at: string; actionId: string };
type RetryRange = { from: Position; through: Position };
type Page = {
  after?: Position;
  before?: Position;
  reverse?: boolean;
  retry?: RetryRange;
};
type Batch = {
  fetched: number;
  written: number;
  last?: Position;
  retry?: RetryRange;
};

function key(position: Position) {
  return sql`(${instantParam(position.at)}, ${position.actionId}::text)`;
}

/** Advance by scanned keys even if the whole page is settled or still in progress. */
export async function reconcileIamSecurity(
  db: Database,
  instanceId: string,
  lookup: Lookup,
  page: Page = {},
) {
  const position = sql`(e.recorded_at, e.action_id)`;
  const order = page.reverse ? sql`DESC` : sql`ASC`;
  // Limit before checking resolutions. A restart can walk a large retained
  // history, but no single query needs to scan it to find an unresolved row.
  const scan = await db.execute<
    Position & { id: string; source: string; xid: string; settled: boolean }
  >(sql`
    WITH page AS MATERIALIZED (
      SELECT e.recorded_at, e.action_id, e.security
      FROM audit.platform_audit_entries e
      WHERE e.instance_id = ${instanceId} AND e.security ? 'transaction'
        ${page.after ? sql`AND ${position} > ${key(page.after)}` : sql.empty()}
        ${page.before ? sql`AND ${position} < ${key(page.before)}` : sql.empty()}
        ${page.retry ? sql`AND ${position} BETWEEN ${key(page.retry.from)} AND ${key(page.retry.through)}` : sql.empty()}
      ORDER BY e.recorded_at ${order}, e.action_id ${order}
      LIMIT ${pageSize}
    )
    SELECT e.recorded_at AS at, e.action_id AS "actionId",
           e.security->>'eventId' AS id, e.security->'transaction'->>'source' AS source,
           e.security->'transaction'->>'xid' AS xid,
           EXISTS (
             SELECT 1 FROM audit.platform_audit_entries r
             WHERE r.instance_id = ${instanceId} AND r.caller = 'iam'
               AND r.action_id = 'iam:resolution:' || (e.security->>'eventId')
           ) AS settled
    FROM page e ORDER BY e.recorded_at ${order}, e.action_id ${order}`);
  const last = scan.rows.at(-1);
  const result: Batch = {
    fetched: scan.rows.length,
    written: 0,
    last: last && { at: last.at, actionId: last.actionId },
  };
  const rows = scan.rows.filter((row) => !row.settled);
  if (!rows.length) {
    return result;
  }
  const transactions = new Map(
    rows.map(({ source, xid }) => [source + ":" + xid, { source, xid }]),
  );
  const reply = response.parse(
    await lookup({ instanceId, transactions: [...transactions.values()] }),
  );
  const results = new Map(reply.transactions.map((t) => [t.source + ":" + t.xid, t.status]));
  if (
    reply.instanceId !== instanceId ||
    results.size !== transactions.size ||
    reply.transactions.length !== results.size
  ) {
    throw new Error("IAM_AUDIT_STATUS_MISMATCH");
  }
  const resolved = [];
  const deferred: Position[] = [];
  for (const { id, source, xid, at, actionId } of rows) {
    const status = results.get(source + ":" + xid);
    if (status === undefined) {
      throw new Error("IAM_AUDIT_STATUS_MISMATCH");
    }
    if (status === "in progress") {
      deferred.push({ at, actionId });
      continue;
    }
    // An expired PostgreSQL status is never evidence of a commit or an abort.
    const outcome = status ?? "unknown";
    const digest = createHash("sha256")
      .update(JSON.stringify([instanceId, id, source, xid, outcome]))
      .digest("hex");
    resolved.push({ id, outcome, digest });
  }
  if (deferred.length) {
    if (page.reverse) {
      deferred.reverse();
    }
    result.retry = { from: deferred[0]!, through: deferred.at(-1)! };
  }
  if (!resolved.length) {
    return result;
  }
  const written = await db.execute(sql`
    INSERT INTO audit.platform_audit_entries
      (instance_id, caller, action_id, digest, actor_id, mode, source, role_snapshot,
       action, target, reason, result, organization_id, security)
    SELECT e.instance_id, e.caller, 'iam:resolution:' || r.id, r.digest,
           e.actor_id, 'SYSTEM', 'SYSTEM', '{}'::jsonb, e.action, e.target, r.outcome,
           CASE r.outcome WHEN 'committed' THEN 'ALLOWED' WHEN 'aborted' THEN 'FAILED' ELSE 'UNKNOWN' END,
           e.organization_id, jsonb_build_object('schemaVersion', 1, 'phase', 'resolution',
             'eventId', 'resolution:' || r.id, 'parentEventId', r.id, 'outcome', r.outcome)
    FROM jsonb_to_recordset(${JSON.stringify(resolved)}::jsonb) AS r(id text, outcome text, digest text)
    JOIN audit.platform_audit_entries e ON e.instance_id = ${instanceId}
      AND e.caller = 'iam' AND e.action_id = 'iam:' || r.id AND e.security ? 'transaction'
    ON CONFLICT DO NOTHING`);
  result.written = written.rowCount ?? 0;
  return result;
}

/** Cursors are hints only. On restart recover from the immutable journal, newest first. */
export class IamReconciler {
  private live?: Position;
  private history?: Position;
  private readonly deferred: RetryRange[] = [];

  constructor(private readonly instanceId: string) {}

  async run(pool: Pool, lookup: Lookup) {
    const client = await pool.connect();
    const lock = "audit.iam.reconcile:" + this.instanceId;
    let discard = false;
    // The connection can fail while idle between queries during an IAM call.
    // A checked-out pg client has no pool error listener until release.
    const disconnected = () => {
      discard = true;
    };
    client.on("error", disconnected);
    try {
      const acquired = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
        [lock],
      );
      if (!acquired.rows[0]?.locked) {
        return;
      }
      try {
        // A session lock on an independent connection, never a transaction
        // or a slot from the shared IAM pool, spans the bounded status calls.
        await this.drain(drizzle(client, { schema }), lookup);
      } finally {
        await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [lock]);
      }
    } catch (error) {
      discard = true;
      throw error;
    } finally {
      client.off("error", disconnected);
      client.release(discard);
    }
  }

  private async drain(db: Database, lookup: Lookup) {
    // Writers use server time at insertion and a four-second transaction
    // timeout. Seal only older ranges so a late commit cannot fall behind us.
    const { rows } = await db.execute<{ recent: string; cutoff: string }>(sql`
      SELECT (statement_timestamp() - interval '2 minutes') AS recent,
             (statement_timestamp() - interval '5 seconds') AS cutoff`);
    const cutoff = { at: rows[0]!.cutoff, actionId: "" };
    if (!this.live) {
      this.live = { at: rows[0]!.recent, actionId: "" };
      this.history = this.live;
    }
    const retryCount = Math.min(this.deferred.length, 20);
    const scan = async (page: Page) => {
      const batch = await reconcileIamSecurity(db, this.instanceId, lookup, page);
      if (batch.retry) {
        // Keep only the two bounds of the unresolved part of this sealed page.
        this.deferred.push(batch.retry);
      }
      return batch;
    };
    for (let n = 0; n < 20; n++) {
      const batch = await scan({ after: this.live, before: cutoff });
      if (batch.fetched < pageSize) {
        this.live = cutoff;
        break;
      }
      this.live = batch.last!;
    }
    // Rotate previously blocked pages separately from new work. Only remove
    // the old range after the lookup and any resulting insert have succeeded.
    for (let n = 0; n < retryCount; n++) {
      await scan({ retry: this.deferred[0]! });
      this.deferred.shift();
    }
    for (let n = 0; n < 2 && this.history; n++) {
      const batch = await scan({ before: this.history, reverse: true });
      this.history = batch.fetched === pageSize ? batch.last : undefined;
    }
  }
}
