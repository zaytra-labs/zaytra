import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { expect } from "./api.js";
import { brokerClient, holdLock, resolveAdminScope, type WorkflowStart } from "./broker.js";
import { connectDatabase, query, workflowHistory } from "./database.js";
import { session } from "./session.js";
import { recordWorkflowExecution } from "./testing.js";

interface Endpoints {
  gateway: string;
  iam: string;
  resolverToken: string;
  proxy: string;
  databases: { business: string; zaytra_dbos: string };
  brokers: { runtime: string; url: string; token: string }[];
}

/** IAM handles this type with a single action and ten attempts. */
export const HANDLED = "fileHardDeleted";
export const HANDLER = `iam.${HANDLED}`;
/** No service of the stand declares a handler for this type. */
export const UNHANDLED = "e2eProbeRecorded";

export interface Receipt {
  eventId: string;
  eventType: string;
  eventSequence: number;
  publishedAt: string;
  status: string;
}

export interface Publication {
  eventType?: string;
  /** Workflow that publishes. The publication is its child call. */
  parent?: string;
  emitKey?: string;
  source?: string;
  payload?: Record<string, unknown>;
  context?: Record<string, unknown>;
  subject?: { type: string; id: string };
  actor?: { type: "user" | "service" | "system"; id?: string };
  audit?: Record<string, unknown>;
}

interface Fault {
  mode: "PASS" | "RETRYABLE_THROW" | "RETURN";
  result?: unknown;
  times?: number;
  action?: string;
}

/**
 * Wait for the effect of an event. It is shorter than the 30 seconds between two passes of the
 * scheduler, because dispatch must not depend on them.
 */
export const DELIVERY = { timeout: 20_000 };

/** Workflows of these operations that wait or run for an organization. */
const unfinishedDispatch = (
  databases: Endpoints["databases"],
  organizationId: string,
  operations = ["events.dispatch", "events.dispatchFollowUp"],
) =>
  query(
    databases.zaytra_dbos,
    `SELECT workflow_uuid FROM dbos.workflow_status
     WHERE starts_with(workflow_uuid, $1) AND attributes->>'zaytraOperation'=ANY($2)
       AND status IN ('PENDING','ENQUEUED','DELAYED')`,
    [`events:dispatch:organization:${organizationId}`, operations],
  );

/**
 * Operations reports the limits of a new organization later than the other services. Waits until
 * that event and all others are delivered and neither a coordinator nor its follow-up runs.
 */
export const setupDelivered = (databases: Endpoints["databases"], organizationId: string) =>
  expect
    .poll(
      async () => {
        const [row] = await query(
          databases.business,
          `SELECT coalesce(bool_or(event_type='operations.entitlementsApplied'), false)
                  AND NOT bool_or(status IN ('pending','claimed','dispatching')) AS done
           FROM public.domain_events WHERE scope_id=$1`,
          [organizationId],
        );
        return row.done && !(await unfinishedDispatch(databases, organizationId)).length;
      },
      { timeout: 30_000, message: "the events of the new organization must be delivered" },
    )
    .toBe(true);

/** Value of a DBOS column. The runtime stores superjson. */
const stored = (value: string) => JSON.parse(value).json;

/** Events of one organization: publications of its services and what happens to them. */
export async function eventStream(request: APIRequestContext, endpoints: Endpoints) {
  const owner = await session(request, endpoints);
  const admin = await resolveAdminScope(request, endpoints, owner);
  const broker = brokerClient(request, endpoints);
  const { organizationId } = admin;
  const scope = { scopeType: "organization", scopeId: organizationId };
  const db = (sql: string, params: unknown[] = []) =>
    query(endpoints.databases.business, sql, params);
  const dbos = (sql: string, params: unknown[] = []) =>
    query(endpoints.databases.zaytra_dbos, sql, params);

  const publication = ({
    eventType = HANDLED,
    parent = randomUUID(),
    emitKey = randomUUID(),
    source = "media",
    payload = { fileId: randomUUID() },
    context,
    subject = { type: "File", id: randomUUID() },
    ...rest
  }: Publication = {}): WorkflowStart => ({
    operation: "events.emit",
    sourceService: source,
    organizationId,
    params: {
      eventType,
      emitKey,
      payload,
      context: { organizationId, ...context },
      subject,
      ...rest,
    },
    idempotency: {
      source: "workflow",
      workflowId: parent,
      stepId: `emit:${eventType}`,
      callId: emitKey,
      organizationId,
    },
  });
  const publish = async (command: WorkflowStart) => {
    const receipt = await broker.run<Receipt>(command);
    recordWorkflowExecution({ workflow: command.operation, ok: true });
    return receipt;
  };
  const emit = async (input?: Publication) => (await publish(publication(input))).result;

  /** Media publishes this type with a private audit fact. IAM handles it with another action. */
  const fileDeletion = (id: string, operations: object[] = []): Publication => {
    const file = { type: GlobalIdEntity.File, id };
    const projectId = admin.project.id;
    const application = {
      groupId: "aggregate",
      positions: operations.map((_, position) => position),
      subject: file,
      appliedAt: "2026-01-01T00:00:00.000Z",
      applicationSequence: "1",
    };
    return {
      eventType: "fileDeleted",
      subject: file,
      payload: { fileId: id, projectId },
      audit: {
        kind: "aggregate-mutation",
        schemaVersion: 1,
        scope: "PROJECT",
        projectId,
        action: "DELETE",
        command: "fileDelete",
        aggregate: file,
        operations,
        ...(operations.length ? { applications: [application] } : {}),
      },
    };
  };

  const events = (eventIds: string[]) =>
    db("SELECT * FROM public.domain_events WHERE event_id=ANY($1) ORDER BY dispatch_position", [
      eventIds,
    ]);
  const statuses = async (eventIds: string[]) => {
    const rows = await events(eventIds);
    return eventIds.map((id) => rows.find((row) => row.event_id === id)?.status);
  };
  const untilStatuses = (eventIds: string[], expected: string[], timeout = DELIVERY.timeout) =>
    expect
      .poll(() => statuses(eventIds), { timeout, message: "events must reach their statuses" })
      .toEqual(expected);
  const deadLetters = (eventId: string) =>
    db("SELECT * FROM public.dead_letter_queue WHERE event_id=$1", [eventId]);

  const activeCoordinators = () =>
    unfinishedDispatch(endpoints.databases, organizationId, ["events.dispatch"]);
  /** Waits until everything already published is delivered and no coordinator or follow-up runs. */
  const quiet = (timeout = DELIVERY.timeout) =>
    expect
      .poll(
        async () => {
          const unfinished = await db(
            `SELECT event_id FROM public.domain_events
             WHERE scope_id=$1 AND status IN ('pending','claimed','dispatching')`,
            [organizationId],
          );
          const running = await unfinishedDispatch(endpoints.databases, organizationId);
          return unfinished.length + running.length;
        },
        { timeout, message: "the organization must have no unfinished events" },
      )
      .toBe(0);
  /** Starts the coordinator of the organization, or joins the one that is waiting or running. */
  const dispatch = async () => {
    const { result, error } = await broker.call<{ workflowId: string }>(
      "events.dispatch",
      { scope },
      "events",
    );
    expect(result, JSON.stringify(error)).toBeDefined();
    return result!.workflowId;
  };
  /** Final status with the decoded output or the stored error of a workflow. */
  const outcome = async (workflowId: string, timeout = 20_000) => {
    let row: Record<string, string> | undefined;
    await expect
      .poll(
        async () => {
          [row] = await dbos(
            `SELECT status, output, error FROM ${workflowHistory} w WHERE workflow_uuid=$1`,
            [workflowId],
          );
          return row?.status;
        },
        { timeout, message: `${workflowId} must finish` },
      )
      .toMatch(/^(SUCCESS|ERROR|CANCELLED)$/);
    return {
      status: row!.status,
      output: row!.output ? stored(row!.output) : undefined,
      error: row!.error,
    };
  };
  /** The deliveries of an event with the arguments that Events fixed before the first attempt. */
  const deliveries = async (eventId: string) =>
    (
      await dbos(
        `SELECT workflow_uuid, inputs FROM ${workflowHistory} w
         WHERE attributes->>'zaytraOperation'='events.deliver' AND position($1 in inputs) > 0`,
        [eventId],
      )
    ).map((row) => ({ workflowId: row.workflow_uuid as string, params: stored(row.inputs)[0] }));
  /** Removes the history of a finished workflow with its payload, as the retention of DBOS does. */
  /** Deletes a finished run as the retention does: its history and the results of its steps. */
  const forget = async (workflowId: string) => {
    await db("DELETE FROM dbos.transaction_completion WHERE workflow_id=$1", [workflowId]);
    await dbos(
      `WITH input AS (DELETE FROM dbos.workflow_input WHERE workflow_uuid=$1),
         outcome AS (DELETE FROM dbos.workflow_output WHERE workflow_uuid=$1),
         steps AS (DELETE FROM dbos.operation_outputs WHERE workflow_uuid=$1)
       DELETE FROM dbos.workflow_status WHERE workflow_uuid=$1`,
      [workflowId],
    );
  };

  /** Runs the body while no event of the organization can be claimed. */
  async function whilePending<T>(body: () => Promise<T>) {
    const gate = await connectDatabase(endpoints.databases.business);
    try {
      await holdLock(gate, `domain_events_dispatch:v1:organization:${organizationId}`);
      return await body();
    } finally {
      await gate.end();
    }
  }

  async function proxy(path: string, data: Record<string, unknown>) {
    const response = await request.post(`${endpoints.proxy}/__test/actions/${path}`, { data });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  }
  /** Counts the calls of the handler whose input has the value at the path, and may replace them. */
  async function intercept<T>(
    path: string,
    value: string,
    { action = HANDLER, ...fault }: Fault,
    body: (calls: () => Promise<number>) => Promise<T>,
  ) {
    const identity = { action, projectId: randomUUID() };
    await proxy("fault", { ...identity, ...fault, match: { path, includes: value } });
    try {
      return await body(async () => (await proxy("stats", identity)).calls);
    } finally {
      await proxy("restore", identity);
    }
  }

  /** Runs the body while the IAM handler of this file cannot finish: it waits for a locked row. */
  async function whileHandlerHangs<T>(
    fileId: string,
    body: (release: () => Promise<void>) => Promise<T>,
  ) {
    await db(
      "UPDATE iam.platform_user SET avatar_file_id=$2, avatar_attachment_id=$3 WHERE id=$1",
      [admin.user.id, fileId, randomUUID()],
    );
    const gate = await connectDatabase(endpoints.databases.business);
    try {
      await gate.query("BEGIN");
      await gate.query("SELECT 1 FROM iam.platform_user WHERE id=$1 FOR UPDATE", [admin.user.id]);
      return await body(async () => {
        await gate.query("ROLLBACK");
      });
    } finally {
      await gate.end();
    }
  }

  return {
    owner,
    admin,
    broker,
    organizationId,
    scope,
    db,
    dbos,
    publication,
    publish,
    emit,
    fileDeletion,
    events,
    statuses,
    untilStatuses,
    deadLetters,
    activeCoordinators,
    quiet,
    dispatch,
    outcome,
    deliveries,
    forget,
    whilePending,
    intercept,
    whileHandlerHangs,
  };
}
