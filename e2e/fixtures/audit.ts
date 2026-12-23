import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import {
  HistoryDocument,
  ProjectCreateDocument,
  type HistoryQueryVariables,
} from "../codegen/graphql.js";
import { expect } from "./api.js";
import { connectDatabase, query } from "./database.js";
import { graphql } from "./graphql.js";

interface Tenant {
  organizationId: string;
  project: { id: string };
}

interface Identity {
  type: string;
  id: string;
}

interface AuditValue {
  state: "VISIBLE" | "MASKED" | "OMITTED";
  value?: unknown;
}

export interface FactOperation {
  position: number;
  type: string;
  action: string;
  target?: Identity;
  changes: { path: string; kind: string; before?: AuditValue; after?: AuditValue }[];
}

export interface FactOptions {
  eventId?: string;
  eventType?: string;
  command?: string;
  commandId?: string;
  groupId?: string;
  action?: "CREATE" | "UPDATE" | "DELETE";
  aggregate?: Identity;
  operations?: FactOperation[];
  actor?: { type: "user" | "service" | "system"; id?: string };
  sequence?: number;
  occurredAt?: string;
  appliedAt?: string;
  applicationSequence?: string;
  parentWorkflowId?: string;
  correlationId?: string;
}

/** Raw identities of the tenant that the verified Admin context of the session selects. */
export function auditScope(owner: Tenant) {
  return {
    organizationId: decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization),
    projectId: decodeGlobalIdByType(owner.project.id, GlobalIdEntity.Project),
  };
}

/** A private fact of Media in the form in which Events delivers it to Audit. */
export function mediaFact(owner: Tenant, options: FactOptions = {}) {
  const { organizationId, projectId } = auditScope(owner);
  const aggregate = options.aggregate ?? {
    type: GlobalIdEntity.CdnConfiguration,
    id: randomUUID(),
  };
  const operations = options.operations ?? [];
  const occurredAt = options.occurredAt ?? new Date().toISOString();
  const groupId = options.groupId ?? (operations.length ? randomUUID() : "aggregate");
  const eventId = options.eventId ?? randomUUID();
  return {
    eventId,
    eventType: "auditFactRecorded",
    emitKey: `e2e:${eventId}`,
    eventSequence: options.sequence ?? 1,
    timestamp: occurredAt,
    source: "media",
    payload: {
      eventType: options.eventType ?? "cdnConfigurationUpdated",
      commandId: options.commandId ?? randomUUID(),
      groupId,
      audit: {
        kind: "aggregate-mutation",
        schemaVersion: 1,
        scope: "PROJECT",
        projectId,
        action: options.action ?? "UPDATE",
        command: options.command ?? "cdnConfigurationUpdate",
        aggregate,
        operations,
        ...(operations.length
          ? {
              applications: [
                {
                  groupId,
                  positions: operations.map(({ position }) => position),
                  subject: aggregate,
                  appliedAt: options.appliedAt ?? occurredAt,
                  applicationSequence: options.applicationSequence ?? "1",
                },
              ],
            }
          : {}),
      },
    },
    ...(options.parentWorkflowId ? { parentWorkflowId: options.parentWorkflowId } : {}),
    context: { organizationId, correlationId: options.correlationId ?? randomUUID() },
    subject: aggregate,
    ...(options.actor ? { actor: options.actor } : {}),
  };
}

export type Fact = ReturnType<typeof mediaFact>;

/** An operation without changes on one target. */
export function targetOperation(position: number, target: Identity): FactOperation {
  return { position, type: "ruleUpdate", action: "UPDATE", target, changes: [] };
}

interface BrokerEndpoints {
  brokers: { runtime: string; url: string; token: string }[];
}

interface IngestionResult {
  success: boolean;
  outcomes?: { eventId: string; success: boolean; code?: string; retryable?: boolean }[];
  error?: { code: string; retryable: boolean };
}

/** Delivers private facts of one producer through the broker protocol, as Events does. */
export async function deliver(
  request: APIRequestContext,
  { brokers }: BrokerEndpoints,
  events: { source: string }[],
  idempotencyKey: string = randomUUID(),
): Promise<IngestionResult> {
  const { runtime, url, token } = brokers[0]!;
  const requestId = randomUUID();
  const deadline = Date.now() + 20_000;
  const response = await request.post(`${url}/internal/broker/v1/actions/call`, {
    headers: {
      authorization: `Bearer ${token}`,
      "x-zaytra-runtime": runtime,
      "x-zaytra-request-id": requestId,
      "x-zaytra-deadline": String(deadline),
    },
    data: {
      version: 1,
      requestId,
      deadline,
      payload: {
        requestId,
        deadline,
        sourceService: "events",
        operation: "audit.auditFactRecorded:batch",
        params: {
          events,
          deliveries: events.map((_, index) => ({
            jobId: randomUUID(),
            attempt: 1,
            maxAttempts: 10,
            idempotencyKey: idempotencyKey && `${idempotencyKey}:${index}`,
          })),
        },
        context: { caller: { kind: "event", service: events[0]!.source } },
      },
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).data.result;
}

/** Stores the facts and fails the test when Audit does not acknowledge every one of them. */
export async function record(
  request: APIRequestContext,
  endpoints: BrokerEndpoints,
  ...facts: Fact[]
) {
  expect(await deliver(request, endpoints, facts)).toEqual({ success: true });
  return facts;
}

export const cdnRule = (id: string = randomUUID()): Identity => ({
  type: GlobalIdEntity.CdnRoutingRule,
  id,
});

export const globalId = ({ type, id }: Identity) =>
  encodeGlobalIdByType(id, type as GlobalIdEntity);

/** Reads the project history through the gateway with the given headers. */
export function historyReader(
  request: APIRequestContext,
  gateway: string,
  headers: Record<string, string>,
) {
  return async (variables: HistoryQueryVariables) =>
    (await graphql(request, gateway, HistoryDocument, variables, headers)).auditEntries;
}

/**
 * Runs the request while no other session can read the table. A request that reads it cannot
 * finish, so an answer proves that the server did not touch the table.
 */
export async function withoutReading<T>(
  database: string,
  tables: readonly string[],
  run: () => Promise<T>,
): Promise<T> {
  const blocker = await connectDatabase(database);
  try {
    await blocker.query("BEGIN");
    await blocker.query(`LOCK TABLE ${tables.join(", ")} IN ACCESS EXCLUSIVE MODE`);
    return await run();
  } finally {
    await blocker.end();
  }
}

/** Everything that Audit keeps for the event, including its operations and history targets. */
export async function storedFact(database: string, eventId: string) {
  const [entries, operations, targets] = await Promise.all([
    query(database, "SELECT * FROM audit.audit_entries WHERE event_id=$1", [eventId]),
    query(database, "SELECT * FROM audit.audit_operations WHERE event_id=$1 ORDER BY position", [
      eventId,
    ]),
    query(
      database,
      "SELECT * FROM audit.audit_targets WHERE event_id=$1 ORDER BY target_type, target_id",
      [eventId],
    ),
  ]);
  return { entries, operations, targets };
}

/** Another project of the same organization, selected with the same session. */
export async function siblingProject<Owner extends Tenant & { headers: Record<string, string> }>(
  request: APIRequestContext,
  gateway: string,
  owner: Owner,
) {
  const { projectCreate } = await graphql(
    request,
    gateway,
    ProjectCreateDocument,
    {
      input: {
        organizationId: owner.organizationId,
        name: `sibling-${randomUUID()}`,
        displayName: "Sibling",
      },
    },
    owner.headers,
  );
  expect(projectCreate.userErrors).toEqual([]);
  const project = projectCreate.project!;
  return { ...owner, project, headers: { ...owner.headers, "x-project-name": project.name } };
}
