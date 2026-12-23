import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../infrastructure/db/database.js";
import { projectPayload } from "./redaction.js";

export interface Deployment {
  instance: string;
  environment: string;
  schema: string;
  databaseRef: string;
  applications: string[];
}

// Workflow IDs may incorporate a caller-supplied key. Address a specific
// incarnation without returning the raw key or accepting it as a search term.
const reference = z.string().regex(/^[0-9]{1,15}-[0-9a-f]{64}$/);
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
  const [time, fingerprint] = ref.split("-");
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
    const { environment, databaseRef, schema } = this.owner;
    return (
      await this.db.execute<{
        id: string;
        application: string;
        runtime: string;
        version: string;
        state: string;
        lastHeartbeatAt: string;
        stale: boolean;
      }>(sql`SELECT e.id,a.name AS application,e.runtime,e.application_version AS version,e.state,
        to_char(e.last_heartbeat_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "lastHeartbeatAt",
        e.last_heartbeat_at + a.executor_timeout_seconds * interval '1 second' <= clock_timestamp() AS stale
      FROM workflow_control.executor e
      JOIN workflow_control.application a ON a.id=e.application_id
      WHERE e.retired_at IS NULL AND a.enabled AND a.environment=${environment}
        AND a.database_ref=${databaseRef} AND a.system_schema=${schema}
        AND a.name IN ${this.applications()}
      ORDER BY a.name,e.id`)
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
        startedAt: string;
        updatedAt: string;
        attempts: number;
      }>(sql`SELECT w.created_at::text || '-' || ${digest} AS id,
      w.attributes->>'zaytraOperation' AS operation, w.status, w.queue_name AS queue,
      w.application_name AS application, coalesce(w.recovery_attempts, 0)::int AS attempts,
      to_char(to_timestamp(w.created_at/1000.0) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startedAt",
      to_char(to_timestamp(w.updated_at/1000.0) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
      ${this.retained()}
      ${id ? locate(id, true) : sql.empty()}
      ${cursor ? locate(cursor, false) : sql.empty()}
      ${status ? sql`AND w.status=${status}` : sql.empty()}
      ${operation ? sql`AND w.attributes->>'zaytraOperation'=${operation}` : sql.empty()}
      ORDER BY w.created_at DESC,${digest} DESC LIMIT ${limit + 1}`)
    ).rows;
    const items = rows.slice(0, limit);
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
