import type { BrokerCallContext } from "@zaytra/service-runtime";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../db/database.js";

// The existing platform realm distinguishes a freshly provisioned IAM database
// from its predecessor. XIDs are strings so the broker cannot round a 64-bit ID.
export async function transactionReference(tx: Database) {
  const { rows } = await tx.execute<{ source: string; xid: string }>(sql`
    SELECT id::text AS source, pg_current_xact_id()::text AS xid
    FROM iam.auth_realm WHERE kind = 'platform'`);
  if (!rows[0]) {
    throw new Error("Missing IAM transaction source");
  }
  return rows[0];
}

export function auditCaller(ctx: BrokerCallContext) {
  return (
    ctx.caller.kind === "action" &&
    ctx.caller.service === "audit" &&
    !ctx.eventHandler &&
    !ctx.app &&
    !ctx.adminContext
  );
}

const request = z.strictObject({
  instanceId: z.string().min(1),
  transactions: z
    .array(
      z.strictObject({
        source: z.uuid(),
        xid: z
          .string()
          .regex(/^[1-9][0-9]{0,19}$/)
          .refine((value) => value.length < 20 || value <= "18446744073709551615"),
      }),
    )
    .min(1)
    .max(500),
});

/** Only Audit can ask about recent top-level transactions. This never repeats a command. */
export async function securityTransactionStatus(
  db: Database,
  instanceId: string,
  raw: unknown,
  ctx: BrokerCallContext,
) {
  if (!auditCaller(ctx)) {
    throw new Error("FORBIDDEN");
  }
  const input = request.parse(raw);
  if (input.instanceId !== instanceId) {
    throw new Error("FORBIDDEN");
  }
  const { rows } = await db.execute<{ source: string; xid: string; status: string | null }>(sql`
    SELECT q.source, q.xid,
      CASE WHEN r.id::text IS DISTINCT FROM q.source THEN NULL
           WHEN q.xid::xid8 >= pg_snapshot_xmax(pg_current_snapshot()) THEN 'in progress'
           ELSE pg_xact_status(q.xid::xid8) END AS status
    FROM jsonb_to_recordset(${JSON.stringify(input.transactions)}::jsonb) AS q(source text, xid text)
    LEFT JOIN iam.auth_realm r ON r.kind = 'platform'`);
  return { instanceId, transactions: rows };
}
