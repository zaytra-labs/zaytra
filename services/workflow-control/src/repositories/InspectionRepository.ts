import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../infrastructure/db/database.js";
import { projectPayload } from "./redaction.js";

export interface Deployment {
  instance: string;
  schema: string;
  applications: string[];
}

// Workflow IDs may incorporate a caller-supplied key. Address a specific
// incarnation without returning the raw key or accepting it as a search term.
const reference = z.string().regex(/^-?[0-9]{1,15}-[0-9a-f]{64}$/);
export const runFilter = z.strictObject({
  cursor: reference.optional(),
  id: reference.optional(),
  operation: z.string().trim().min(1).max(255).optional(),
  status: z
    .string()
    .regex(/^[A-Z_]{1,64}$/)
    .optional(),
  limit: z.number().int().min(1).max(100).default(40),
});
export const disclosure = z.strictObject({
  id: reference,
  reason: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .regex(/^[^\r\n]+$/),
});
type Filter = z.infer<typeof runFilter>;
const digest = sql`encode(sha256(convert_to(w.workflow_uuid,'UTF8')), 'hex')`;
function locate(ref: string, exact: boolean) {
  const separator = ref.lastIndexOf("-");
  const time = ref.slice(0, separator);
  const fingerprint = ref.slice(separator + 1);
  return exact
    ? sql`AND w.created_at=${time}::bigint AND ${digest}=${fingerprint}`
    : sql`AND (w.created_at,${digest}) < (${time}::bigint,${fingerprint})`;
}

export class InspectionRepository {
  constructor(
    private readonly db: Database,
    private readonly owner: Deployment,
  ) {}
  private applications() {
    return this.owner.applications.length
      ? sql`(${sql.join(
          this.owner.applications.map((name) => sql`${name}`),
          sql`,`,
        )})`
      : sql`(NULL)`;
  }
  async executors() {
    return (
      await this.db.execute<{
        id: string;
        application: string;
        runtime: string;
        version: string;
        state: string;
        lastHeartbeatAt: string;
        stale: boolean;
      }>(sql`SELECT encode(sha256(convert_to(json_build_array(application, executor_id, version)::text,'UTF8')), 'hex') AS id,
        application, split_part(executor_id, ':', 1) AS runtime, version,
        CASE WHEN observed_at < clock_timestamp() - interval '60 seconds'
          THEN 'STALE' ELSE 'CONNECTED' END AS state,
        to_char(observed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lastHeartbeatAt",
        observed_at < clock_timestamp() - interval '60 seconds' AS stale
      FROM workflow_runtime.executor_observation
      WHERE deployment=${this.owner.instance} AND system_schema=${this.owner.schema}
        AND application IN ${this.applications()}
      ORDER BY application, executor_id, version`)
    ).rows;
  }
  private retained(payload = false) {
    const schema = sql.identifier(this.owner.schema);
    const joins = payload
      ? sql`LEFT JOIN ${schema}.workflow_input wi ON wi.workflow_uuid = w.workflow_uuid
            LEFT JOIN ${schema}.workflow_output wo ON wo.workflow_uuid = w.workflow_uuid`
      : sql.empty();
    return sql`FROM ${sql.identifier(this.owner.schema)}.workflow_status w ${joins}
      WHERE w.attributes->>'zaytraInstanceId'=${this.owner.instance}
        AND w.attributes->>'zaytraOperation' IS NOT NULL
        AND w.application_name IN ${this.applications()}`;
  }

  async runs({ cursor, id, status, operation, limit }: Filter) {
    const rows = (
      await this.db.execute<{
        id: string;
        operation: string;
        status: string;
        queue: string | null;
        application: string;
        createdMs: string;
        updatedMs: string;
        attempts: number;
      }>(sql`SELECT w.created_at::text || '-' || ${digest} AS id,
      w.attributes->>'zaytraOperation' AS operation, w.status, w.queue_name AS queue,
      w.application_name AS application, coalesce(w.recovery_attempts, 0)::int AS attempts,
      w.created_at::text AS "createdMs", w.updated_at::text AS "updatedMs"
      ${this.retained()}
      ${id ? locate(id, true) : sql.empty()}
      ${cursor ? locate(cursor, false) : sql.empty()}
      ${status ? sql`AND w.status=${status}` : sql.empty()}
      ${operation ? sql`AND w.attributes->>'zaytraOperation'=${operation}` : sql.empty()}
      ORDER BY w.created_at DESC,${digest} DESC LIMIT ${limit + 1}`)
    ).rows;
    // Keep integer DBOS keysets independent of formatting and floating point seconds.
    const items = rows.slice(0, limit).map(({ createdMs, updatedMs, ...row }) => ({
      ...row,
      startedAt: fromEpochMilliseconds(Number(createdMs)),
      updatedAt: fromEpochMilliseconds(Number(updatedMs)),
    }));
    return { items, nextCursor: rows.length > limit ? items.at(-1)!.id : null };
  }

  /** This read is called only after Audit has durably accepted the reason.
   * Raw arguments never cross the service boundary or reach a serializer. */
  async redactedPayload(id: string) {
    const [row] = (
      await this.db.execute<{
        input: string | null;
        output: string | null;
        failed: boolean;
      }>(sql`SELECT CASE WHEN octet_length(wi.inputs)<=65536 THEN wi.inputs END AS input,
      CASE WHEN octet_length(wo.output)<=65536 THEN wo.output END AS output,
      wo.error IS NOT NULL AS failed
      ${this.retained(true)} ${locate(id, true)} LIMIT 1`)
    ).rows;
    return row
      ? {
          input: projectPayload(row.input, true),
          output: projectPayload(row.output, false),
          failed: row.failed,
        }
      : null;
  }
}
