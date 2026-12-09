import { eq, sql, type SQL } from "drizzle-orm";
import type { PageInfo } from "@zaytra/drizzle-query";
import type {
  DbosWorkflowOrderByInput,
  DbosWorkflowWhereInput,
} from "../api/graphql-admin/generated/types.js";
import { BaseRepository } from "./BaseRepository.js";
import { application } from "./models/index.js";
import type { JsonObject } from "./common.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export interface WorkflowRun {
  id: string;
  applicationId: string;
  workflowId: string;
  service: string | null;
  projectId: string | null;
  workflowName: string;
  workflowClassName: string;
  applicationVersion: string | null;
  queueName: string | null;
  executorId: string | null;
  parentWorkflowId: string | null;
  forkedFromWorkflowId: string | null;
  status: string;
  recoveryAttempts: number;
  createdAt: string;
  sourceUpdatedAt: string | null;
  completedAt: string | null;
  attributes: JsonObject;
}

interface SourceRow {
  source_application_id: string;
  workflow_uuid: string;
  service: string | null;
  project_id: string | null;
  status: string;
  name: string;
  class_name: string | null;
  queue_name: string | null;
  executor_id: string | null;
  created_at: string | number;
  updated_at: string | number | null;
  application_version: string | null;
  recovery_attempts: string | number | null;
  forked_from: string | null;
  parent_workflow_id: string | null;
  completed_at: string | number | null;
  attributes: JsonObject | null;
}

interface SourceApplication {
  id: string;
  name: string;
  systemSchema: string;
}

export interface WorkflowRunConnectionInput {
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  where?: DbosWorkflowWhereInput | null;
  orderBy?: DbosWorkflowOrderByInput[] | null;
}

export interface WorkflowRunConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

interface OrderField {
  field: string;
  direction: "asc" | "desc";
  expression: SQL;
  value(row: SourceRow): unknown;
}

interface CursorValue {
  v: 1;
  order: Array<{ field: string; direction: "asc" | "desc" }>;
  values: unknown[];
}

export function workflowIdentity(applicationId: string, workflowId: string): string {
  return Buffer.from(JSON.stringify([applicationId, workflowId])).toString("base64url");
}

export function parseWorkflowIdentity(value: string): {
  applicationId: string;
  workflowId: string;
} {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown;
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 2 ||
      typeof parsed[0] !== "string" ||
      typeof parsed[1] !== "string" ||
      !parsed[0] ||
      !parsed[1]
    )
      throw new Error();
    return { applicationId: parsed[0], workflowId: parsed[1] };
  } catch {
    throw new Error("Invalid workflow repository identity");
  }
}

export class WorkflowRunRepository extends BaseRepository {
  async getConnection(
    scope: { applicationId?: string; projectId?: string },
    input: WorkflowRunConnectionInput,
  ): Promise<WorkflowRunConnectionResult> {
    const applications = await this.applications(scope.applicationId);
    if (!applications.length) return emptyConnection();
    const { limit, backward } = connectionLimit(input);
    const order = normalizeOrder(input.orderBy);
    const source = sourceUnion(applications);
    const constraints = [compileWhere(input.where), tenantPredicate(scope.projectId)].filter(
      (value): value is SQL => value !== undefined,
    );
    const baseWhere = join(constraints, sql` AND `) ?? sql`TRUE`;
    const after = input.after
      ? cursorPredicate(order, decodeCursor(input.after, order), "after")
      : null;
    const before = input.before
      ? cursorPredicate(order, decodeCursor(input.before, order), "before")
      : null;
    const pageWhere = join(
      [baseWhere, after, before].filter((value): value is SQL => value !== null),
      sql` AND `,
    )!;
    const queryOrder = backward ? reverseOrder(order) : order;
    const orderSql = sql.join(
      queryOrder.map(
        (item) =>
          sql`${item.expression} ${item.direction === "asc" ? sql`ASC` : sql`DESC`} ${
            backward ? sql`NULLS FIRST` : sql`NULLS LAST`
          }`,
      ),
      sql`, `,
    );
    const [rows, countRows] = await Promise.all([
      this.rows<SourceRow>(sql`
        SELECT * FROM (${source}) source
        WHERE ${pageWhere}
        ORDER BY ${orderSql}
        LIMIT ${limit + 1}
      `),
      this.rows<{ count: string | number }>(sql`
        SELECT count(*)::bigint count FROM (${source}) source WHERE ${baseWhere}
      `),
    ]);
    const extra = rows.length > limit;
    let pageRows = rows.slice(0, limit);
    if (backward) pageRows = pageRows.reverse();
    const edges = pageRows.map((row) => ({
      cursor: encodeCursor(order, row),
      nodeId: workflowIdentity(row.source_application_id, row.workflow_uuid),
    }));
    return {
      edges,
      pageInfo: {
        hasNextPage: backward ? Boolean(input.before) : extra,
        hasPreviousPage: backward ? extra : Boolean(input.after),
        startCursor: edges[0]?.cursor ?? null,
        endCursor: edges.at(-1)?.cursor ?? null,
      },
      totalCount: Number(countRows[0]?.count ?? 0),
    };
  }

  async findByInternalId(id: string): Promise<WorkflowRun | null> {
    const identity = parseWorkflowIdentity(id);
    return this.findById(identity.applicationId, identity.workflowId);
  }

  async getByInternalIds(ids: readonly string[]): Promise<WorkflowRun[]> {
    const identities = ids.map(parseWorkflowIdentity);
    const grouped = new Map<string, string[]>();
    for (const identity of identities) {
      const values = grouped.get(identity.applicationId) ?? [];
      values.push(identity.workflowId);
      grouped.set(identity.applicationId, values);
    }
    return (
      await Promise.all(
        [...grouped].map(([applicationId, workflowIds]) =>
          this.getByIds(applicationId, workflowIds),
        ),
      )
    ).flat();
  }

  async findById(applicationId: string, workflowId: string): Promise<WorkflowRun | null> {
    return (await this.getByIds(applicationId, [workflowId]))[0] ?? null;
  }

  async getByIds(applicationId: string, ids: readonly string[]): Promise<WorkflowRun[]> {
    if (!ids.length) return [];
    const applications = await this.applications(applicationId);
    if (!applications.length) return [];
    const source = sourceUnion(applications);
    const values = [...new Set(ids)].map((id) => sql`${id}`);
    const rows = await this.rows<SourceRow>(sql`
      SELECT * FROM (${source}) source
      WHERE workflow_uuid IN (${sql.join(values, sql`, `)})
    `);
    return rows.map(mapRow);
  }

  async executorIdsForProject(applicationId: string, projectId: string): Promise<string[]> {
    const applications = await this.applications(applicationId);
    if (!applications.length) return [];
    const rows = await this.rows<{ executor_id: string }>(sql`
      SELECT DISTINCT executor_id FROM (${sourceUnion(applications)}) source
      WHERE ${tenantPredicate(projectId)!} AND executor_id IS NOT NULL
    `);
    return rows.map((row) => row.executor_id);
  }

  async hasExecutorForProject(
    applicationId: string,
    executorId: string,
    projectId: string,
  ): Promise<boolean> {
    const applications = await this.applications(applicationId);
    if (!applications.length) return false;
    const rows = await this.rows<{ found: boolean }>(sql`
      SELECT EXISTS(
        SELECT 1 FROM (${sourceUnion(applications)}) source
        WHERE executor_id=${executorId} AND ${tenantPredicate(projectId)!}
      ) found
    `);
    return Boolean(rows[0]?.found);
  }

  async isExecutorExclusiveToProject(
    applicationId: string,
    executorId: string,
    projectId: string,
  ): Promise<boolean> {
    if (!(await this.hasExecutorForProject(applicationId, executorId, projectId))) return false;
    const applications = await this.applications(applicationId);
    const rows = await this.rows<{ found: boolean }>(sql`
      SELECT EXISTS(
        SELECT 1 FROM (${sourceUnion(applications)}) source
        WHERE executor_id=${executorId}
          AND (${tenantPredicate(projectId)!}) IS NOT TRUE
      ) found
    `);
    return !rows[0]?.found;
  }

  private async applications(applicationId?: string): Promise<SourceApplication[]> {
    return this.connection
      .select({
        id: application.id,
        name: application.name,
        systemSchema: application.systemSchema,
      })
      .from(application)
      .where(applicationId ? eq(application.id, applicationId) : undefined)
      .orderBy(application.id);
  }

  private async rows<T>(query: SQL): Promise<T[]> {
    return (await this.connection.execute(query)).rows as unknown as T[];
  }
}

function sourceUnion(applications: readonly SourceApplication[]): SQL {
  return sql.join(
    applications.map((source) => {
      const table = qualifiedTable(source.systemSchema, "workflow_status");
      return sql`
        SELECT
          ${source.id}::text source_application_id,
          workflow_uuid,
          CASE WHEN jsonb_typeof(attributes->'zaytraOperation')='string'
            THEN split_part(attributes->>'zaytraOperation','.',1) END service,
          CASE WHEN jsonb_typeof(attributes->'zaytraProjectId')='string'
            AND attributes->>'zaytraProjectId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
            AND (NOT attributes ? 'zaytraOrganizationId'
              OR (jsonb_typeof(attributes->'zaytraOrganizationId')='string'
                AND attributes->>'zaytraOrganizationId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'))
            AND (NOT attributes ? 'zaytraSubject'
              OR (jsonb_typeof(attributes->'zaytraSubject')='string'
                AND btrim(attributes->>'zaytraSubject')<>''))
            AND (NOT attributes ? 'zaytraOperation'
              OR (jsonb_typeof(attributes->'zaytraOperation')='string'
                AND btrim(attributes->>'zaytraOperation')<>''
                AND strpos(attributes->>'zaytraOperation','.')>0))
            THEN attributes->>'zaytraProjectId' END project_id,
          status,name,class_name,queue_name,executor_id,created_at,updated_at,
          application_version,recovery_attempts,forked_from,parent_workflow_id,
          completed_at,coalesce(attributes,'{}'::jsonb) attributes
        FROM ${table}
        WHERE application_name=${source.name}
      `;
    }),
    sql` UNION ALL `,
  );
}

function tenantPredicate(projectId: string | undefined): SQL | undefined {
  if (!projectId) return undefined;
  return sql`
    jsonb_typeof(attributes->'zaytraProjectId')='string'
    AND attributes->>'zaytraProjectId'=${projectId}
    AND attributes->>'zaytraProjectId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND (
      NOT attributes ? 'zaytraOrganizationId'
      OR (jsonb_typeof(attributes->'zaytraOrganizationId')='string'
        AND attributes->>'zaytraOrganizationId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'))
    AND (
      NOT attributes ? 'zaytraSubject'
      OR (jsonb_typeof(attributes->'zaytraSubject')='string'
        AND btrim(attributes->>'zaytraSubject')<>''))
    AND (
      NOT attributes ? 'zaytraOperation'
      OR (jsonb_typeof(attributes->'zaytraOperation')='string'
        AND btrim(attributes->>'zaytraOperation')<>''
        AND strpos(attributes->>'zaytraOperation','.')>0))
  `;
}

const columns: Record<string, { expression: SQL; type: "string" | "int" | "date" }> = {
  workflowId: { expression: sql`workflow_uuid`, type: "string" },
  service: { expression: sql`service`, type: "string" },
  workflowName: { expression: sql`name`, type: "string" },
  workflowClassName: { expression: sql`class_name`, type: "string" },
  applicationVersion: { expression: sql`application_version`, type: "string" },
  queueName: { expression: sql`queue_name`, type: "string" },
  executorId: { expression: sql`executor_id`, type: "string" },
  parentWorkflowId: { expression: sql`parent_workflow_id`, type: "string" },
  forkedFromWorkflowId: { expression: sql`forked_from`, type: "string" },
  status: { expression: sql`status`, type: "string" },
  recoveryAttempts: { expression: sql`coalesce(recovery_attempts,0)`, type: "int" },
  createdAt: { expression: sql`created_at`, type: "date" },
  sourceUpdatedAt: { expression: sql`updated_at`, type: "date" },
  completedAt: { expression: sql`completed_at`, type: "date" },
};

function compileWhere(where: DbosWorkflowWhereInput | null | undefined): SQL | undefined {
  if (!where) return undefined;
  const record = where as Record<string, unknown>;
  const parts: SQL[] = [];
  if (Array.isArray(record._and)) {
    const values = record._and.map((value) => compileWhere(value as DbosWorkflowWhereInput));
    const combined = join(
      values.filter((value): value is SQL => value !== undefined),
      sql` AND `,
    );
    if (combined) parts.push(sql`(${combined})`);
  }
  if (Array.isArray(record._or)) {
    const values = record._or.map((value) => compileWhere(value as DbosWorkflowWhereInput));
    const combined = join(
      values.filter((value): value is SQL => value !== undefined),
      sql` OR `,
    );
    parts.push(combined ? sql`(${combined})` : sql`FALSE`);
  }
  if (record._not) {
    const value = compileWhere(record._not as DbosWorkflowWhereInput);
    if (value) parts.push(sql`NOT (${value})`);
  }
  for (const [field, definition] of Object.entries(columns)) {
    const filter = record[field];
    if (filter && typeof filter === "object")
      parts.push(
        compileFilter(definition.expression, definition.type, filter as Record<string, unknown>),
      );
  }
  return join(parts, sql` AND `);
}

function compileFilter(
  expression: SQL,
  type: "string" | "int" | "date",
  filter: Record<string, unknown>,
): SQL {
  const parts: SQL[] = [];
  const convert = (value: unknown) => (type === "date" ? dateValue(value) : value);
  for (const [operator, raw] of Object.entries(filter)) {
    if (raw === undefined || raw === null) continue;
    if (operator === "_is") {
      parts.push(raw ? sql`${expression} IS NULL` : sql`${expression} IS NOT NULL`);
      continue;
    }
    if (operator === "_isNot") {
      parts.push(raw ? sql`${expression} IS NOT NULL` : sql`${expression} IS NULL`);
      continue;
    }
    const value =
      operator === "_in" || operator === "_notIn" || operator === "_between" ? raw : convert(raw);
    if (operator === "_eq") parts.push(sql`${expression}=${value}`);
    else if (operator === "_neq") parts.push(sql`${expression}<>${value}`);
    else if (operator === "_gt") parts.push(sql`${expression}>${value}`);
    else if (operator === "_gte") parts.push(sql`${expression}>=${value}`);
    else if (operator === "_lt") parts.push(sql`${expression}<${value}`);
    else if (operator === "_lte") parts.push(sql`${expression}<=${value}`);
    else if (operator === "_in" || operator === "_notIn") {
      const values = (raw as unknown[]).map(convert).map((item) => sql`${item}`);
      if (!values.length) parts.push(operator === "_in" ? sql`FALSE` : sql`TRUE`);
      else
        parts.push(
          operator === "_in"
            ? sql`${expression} IN (${sql.join(values, sql`, `)})`
            : sql`${expression} NOT IN (${sql.join(values, sql`, `)})`,
        );
    } else if (operator === "_between") {
      const values = (raw as unknown[]).map(convert);
      if (values.length !== 2) throw new Error("Between filter requires exactly two values");
      parts.push(sql`${expression} BETWEEN ${values[0]} AND ${values[1]}`);
    } else if (type === "string") {
      const pattern = escapeLike(String(raw));
      if (operator === "_contains")
        parts.push(sql`${expression} LIKE ${`%${pattern}%`} ESCAPE '\\'`);
      else if (operator === "_containsi")
        parts.push(sql`${expression} ILIKE ${`%${pattern}%`} ESCAPE '\\'`);
      else if (operator === "_notContains")
        parts.push(sql`${expression} NOT LIKE ${`%${pattern}%`} ESCAPE '\\'`);
      else if (operator === "_notContainsi")
        parts.push(sql`${expression} NOT ILIKE ${`%${pattern}%`} ESCAPE '\\'`);
      else if (operator === "_startsWith")
        parts.push(sql`${expression} LIKE ${`${pattern}%`} ESCAPE '\\'`);
      else if (operator === "_startsWithi")
        parts.push(sql`${expression} ILIKE ${`${pattern}%`} ESCAPE '\\'`);
      else if (operator === "_endsWith")
        parts.push(sql`${expression} LIKE ${`%${pattern}`} ESCAPE '\\'`);
      else if (operator === "_endsWithi")
        parts.push(sql`${expression} ILIKE ${`%${pattern}`} ESCAPE '\\'`);
    }
  }
  return join(parts, sql` AND `) ?? sql`TRUE`;
}

function normalizeOrder(
  input: readonly DbosWorkflowOrderByInput[] | null | undefined,
): OrderField[] {
  const requested = input?.length
    ? input
    : ([{ field: "createdAt", direction: "desc" }] as DbosWorkflowOrderByInput[]);
  const result: OrderField[] = [];
  for (const item of requested) {
    const field = String(item.field);
    const definition = columns[field];
    if (!definition) throw new Error(`Unsupported workflow order field: ${field}`);
    const direction = String(item.direction) === "asc" ? "asc" : "desc";
    result.push({
      field,
      direction,
      expression: definition.expression,
      value: (row) => rowValue(row, field),
    });
  }
  const direction = result[0]!.direction;
  result.push({
    field: "applicationId",
    direction,
    expression: sql`source_application_id`,
    value: (row) => row.source_application_id,
  });
  if (!result.some((item) => item.field === "workflowId"))
    result.push({
      field: "workflowId",
      direction,
      expression: sql`workflow_uuid`,
      value: (row) => row.workflow_uuid,
    });
  return result;
}

function cursorPredicate(
  order: readonly OrderField[],
  cursor: CursorValue,
  relation: "after" | "before",
): SQL {
  const branches: SQL[] = [];
  const equals: SQL[] = [];
  for (let index = 0; index < order.length; index++) {
    const field = order[index]!;
    const value = cursor.values[index];
    const greater = relation === "after";
    const ascending = field.direction === "asc";
    let comparison: SQL;
    if (value == null) comparison = greater ? sql`FALSE` : sql`${field.expression} IS NOT NULL`;
    else {
      const useGreater = greater === ascending;
      const scalar = useGreater
        ? sql`${field.expression}>${value}`
        : sql`${field.expression}<${value}`;
      comparison = greater ? sql`(${scalar} OR ${field.expression} IS NULL)` : scalar;
    }
    branches.push(sql`(${join(equals, sql` AND `) ?? sql`TRUE`} AND ${comparison})`);
    equals.push(sql`${field.expression} IS NOT DISTINCT FROM ${value}`);
  }
  return sql`(${sql.join(branches, sql` OR `)})`;
}

function encodeCursor(order: readonly OrderField[], row: SourceRow): string {
  const cursor: CursorValue = {
    v: 1,
    order: order.map(({ field, direction }) => ({ field, direction })),
    values: order.map((field) => field.value(row)),
  };
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(cursor: string, order: readonly OrderField[]): CursorValue {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as CursorValue;
    const expected = order.map(({ field, direction }) => ({ field, direction }));
    if (
      parsed.v !== 1 ||
      JSON.stringify(parsed.order) !== JSON.stringify(expected) ||
      !Array.isArray(parsed.values) ||
      parsed.values.length !== order.length
    )
      throw new Error();
    return parsed;
  } catch {
    throw new Error("Workflow cursor does not match this connection");
  }
}

function reverseOrder(order: readonly OrderField[]): OrderField[] {
  return order.map((item) => ({
    ...item,
    direction: item.direction === "asc" ? "desc" : "asc",
  }));
}

function connectionLimit(input: WorkflowRunConnectionInput): {
  limit: number;
  backward: boolean;
} {
  if (input.first != null && input.last != null) throw new Error("Use either first or last");
  const backward = input.last != null;
  const limit = input.first ?? input.last ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
    throw new Error(`Workflow page size must be between 1 and ${MAX_LIMIT}`);
  return { limit, backward };
}

function mapRow(row: SourceRow): WorkflowRun {
  return {
    id: workflowIdentity(row.source_application_id, row.workflow_uuid),
    applicationId: row.source_application_id,
    workflowId: row.workflow_uuid,
    service: row.service,
    projectId: row.project_id,
    workflowName: row.name,
    workflowClassName: row.class_name ?? "",
    applicationVersion: row.application_version,
    queueName: row.queue_name,
    executorId: row.executor_id,
    parentWorkflowId: row.parent_workflow_id,
    forkedFromWorkflowId: row.forked_from,
    status: row.status,
    recoveryAttempts: Number(row.recovery_attempts ?? 0),
    createdAt: epoch(row.created_at)!,
    sourceUpdatedAt: epoch(row.updated_at),
    completedAt: epoch(row.completed_at),
    attributes: row.attributes ?? {},
  };
}

function rowValue(row: SourceRow, field: string): unknown {
  const values: Record<string, unknown> = {
    workflowId: row.workflow_uuid,
    service: row.service,
    workflowName: row.name,
    workflowClassName: row.class_name,
    applicationVersion: row.application_version,
    queueName: row.queue_name,
    executorId: row.executor_id,
    parentWorkflowId: row.parent_workflow_id,
    forkedFromWorkflowId: row.forked_from,
    status: row.status,
    recoveryAttempts: Number(row.recovery_attempts ?? 0),
    createdAt: Number(row.created_at),
    sourceUpdatedAt: row.updated_at == null ? null : Number(row.updated_at),
    completedAt: row.completed_at == null ? null : Number(row.completed_at),
  };
  return values[field];
}

function dateValue(value: unknown): number {
  const result = Date.parse(String(value));
  if (!Number.isFinite(result)) throw new Error("Invalid workflow date filter");
  return result;
}

function epoch(value: string | number | null): string | null {
  if (value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error("Invalid DBOS workflow timestamp");
  return new Date(number).toISOString();
}

function escapeLike(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function qualifiedTable(schema: string, table: string): SQL {
  return sql`${sql.identifier(schema)}.${sql.identifier(table)}`;
}

function join(values: readonly SQL[], separator: SQL): SQL | undefined {
  return values.length ? sql.join([...values], separator) : undefined;
}

function emptyConnection(): WorkflowRunConnectionResult {
  return {
    edges: [],
    pageInfo: {
      hasNextPage: false,
      hasPreviousPage: false,
      startCursor: null,
      endCursor: null,
    },
    totalCount: 0,
  };
}
