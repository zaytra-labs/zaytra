import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import {
  LibraryFileDeliveryDocument,
  type LibraryFileDeliveryQueryVariables,
} from "../codegen/graphql.js";
import { expect } from "./api.js";
import { brokerClient, resolveAdminScope, type WorkflowStart } from "./broker.js";
import { query } from "./database.js";
import { graphql } from "./graphql.js";
import { membership, memberSession } from "./membership.js";
import { session } from "./session.js";
import { recordWorkflowExecution } from "./testing.js";

interface Endpoints {
  gateway: string;
  iam: string;
  resolverToken: string;
  databases: { business: string };
  brokers: { runtime: string; url: string; token: string }[];
}
type Tenant = Omit<Awaited<ReturnType<typeof session>>, "account" | "suffix">;

export const WINDOW = 5000;

export interface UserError {
  message: string;
  field?: string[];
  code?: string;
}

export interface OperationResult {
  type: "fields" | "lifecycle" | "routingRule";
  applied: boolean;
  entityId?: string;
  routingRule?: Record<string, unknown> | null;
  errors: UserError[];
}

interface UpdateResult {
  configuration: { id: string } | null;
  operationResults: OperationResult[];
  userErrors: UserError[];
}

/** One position of an update. The prefix is the path of the operation in the public input. */
export type Operation = { type: string; meta: { fieldPrefix: string[] } } & Record<string, unknown>;

export const fields = (params: Record<string, unknown>): Operation => ({
  type: "fields",
  params,
  meta: { fieldPrefix: ["operations", "fields"] },
});
export const setDefault = (): Operation => ({
  type: "lifecycle",
  action: "setDefault",
  meta: { fieldPrefix: ["operations", "lifecycle"] },
});
export const rule = (
  action: "Create" | "Update" | "Delete",
  params: Record<string, unknown>,
  routingRuleId?: string,
  index = 0,
): Operation => ({
  type: `routingRule${action}`,
  params,
  ...(routingRuleId ? { routingRuleId } : {}),
  meta: { fieldPrefix: ["operations", "routingRules", String(index)] },
});

interface CommandOptions {
  /** Moment of the request. Equal commands inside one window of 5 seconds are one command. */
  at?: number;
  /** Semantic content of the command, when it differs from the raw input. */
  content?: unknown;
  onFailed?: "restart";
}

/** Commands of Media on buckets and CDN settings, as the owner of a project sends them. */
export async function mediaSettings(
  request: APIRequestContext,
  endpoints: Endpoints,
  tenant?: Tenant,
) {
  const owner = tenant ?? (await session(request, endpoints));
  const admin = await resolveAdminScope(request, endpoints, owner);
  const broker = brokerClient(request, endpoints);
  const projectId = admin.project.id;
  const { organizationId } = admin;
  const db = (sql: string, params: unknown[] = []) =>
    query(endpoints.databases.business, sql, params);
  const context = {
    projectId,
    organizationId,
    userId: admin.user.id,
    requestId: randomUUID(),
    locale: "en",
  };
  // A command without an explicit moment is always a new command.
  let clock = Date.now();
  const nextMoment = () => (clock += 2 * WINDOW);

  const command = (
    name: string,
    input: Record<string, unknown>,
    resourceId: string,
    { at = nextMoment(), content = input, onFailed }: CommandOptions = {},
    options?: WorkflowStart["options"],
  ): WorkflowStart => ({
    operation: `media.${name}`,
    sourceService: "media",
    admin,
    params: { ...input, context },
    idempotency: {
      source: "time-window",
      organizationId,
      resourceId,
      operation: name,
      content,
      requestTimestamp: at,
      windowMs: WINDOW,
      ...(onFailed ? { onFailed } : {}),
    },
    ...(options ? { options } : {}),
  });
  const queued = (id: string) => ({
    queueName: "aggregate_mutations",
    enqueueOptions: { queuePartitionKey: `${projectId}:cdnConfiguration:${id}` },
  });

  const commands = {
    createBucket: (params: Record<string, unknown>, options?: CommandOptions) =>
      command("bucketCreate", { params }, projectId, options),
    create: (params: Record<string, unknown>, options?: CommandOptions) =>
      command("cdnConfigurationCreate", { params }, projectId, options),
    update: (cdnConfigurationId: string, operations: Operation[], options?: CommandOptions) =>
      command(
        "cdnConfigurationUpdate",
        { cdnConfigurationId, operations },
        cdnConfigurationId,
        options,
        queued(cdnConfigurationId),
      ),
    remove: (cdnConfigurationId: string, options?: CommandOptions) =>
      command(
        "cdnConfigurationDelete",
        { cdnConfigurationId },
        cdnConfigurationId,
        options,
        queued(cdnConfigurationId),
      ),
  };

  /** Runs the command to its result and reports the outcome to the runtime coverage. */
  async function run<T extends { userErrors: UserError[] }>(workflow: WorkflowStart) {
    const finished = await broker.run<T>(workflow);
    const [error] = finished.result.userErrors;
    recordWorkflowExecution({
      workflow: workflow.operation,
      ok: !error,
      ...(error?.code ? { errorCode: error.code } : {}),
    });
    return finished;
  }
  const createBucket = async (...input: Parameters<typeof commands.createBucket>) =>
    (
      await run<{ bucket: { id: string } | null; userErrors: UserError[] }>(
        commands.createBucket(...input),
      )
    ).result;
  const create = async (...input: Parameters<typeof commands.create>) =>
    (
      await run<{ configuration: { id: string } | null; userErrors: UserError[] }>(
        commands.create(...input),
      )
    ).result;
  const update = async (...input: Parameters<typeof commands.update>) =>
    (await run<UpdateResult>(commands.update(...input))).result;
  const remove = async (...input: Parameters<typeof commands.remove>) =>
    (
      await run<{ deletedConfigurationId: string | null; userErrors: UserError[] }>(
        commands.remove(...input),
      )
    ).result;

  /** Creates a configuration that must succeed and returns its ID. */
  const configuration = async (params: Record<string, unknown> = {}) => {
    const created = await create({
      name: `cdn-${randomUUID()}`,
      provider: "custom",
      baseUrl: "https://cdn.example",
      ...params,
    });
    expect(created.userErrors).toEqual([]);
    return created.configuration!.id;
  };
  /** Adds a routing rule that must succeed and returns its ID. */
  const routingRule = async (id: string, params: Record<string, unknown> = {}) => {
    const { userErrors, operationResults } = await update(id, [
      rule("Create", { name: `rule-${randomUUID()}`, ...params }),
    ]);
    expect(userErrors).toEqual([]);
    return operationResults[0]!.entityId!;
  };

  const row = async (table: "cdn_configurations" | "cdn_routing_rules" | "buckets", id: string) =>
    (await db(`SELECT * FROM media.${table} WHERE id=$1`, [id]))[0];
  /** CDN configurations of the project. Another project has its own group of assets. */
  const configurations = () =>
    db(
      `SELECT c.* FROM media.cdn_configurations c JOIN media.asset_groups g ON g.id=c.asset_group_id
       WHERE g.owner_type='project' AND g.owner_id=$1 ORDER BY c.name`,
      [projectId],
    );
  /** Public events of the project with this type. */
  const events = (eventType: string) =>
    db(
      `SELECT event_id, scope_type, scope_id, user_id, emit_key, payload,
         subject_type, subject_id, actor_type, actor_id
       FROM public.domain_events WHERE event_type=$1 AND payload->>'projectId'=$2
       ORDER BY dispatch_position`,
      [eventType, projectId],
    );
  /** Private audit envelopes of the project for events of this type. */
  const audits = async (eventType: string) =>
    (
      await db(
        `SELECT payload->'audit' AS audit FROM public.domain_events
         WHERE event_type='auditFactRecorded' AND payload->>'eventType'=$1
           AND payload->'audit'->>'projectId'=$2 ORDER BY dispatch_position`,
        [eventType, projectId],
      )
    ).map(({ audit }) => audit);

  /** Public delivery URL of a file, resolved with the current CDN settings. */
  const deliver = async (id: string, options: Omit<LibraryFileDeliveryQueryVariables, "id"> = {}) =>
    (
      await graphql(
        request,
        endpoints.gateway,
        LibraryFileDeliveryDocument,
        { id, ...options },
        owner.headers,
      )
    ).file!;

  return {
    owner,
    admin,
    broker,
    db,
    projectId,
    organizationId,
    commands,
    run,
    createBucket,
    create,
    update,
    remove,
    configuration,
    routingRule,
    row,
    configurations,
    events,
    audits,
    deliver,
  };
}

/** The settings of one project for its owner and for a member who may only view the project. */
export async function viewedSettings(request: APIRequestContext, endpoints: Endpoints) {
  const { owner, project, invite } = await membership(request, endpoints);
  const viewer = await memberSession(request, endpoints);
  await invite(viewer.user.email, (await project()).domain, "viewer");
  return {
    settings: await mediaSettings(request, endpoints, owner),
    viewed: await mediaSettings(request, endpoints, { ...owner, token: viewer.token }),
  };
}

/** Envelope fields that every event of a command of this project has. */
export const eventOf = (
  { organizationId, admin }: Awaited<ReturnType<typeof mediaSettings>>,
  subject: { type: string; id: string },
) => ({
  scope_type: "organization",
  scope_id: organizationId,
  user_id: admin.user.id,
  actor_type: "user",
  actor_id: admin.user.id,
  subject_type: subject.type,
  subject_id: subject.id,
});
