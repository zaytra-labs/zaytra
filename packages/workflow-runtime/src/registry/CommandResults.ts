import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { WorkflowExecutionContext } from "../core/types.js";
import { IdempotencyConflictError } from "../idempotency/index.js";

export interface CommandTransactions {
  isInTransaction(): boolean;
  getConnection(): Pick<NodePgDatabase, "execute">;
}

// Track dates separately from the value. A user-supplied string or object must never be
// reinterpreted as a type marker. Array indexes and object keys are encoded as path segments.
function encode(value: unknown) {
  const dates: string[][] = [];
  function visit(item: unknown, path: string[]): unknown {
    if (item instanceof Date) {
      dates.push(path);
      return item.toISOString();
    }
    if (Array.isArray(item)) {
      return item.map((v, k) => visit(v, [...path, String(k)]));
    }
    if (item && typeof item === "object") {
      return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, visit(v, [...path, k])]));
    }
    return item;
  }
  return JSON.stringify({ value: visit(value, ["value"]), dates });
}
function decode<T>(stored: { value: T; dates?: string[][] }) {
  for (const path of stored.dates ?? []) {
    if (path[0] !== "value") {
      throw new Error("Invalid receipt path");
    }
    let parent: unknown = stored;
    for (const [index, key] of path.entries()) {
      if (!parent || typeof parent !== "object" || !Object.hasOwn(parent, key)) {
        throw new Error("Invalid receipt key");
      }
      const object = parent as Record<string, unknown>;
      if (index === path.length - 1) {
        const date = object[key];
        if (typeof date !== "string" || new Date(date).toISOString() !== date) {
          throw new Error("Invalid receipt date");
        }
        object[key] = new Date(date);
      } else {
        parent = object[key];
      }
    }
  }
  return { value: stored.value };
}

/** Only pass the domain return value. Never persist input, transport or authorization context. */
export class CommandResults {
  private readonly table;
  private readonly applicationSequence: string;
  private readonly namespace: string;

  constructor(
    schema: string,
    private readonly transactions: CommandTransactions,
  ) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) {
      throw new Error("Invalid command schema");
    }
    this.table = sql`${sql.identifier(schema)}.command_result`;
    this.applicationSequence = schema + ".audit_application_order";
    this.namespace = schema + ".command:";
  }

  /** Capture time under the owner's write lock. Persist this with the step result. */
  async application(
    subject: { type: string; id: string },
    positions: readonly number[],
    groupId = "aggregate",
  ) {
    if (!this.transactions.isInTransaction()) {
      throw new Error("Missing application transaction");
    }
    const [row] = (
      await this.transactions.getConnection().execute<{ at: string; seq: string }>(sql`
      SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at,nextval(${this.applicationSequence}::regclass)::text AS seq`)
    ).rows;
    return {
      subject,
      positions,
      groupId,
      applicationSequence: row!.seq,
      appliedAt: row!.at,
    };
  }

  private identity(ctx: Pick<WorkflowExecutionContext, "commandId" | "requestHash"> | undefined) {
    if (!ctx?.commandId || !ctx.requestHash) {
      throw new Error("Missing command identity");
    }
    return { commandId: ctx.commandId, hash: ctx.requestHash };
  }

  async read<T>(
    ctx: Pick<WorkflowExecutionContext, "commandId" | "requestHash"> | undefined,
    operation: string,
  ): Promise<{ value: T } | undefined> {
    const { commandId, hash } = this.identity(ctx);
    // A changed request cannot acquire a fresh position or publish an unrecorded effect.
    const rows = (
      await this.transactions.getConnection().execute<{
        input_hash: string;
        result: { value: T };
      }>(sql`
      SELECT input_hash, result FROM ${this.table}
      WHERE command_id=${commandId} AND (operation=${operation} OR input_hash<>${hash})
      LIMIT 2`)
    ).rows;
    if (rows.some((row) => row.input_hash !== hash)) {
      throw new IdempotencyConflictError();
    }
    return rows[0] ? decode(rows[0].result) : undefined;
  }

  /** The caller owns the transaction. Only the projected value survives command-history expiry. */
  async once<T>(
    ctx: Pick<WorkflowExecutionContext, "commandId" | "requestHash"> | undefined,
    operation: string,
    write: () => Promise<T>,
    persist: (value: T) => T = (value) => value,
  ): Promise<T> {
    if (!this.transactions.isInTransaction()) {
      throw new Error("Command results require a transaction");
    }
    const { commandId, hash } = this.identity(ctx);
    const connection = this.transactions.getConnection();
    await connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${this.namespace + commandId}::text,0))`,
    );
    const stored = await this.read<T>(ctx, operation);
    if (stored) {
      return stored.value;
    }
    const value = await write();
    await connection.execute(sql`INSERT INTO ${this.table}(command_id,operation,input_hash,result)
      VALUES (${commandId},${operation},${hash},${encode(persist(value))}::jsonb)`);
    return value;
  }
}
