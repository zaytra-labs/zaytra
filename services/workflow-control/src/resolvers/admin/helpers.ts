import type { CommandRouter } from "../../control/commandRouter.js";
import type { DbosWorkflowWhereInput } from "../../api/graphql-admin/generated/types.js";

export function relayInput<T extends Record<string, unknown>>(args: T): T {
  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => [key, value ?? undefined]),
  ) as T;
}

export function requireRouter(router: CommandRouter | null): CommandRouter {
  if (!router) throw new Error("Workflow control plane is unavailable");
  return router;
}

export function parseJson(value: string | null | undefined): unknown {
  if (value == null) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function epochDate(value: number | string | null | undefined): string | null {
  if (value == null) return null;
  const number = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(number) ? new Date(number).toISOString() : null;
}

export function workflowWhereToProtocol(where: DbosWorkflowWhereInput | null | undefined) {
  return {
    workflow_uuids: stringValues(where?.workflowId),
    workflow_id_prefix: prefixValues(where?.workflowId),
    status: stringValues(where?.status),
    workflow_name: stringValues(where?.workflowName),
    application_version: stringValues(where?.applicationVersion),
    queue_name: stringValues(where?.queueName),
    executor_id: stringValues(where?.executorId),
    parent_workflow_id: stringValues(where?.parentWorkflowId),
    forked_from: stringValues(where?.forkedFromWorkflowId),
    start_time: where?.createdAt?._gte ?? where?.createdAt?._gt ?? undefined,
    end_time: where?.createdAt?._lte ?? where?.createdAt?._lt ?? undefined,
    completed_after: where?.completedAt?._gte ?? where?.completedAt?._gt ?? undefined,
    completed_before: where?.completedAt?._lte ?? where?.completedAt?._lt ?? undefined,
  };
}

function stringValues(filter: { _eq?: string | null; _in?: string[] | null } | null | undefined) {
  return filter?._in ?? (filter?._eq == null ? undefined : [filter._eq]);
}

function prefixValues(
  filter: { _startsWith?: string | null; _startsWithi?: string | null } | null | undefined,
) {
  const value = filter?._startsWith ?? filter?._startsWithi;
  return value == null ? undefined : [value];
}
