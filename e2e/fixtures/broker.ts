import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import type pg from "pg";
import { expect } from "./api.js";
import { query } from "./database.js";

const INSTANCE = "e2e";

interface BrokerEndpoints {
  brokers: { runtime: string; url: string; token: string }[];
}

interface Selection {
  token: string;
  organizationId: string;
  project: { name: string };
}

/** The verified identity, session evidence and permissions that IAM returns for a selection. */
export interface AdminScope {
  user: { id: string };
  sessionId: string;
  organizationId: string;
  project: { id: string; organizationId: string; name: string };
  permissions: unknown;
}

export async function resolveAdminScope(
  request: APIRequestContext,
  { iam, resolverToken }: { iam: string; resolverToken: string },
  { token, organizationId, project }: Selection,
): Promise<AdminScope> {
  const response = await request.post(`${iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${resolverToken}` },
    data: {
      accessToken: token,
      organizationId,
      projectName: project.name,
      requestId: randomUUID(),
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).result;
}

interface WireError {
  category: string;
  code: string;
  message: string;
  errors?: { message: string; field: string[] | null; code: string | null }[];
}

interface WireResponse<T> {
  status: number;
  data?: T;
  error?: WireError;
}

export interface WorkflowStart {
  operation: string;
  sourceService: string;
  params: unknown;
  idempotency: Record<string, unknown>;
  options?: Record<string, unknown>;
  /** The caller is a person of the selected tenant. */
  admin?: AdminScope;
  /** The caller is a service that acts for an organization. */
  organizationId?: string;
}

/** Identity under which a result may be read. It must equal the identity of the start. */
export type WorkflowReader = Pick<
  WorkflowStart,
  "operation" | "sourceService" | "admin" | "organizationId"
>;

/** Calls actions and workflows as another runtime does: over the authenticated broker transport. */
export function brokerClient(request: APIRequestContext, { brokers }: BrokerEndpoints) {
  const { runtime, url, token } = brokers[0]!;

  async function send<T>(
    path: string,
    payload?: Record<string, unknown>,
    extra: Record<string, string> = {},
  ): Promise<WireResponse<T>> {
    const requestId = randomUUID();
    const deadline = Date.now() + 30_000;
    const response = await request.fetch(`${url}/internal/broker/v1/${path}`, {
      method: payload ? "POST" : "GET",
      failOnStatusCode: false,
      headers: {
        authorization: `Bearer ${token}`,
        "x-zaytra-runtime": runtime,
        "x-zaytra-request-id": requestId,
        "x-zaytra-deadline": String(deadline),
        ...extra,
      },
      ...(payload
        ? {
            data: {
              version: 1,
              requestId,
              deadline,
              payload: { ...payload, requestId, deadline },
            },
          }
        : {}),
    });
    const body = await response.json();
    return { status: response.status(), data: body.data, error: body.error };
  }

  async function call<T>(
    operation: string,
    params: unknown,
    sourceService: string,
    caller: { kind: "action" | "event"; service: string } = {
      kind: "action",
      service: sourceService,
    },
  ) {
    const { status, data, error } = await send<{ result: T }>("actions/call", {
      operation,
      params,
      sourceService,
      context: { caller },
    });
    return { status, result: data?.result, error };
  }

  const start = ({ admin, organizationId, ...workflow }: WorkflowStart) =>
    send<{ workflowId: string; status: string }>("workflows/start", {
      instanceId: INSTANCE,
      ...workflow,
      ...(admin ? { adminContext: admin } : {}),
      ...(organizationId
        ? { workflowContext: { scope: { kind: "organization", organizationId } } }
        : {}),
    });

  /** Reads a result once. A workflow that is still running answers with `pending: true`. */
  function read<T>(
    workflowId: string,
    { operation, sourceService, admin, organizationId }: WorkflowReader,
  ) {
    const scope = {
      operation,
      sourceService,
      scope: {
        kind: "organization",
        instanceId: INSTANCE,
        organizationId: admin?.organizationId ?? organizationId,
        ...(admin ? { projectId: admin.project.id } : {}),
      },
      ...(admin ? { authorization: { kind: "tenant", subject: admin.user.id } } : {}),
    };
    return send<{ pending: boolean; result?: T }>(
      `workflows/${encodeURIComponent(workflowId)}/result`,
      undefined,
      { "x-zaytra-workflow-scope": Buffer.from(JSON.stringify(scope)).toString("base64url") },
    );
  }

  /** Waits until the workflow has finished and returns its result or its error. */
  async function finish<T>(workflowId: string, reader: WorkflowReader, timeout = 30_000) {
    let response: Awaited<ReturnType<typeof read<T>>> | undefined;
    await expect
      .poll(
        async () => {
          response = await read<T>(workflowId, reader);
          return response.data?.pending ?? false;
        },
        { timeout, intervals: [50, 100, 250], message: `${reader.operation} must finish` },
      )
      .toBe(false);
    return { status: response!.status, result: response!.data?.result, error: response!.error };
  }

  /** Starts a workflow, which must be accepted, and waits for its result. */
  async function run<T>(workflow: WorkflowStart) {
    const accepted = await start(workflow);
    expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
    const { workflowId } = accepted.data!;
    const { status, result, error } = await finish<T>(workflowId, workflow);
    expect(status, JSON.stringify(error)).toBe(200);
    return { workflowId, result: result! };
  }

  return { call, start, read, finish, run };
}

/** Takes the transaction lock that serializes writers of the key, until the transaction ends. */
export async function holdLock(client: pg.Client, key: string) {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
}

/** Waits until another session is blocked by the transaction of the client. Returns its process. */
export async function blockedBy(database: string, client: pg.Client): Promise<number> {
  const { rows } = await client.query("SELECT pg_backend_pid() AS pid");
  let blocked: { pid: number }[] = [];
  await expect
    .poll(
      async () => {
        blocked = await query(
          database,
          "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
          [rows[0].pid],
        );
        return blocked.length;
      },
      { timeout: 15_000, intervals: [50, 100], message: "the command must reach the held lock" },
    )
    .toBeGreaterThan(0);
  return blocked[0]!.pid;
}
