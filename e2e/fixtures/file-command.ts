import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import type pg from "pg";
import { brokerClient, holdLock, resolveAdminScope, type WorkflowStart } from "./broker.js";
import { query, workflowHistory } from "./database.js";
import { fileId, mediaLibrary } from "./media.js";
import { session } from "./session.js";

type Endpoints = Parameters<typeof resolveAdminScope>[1] &
  Parameters<typeof brokerClient>[1] & {
    gateway: string;
    databases: { business: string; zaytra_dbos: string };
  };

export const fileFields = (params: Record<string, unknown>) => ({
  type: "fields",
  params,
  meta: { fieldPrefix: ["operations", "fields"] },
});

/** File updates of one project, sent as the runtime that owns the Admin API sends them. */
export async function fileCommands(request: APIRequestContext, endpoints: Endpoints) {
  const owner = await session(request, endpoints);
  const library = await mediaLibrary(request, endpoints, owner);
  const admin = await resolveAdminScope(request, endpoints, owner);
  const broker = brokerClient(request, endpoints);
  const { projectId, organizationId } = library;

  const update = (id: string, ...operations: Record<string, unknown>[]): WorkflowStart => ({
    operation: "media.fileUpdate",
    sourceService: "media",
    admin,
    params: {
      fileId: fileId(id),
      operations,
      context: {
        projectId,
        organizationId,
        userId: admin.user.id,
        requestId: randomUUID(),
        locale: "en",
      },
    },
    idempotency: {
      source: "time-window",
      organizationId,
      resourceId: fileId(id),
      operation: "fileUpdate",
      content: operations,
      requestTimestamp: Date.now(),
      windowMs: 5000,
    },
    options: {
      queueName: "aggregate_mutations",
      enqueueOptions: { queuePartitionKey: `${projectId}:file:${fileId(id)}` },
    },
  });

  /** Stops every command on the file between its local commit and the publication of its event. */
  const holdPublication = (gate: pg.Client, id: string) =>
    holdLock(
      gate,
      JSON.stringify([
        "domain_events_sequence:v1",
        "organization",
        organizationId,
        "File",
        fileId(id),
      ]),
    );

  const workflows = (sql: string, params: unknown[]) =>
    query(endpoints.databases.zaytra_dbos, sql, params);
  const workflow = async (id: string) =>
    (await workflows(`SELECT * FROM ${workflowHistory} w WHERE workflow_uuid=$1`, [id]))[0];

  return { owner, library, admin, broker, update, holdPublication, workflows, workflow };
}
