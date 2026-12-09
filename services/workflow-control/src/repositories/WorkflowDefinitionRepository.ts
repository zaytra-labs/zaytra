import { sql, type SQL } from "drizzle-orm";
import type { PageInfo } from "@zaytra/drizzle-query";
import type {
  DbosWorkflowDefinitionOrderByInput,
  DbosWorkflowDefinitionWhereInput,
} from "../api/graphql-admin/generated/types.js";
import { BaseRepository } from "./BaseRepository.js";
import { requireObject, sameJson, type JsonObject } from "./common.js";

export interface WorkflowDefinition {
  id: string;
  applicationId: string;
  service: string;
  workflowName: string;
  workflowClassName: string;
  applicationVersion: string;
  workerGroup: string;
  queueName: string | null;
  metadata: JsonObject;
}

export interface WorkflowDefinitionConnectionInput {
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  where?: DbosWorkflowDefinitionWhereInput | null;
  orderBy?: DbosWorkflowDefinitionOrderByInput[] | null;
}

export interface WorkflowDefinitionConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export class InconsistentWorkflowDefinitionError extends Error {
  readonly code = "INCONSISTENT_WORKFLOW_DEFINITION";
  constructor() {
    super("Connected executors report conflicting workflow definitions");
    this.name = "InconsistentWorkflowDefinitionError";
  }
}

export class WorkflowDefinitionRepository extends BaseRepository {
  async getByInternalIds(ids: readonly string[]): Promise<WorkflowDefinition[]> {
    return ids.map(decodeDefinitionIdentity);
  }

  async getConnection(
    applicationId: string,
    input: WorkflowDefinitionConnectionInput,
  ): Promise<WorkflowDefinitionConnectionResult> {
    const definitions = (await this.live(applicationId)).filter((row) =>
      matchesWhere(row, input.where),
    );
    const order = normalizeOrder(input.orderBy);
    definitions.sort((left, right) => compareDefinitions(left, right, order));
    const signature = JSON.stringify({ where: input.where ?? null, order });
    const { start, end, limit, backward } = pageRange(input, definitions.length, signature);
    const selected = backward
      ? definitions.slice(Math.max(start, end - limit), end)
      : definitions.slice(start, Math.min(start + limit, end));
    const selectedStart = backward ? Math.max(start, end - limit) : start;
    const edges = selected.map((row, index) => ({
      cursor: encodeCursor(signature, selectedStart + index + 1),
      nodeId: encodeDefinitionIdentity(row),
    }));
    return {
      edges,
      pageInfo: {
        hasNextPage: backward ? end < definitions.length : start + limit < end,
        hasPreviousPage: backward ? end - limit > start : start > 0,
        startCursor: edges[0]?.cursor ?? null,
        endCursor: edges.at(-1)?.cursor ?? null,
      },
      totalCount: definitions.length,
    };
  }

  private async live(applicationId: string): Promise<WorkflowDefinition[]> {
    const rows = await this.rows<{ application_version: string; capabilities: JsonObject }>(sql`
      SELECT e.application_version,e.capabilities
      FROM workflow_control.executor e
      JOIN workflow_control.application a ON a.id=e.application_id
      JOIN workflow_control.control_node n ON n.id=e.owner_node_id
      WHERE e.application_id=${applicationId}
        AND a.enabled
        AND e.state='CONNECTED'
        AND e.retired_at IS NULL
        AND n.expires_at>clock_timestamp()
        AND e.last_heartbeat_at>clock_timestamp()-make_interval(secs=>a.executor_timeout_seconds)
      ORDER BY e.executor_id,e.id
    `);
    const definitions = new Map<string, WorkflowDefinition>();
    for (const executor of rows) {
      requireObject(executor.capabilities);
      const declarations = executor.capabilities.workflowDefinitions;
      if (declarations === undefined) continue;
      if (!Array.isArray(declarations)) throw new Error("INVALID_WORKFLOW_DEFINITIONS");
      for (const declaration of declarations) {
        const definition = mapDefinition(applicationId, executor.application_version, declaration);
        const key = definitionKey(definition);
        const existing = definitions.get(key);
        if (existing && !sameJson(withoutId(existing), withoutId(definition)))
          throw new InconsistentWorkflowDefinitionError();
        definitions.set(key, definition);
      }
    }
    return [...definitions.values()];
  }

  private async rows<T>(query: SQL): Promise<T[]> {
    return (await this.connection.execute(query)).rows as unknown as T[];
  }
}

function mapDefinition(
  applicationId: string,
  applicationVersion: string,
  value: unknown,
): WorkflowDefinition {
  requireObject(value);
  for (const key of ["service", "workflowName", "workflowClassName", "workerGroup", "operation"])
    if (typeof value[key] !== "string" || !value[key].trim())
      throw new Error("INVALID_WORKFLOW_DEFINITION");
  if (value.execution !== "direct" && value.execution !== "queued")
    throw new Error("INVALID_WORKFLOW_EXECUTION_MODE");
  if (value.execution === "queued" ? typeof value.queueName !== "string" : value.queueName != null)
    throw new Error("INVALID_WORKFLOW_QUEUE");
  const definition: WorkflowDefinition = {
    id: "",
    applicationId,
    applicationVersion,
    service: value.service as string,
    workflowName: value.workflowName as string,
    workflowClassName: value.workflowClassName as string,
    workerGroup: value.workerGroup as string,
    queueName: value.execution === "queued" ? (value.queueName as string) : null,
    metadata: {
      operation: value.operation,
      execution: value.execution,
      configName: value.configName ?? value.workflowClassName,
    },
  };
  definition.id = encodeDefinitionIdentity(definition);
  return definition;
}

function definitionKey(value: WorkflowDefinition): string {
  return JSON.stringify([
    value.applicationId,
    value.workflowClassName,
    value.metadata.configName,
    value.workflowName,
    value.applicationVersion,
  ]);
}

function withoutId(value: WorkflowDefinition): Omit<WorkflowDefinition, "id"> {
  const { id: _id, ...definition } = value;
  return definition;
}

function encodeDefinitionIdentity(value: WorkflowDefinition): string {
  return Buffer.from(JSON.stringify(withoutId(value))).toString("base64url");
}

function decodeDefinitionIdentity(value: string): WorkflowDefinition {
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Omit<
      WorkflowDefinition,
      "id"
    >;
    if (!decoded.applicationId || !decoded.workflowName || !decoded.workflowClassName)
      throw new Error();
    return { ...decoded, id: value };
  } catch {
    throw new Error("Invalid workflow definition identity");
  }
}

type DefinitionOrder = Array<{ field: keyof WorkflowDefinition; direction: "asc" | "desc" }>;

function normalizeOrder(
  input: readonly DbosWorkflowDefinitionOrderByInput[] | null | undefined,
): DefinitionOrder {
  const values = input?.length
    ? input
    : ([{ field: "workflowName", direction: "asc" }] as DbosWorkflowDefinitionOrderByInput[]);
  const allowed = new Set<keyof WorkflowDefinition>([
    "service",
    "workflowName",
    "workflowClassName",
    "applicationVersion",
    "workerGroup",
    "queueName",
  ]);
  const result = values.map((value) => {
    const field = String(value.field) as keyof WorkflowDefinition;
    if (!allowed.has(field)) throw new Error(`Unsupported definition order field: ${field}`);
    return { field, direction: String(value.direction) === "desc" ? "desc" : "asc" } as const;
  });
  for (const field of ["workflowClassName", "workflowName", "applicationVersion"] as const)
    if (!result.some((value) => value.field === field))
      result.push({ field, direction: result[0]!.direction });
  return result;
}

function compareDefinitions(
  left: WorkflowDefinition,
  right: WorkflowDefinition,
  order: DefinitionOrder,
): number {
  for (const { field, direction } of order) {
    const l = left[field];
    const r = right[field];
    const value =
      l == null ? (r == null ? 0 : 1) : r == null ? -1 : String(l).localeCompare(String(r));
    if (value) return direction === "asc" ? value : -value;
  }
  return 0;
}

function matchesWhere(
  row: WorkflowDefinition,
  where: DbosWorkflowDefinitionWhereInput | null | undefined,
): boolean {
  if (!where) return true;
  const record = where as Record<string, unknown>;
  if (
    Array.isArray(record._and) &&
    !record._and.every((item) => matchesWhere(row, item as DbosWorkflowDefinitionWhereInput))
  )
    return false;
  if (
    Array.isArray(record._or) &&
    !record._or.some((item) => matchesWhere(row, item as DbosWorkflowDefinitionWhereInput))
  )
    return false;
  if (record._not && matchesWhere(row, record._not as DbosWorkflowDefinitionWhereInput))
    return false;
  for (const field of [
    "service",
    "workflowName",
    "workflowClassName",
    "applicationVersion",
    "workerGroup",
    "queueName",
  ] as const) {
    const filter = record[field];
    if (filter && !matchesString(row[field], filter as Record<string, unknown>)) return false;
  }
  return true;
}

function matchesString(value: string | null, filter: Record<string, unknown>): boolean {
  for (const [operator, raw] of Object.entries(filter)) {
    if (raw == null) continue;
    const expected = String(raw);
    if (operator === "_eq" && value !== expected) return false;
    if (operator === "_neq" && value === expected) return false;
    if (operator === "_is" && (raw ? value !== null : value === null)) return false;
    if (operator === "_isNot" && (raw ? value === null : value !== null)) return false;
    if (operator === "_in" && !(raw as unknown[]).map(String).includes(value ?? "")) return false;
    if (operator === "_notIn" && (raw as unknown[]).map(String).includes(value ?? "")) return false;
    if (operator === "_contains" && !value?.includes(expected)) return false;
    if (operator === "_containsi" && !value?.toLowerCase().includes(expected.toLowerCase()))
      return false;
    if (operator === "_notContains" && value?.includes(expected)) return false;
    if (operator === "_notContainsi" && value?.toLowerCase().includes(expected.toLowerCase()))
      return false;
    if (operator === "_startsWith" && !value?.startsWith(expected)) return false;
    if (operator === "_startsWithi" && !value?.toLowerCase().startsWith(expected.toLowerCase()))
      return false;
    if (operator === "_endsWith" && !value?.endsWith(expected)) return false;
    if (operator === "_endsWithi" && !value?.toLowerCase().endsWith(expected.toLowerCase()))
      return false;
  }
  return true;
}

function pageRange(
  input: WorkflowDefinitionConnectionInput,
  total: number,
  signature: string,
): { start: number; end: number; limit: number; backward: boolean } {
  if (input.first != null && input.last != null) throw new Error("Use either first or last");
  const backward = input.last != null;
  const limit = input.first ?? input.last ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error("Definition page size must be between 1 and 100");
  const start = input.after ? decodeCursor(input.after, signature) : 0;
  const end = input.before ? decodeCursor(input.before, signature) - 1 : total;
  return { start: Math.max(0, start), end: Math.min(total, end), limit, backward };
}

function encodeCursor(signature: string, offset: number): string {
  return Buffer.from(JSON.stringify({ v: 1, signature, offset })).toString("base64url");
}

function decodeCursor(cursor: string, signature: string): number {
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
    if (value.v !== 1 || value.signature !== signature || !Number.isSafeInteger(value.offset))
      throw new Error();
    return value.offset as number;
  } catch {
    throw new Error("Definition cursor does not match this connection");
  }
}
