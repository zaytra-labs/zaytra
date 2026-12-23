import { tenantExecution } from "./support/workflowExecution.js";
import { eventReply } from "./support/eventReply.js";
import { beforeEach, expect, it, jest } from "@jest/globals";
import { v7 } from "uuid";
import { buildSchema, graphql } from "graphql";
import { registerAuditContract } from "@zaytra/event-contracts";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import { GlobalIdEntity, encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import * as runtime from "@zaytra/service-runtime";
import { runWithContext, type ServiceContext } from "../context/index.js";
import type { ReadyAuthorization } from "../authorization/authorizationSnapshot.js";
import { runtimeDeclaration } from "../runtime-declaration.js";
import type { IamKernelServices } from "../kernel/types.js";
import type { OrganizationUpdateOperation } from "../workflows/organization-update/dto/index.js";

for (const { eventType, ...policy } of runtimeDeclaration.contributions?.auditContracts ?? []) {
  registerAuditContract(eventType, { service: runtimeDeclaration.service, ...policy });
}

const emitEvent = jest.fn();
const commitWorkflowCompensations = jest.fn();
const passThrough = () => () => {};
const commandResults = {
  application: async (subject: unknown, positions: number[], groupId = "aggregate") => ({
    subject,
    positions,
    groupId,
    applicationSequence: "1",
    appliedAt: "2026-01-01T00:00:00.000Z",
  }),
  read: async () => undefined,
  once: async (_ctx: unknown, _key: string, write: () => Promise<unknown>) => write(),
};
const kernel = {
  runScript: jest.fn(),
  repository: { commandResults },
};
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  retryDurableOperation: (work: () => Promise<unknown>) => work(),
  emitEvent,
  commitWorkflowCompensations,
  Workflow: passThrough,
  WorkflowStep: passThrough,
  createTransactionalStep: passThrough,
  ChildWorkflowStep: passThrough,
  SideEffectStep: passThrough,
  Policy: passThrough,
}));
jest.unstable_mockModule("../kernel/Kernel.js", () => ({ Kernel: { getInstance: () => kernel } }));
const { OrganizationUpdateWorkflow } =
  await import("../workflows/organization-update/OrganizationUpdateWorkflow.js");
const { UserQueryResolver } = await import("../resolvers/admin/UserQueryResolver.js");
const { AuthorizeScript } = await import("../scripts/organization/index.js");
const { accessSnapshot } = await import("./support/accessSnapshot.js");
const org = v7(),
  owner = v7(),
  actor = v7();
const execution = tenantExecution(actor, org);
const { authorization } = execution;
const context = {
  userId: actor,
  organizationId: org,
  requestId: v7(),
  requestTimestamp: 1,
  locale: "en",
};
const publish = jest.fn(eventReply);
const broker = {
  runWorkflow: publish,
  getWorkflowRegistry: () => ({}),
  serviceName: "iam",
  call: jest.fn(),
} as unknown as runtime.ServiceBroker;
beforeEach(() => {
  jest.clearAllMocks();
  outcomes.clear();
});

let currentOwner: string | null;
const lockAccess = jest.fn(async (_organizationId: string) => true);
const lockDependencies = jest.fn(async () => {});
const runOperation = jest.fn(async () => {
  const snapshot = accessSnapshot(
    { kind: "org", organizationId: org },
    {
      memberships: [actor, owner].map((userId) => ({
        userId,
        organizationId: org,
        membershipId: userId,
      })),
      ownerId: currentOwner ?? undefined,
      assignments: [
        {
          userId: actor,
          scope: { kind: "org", organizationId: org },
          assignmentId: v7(),
          role: "admin",
        },
      ],
    },
  );
  return { kind: "ready", snapshot, invites: [] };
});
const outcomes = new Map<string, unknown>();
const organizationUpdateResult = {
  reserveLogo: async () => null,
  resolveOrCancel: async () => ({}),
  markReleased: async () => {},
  find: async (key: { commandId: string }) => outcomes.get(key.commandId) ?? null,
  apply: async (key: { commandId: string }, write: () => Promise<unknown>) => {
    const row = { status: "pending", outcome: await write() };
    outcomes.set(key.commandId, row);
    return row;
  },
  rejectInTransaction: async (key: { commandId: string }, outcome: unknown) => {
    const row = { status: "pending", outcome };
    outcomes.set(key.commandId, row);
    return row;
  },
  acknowledge: async () => {},
  complete: async () => ({ status: "completed" }),
};
const acceptOwnership = jest.fn<() => Promise<{ error: string }>>();
const service = {
  workflow: { instanceId: execution.scope.instanceId },
  repository: {
    commandResults,
    organizationUpdateResult,
    organization: { lockForAccessChange: lockAccess, acceptOwnership },
    authorization: {
      withLockAttempt: (work: () => Promise<unknown>) => work(),
      readCurrent: runOperation,
      readInTransaction: runOperation,
      lockDependencies,
    },
  },
  runScript: jest.fn(() => {
    throw new Error("Unexpected target read or write");
  }),
  runWithWorkflowContext: (
    _ctx: unknown,
    work: () => Promise<unknown>,
    auth: runtime.WorkflowExecutionContext,
  ) =>
    runWithContext(
      {
        workflowAuthorization: auth.authorization,
        workflowExecution: auth,
        loaders: {},
      } as unknown as ServiceContext,
      work,
    ),
};

const instance = new OrganizationUpdateWorkflow(broker, service as never);
const runAggregate = (operations: OrganizationUpdateOperation[], auth = authorization) =>
  instance.run(
    { organizationId: org, context, operations },
    { ...execution, authorization: auth, commandId: v7(), requestHash: "test" },
  );
function workflow(id: string | null = owner) {
  currentOwner = id;
  return { run: runAggregate, runScript: runOperation, lock: lockAccess };
}

it.each(["memberAccessGrant", "memberRoleChange", "memberRemove", "memberAccessRemove"] as const)(
  "SC-mc12 SC-mr13 SC-ma12 reject %s before the audit read, media and writes",
  async (type) => {
    const { run, runScript, lock } = workflow();
    const fieldPath = ["operations", "members", "1", type];
    const command = { organizationId: org, userId: actor, role: "member", domain: "org" };
    const result = await run([
      {
        type: "memberRemove",
        command: { organizationId: org, userId: v7() },
        fieldPath: ["operations", "members", "0", "remove"],
      },
      { type, command, fieldPath },
    ]);
    expect(result.organization).toBeNull();
    expect(result.operationResults.map((operation) => operation.applied)).toEqual([false, false]);
    expect(result.operationResults[1].errors[0]).toMatchObject({
      code: "FORBIDDEN",
      field: [...fieldPath, "userId"],
    });
    expect(runScript).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(broker.call).not.toHaveBeenCalled();
    expect(emitEvent).not.toHaveBeenCalled();
  },
);

it.each([actor, owner, null])(
  "BR-ow01 rejects a direct transfer without a proposal (owner=%s)",
  async (id) => {
    const { run, lock, runScript } = workflow(id);
    const result = await run([
      {
        type: "ownership",
        fieldPath: ["operations", "ownership"],
        command: { organizationId: org, newOwnerId: actor, proposalId: "" },
      },
    ]);
    expect(result.operationResults[0].applied).toBe(false);
    expect(result.userErrors).toMatchObject([
      { code: "INVALID_INPUT", field: ["operations", "ownership", "proposalId"] },
    ]);
    expect(lock).not.toHaveBeenCalled();
    expect(runScript).not.toHaveBeenCalled();
    expect(service.runScript).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  },
);

it.each(["STALE_PROPOSAL", "REAUTHENTICATION_REQUIRED"])(
  "SC-ow15 preserves %s at the proposal field",
  async (error) => {
    acceptOwnership.mockResolvedValue({ error });
    const reply = await runAggregate([
      {
        type: "ownership",
        fieldPath: ["operations", "ownership"],
        command: { organizationId: org, newOwnerId: actor, proposalId: v7() },
      },
    ]);
    expect(reply.userErrors).toMatchObject([
      { code: error, field: ["operations", "ownership", "proposalId"] },
    ]);
    expect(runOperation).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  },
);

it("SC-rb13 rejects actor and scope mismatches before the first read", async () => {
  const { run, runScript } = workflow();
  for (const auth of [
    { ...authorization, organizationId: v7() },
    { ...authorization, subject: v7() },
  ]) {
    const result = await run(
      [
        {
          type: "memberRemove",
          fieldPath: ["operations", "members", "0"],
          command: { organizationId: org, userId: owner },
        },
      ],
      auth,
    );
    expect(result.userErrors[0]?.code).toBe("UNAUTHENTICATED");
  }
  expect(runScript).not.toHaveBeenCalled();
});

it("rejects malformed commands before entering a write step", async () => {
  const invite = { organizationId: org, invitedBy: actor, email: "user@example.test", roles: [] };
  const { run, runScript } = workflow();
  const fieldPath = ["operations", "members", "0", "invite"];
  const result = await run([{ type: "memberInvite", command: invite, fieldPath }]);
  expect(result.userErrors).toMatchObject([
    { code: "INVALID_INPUT", field: [...fieldPath, "roles"] },
  ]);
  expect(kernel.runScript).not.toHaveBeenCalled();
  expect(runScript).not.toHaveBeenCalled();
  expect(emitEvent).not.toHaveBeenCalled();
});

const schema = buildSchema(`
  type Query { authorizationCheck(input: AuthorizeInput!): AuthorizePayload! }
  input AuthorizeInput { organizationId: ID!, domain: String!, resource: String!, action: String! }
  type AuthorizePayload { allowed: Boolean!, deniedReason: String }
`);
async function authorize(
  signedIn: boolean,
  runScript: () => Promise<unknown>,
  id = encodeGlobalIdByType(org, GlobalIdEntity.Organization),
) {
  const registry = createResolverRegistry<ServiceContext>()({ userQuery: UserQueryResolver });
  const resolver = await registry({
    currentUser: signedIn ? { id: actor, sessionId: "session" } : null,
    kernel: {
      runScript,
      repository: {
        authSession: {
          forRealm: () => ({
            validate: async () => ({
              kind: "platform",
              user: { id: actor },
              session: { id: "session" },
            }),
          }),
        },
      },
    },
  } as unknown as ServiceContext).userQuery({});
  return graphql({
    schema,
    rootValue: resolver,
    source: `query Check($id: ID!) { can: authorizationCheck(input:{organizationId:$id,domain:"org",resource:"org.profile",action:"read"}) { allowed deniedReason } }`,
    variableValues: { id },
  });
}

it("rejects a typed organization ID containing an invalid UUID before authorization", async () => {
  const runScript = jest.fn(async () => ({ allowed: true }));
  const result = await authorize(
    true,
    runScript,
    encodeGlobalIdByType("invalid", GlobalIdEntity.Organization),
  );
  expect(result.errors?.[0]?.extensions.code).toBe("INVALID_ID");
  expect(runScript).not.toHaveBeenCalled();
});

it("SC-c1b4 SC-p4y5 SC-d6nz expose deniedReason on the real resolver", async () => {
  const runScript = jest.fn(async () => ({ allowed: true }));
  expect((await authorize(false, runScript)).data).toEqual({
    can: { allowed: false, deniedReason: "Not authenticated" },
  });
  expect(runScript).not.toHaveBeenCalled();
  expect((await authorize(true, runScript)).data).toEqual({
    can: { allowed: true, deniedReason: null },
  });
  expect(
    (await authorize(true, async () => ({ allowed: false, deniedReason: "Denied" }))).data,
  ).toEqual({ can: { allowed: false, deniedReason: "Denied" } });
});

it.each(["postgres", "policy"])(
  "SC-svb8 propagates %s failure inside IAM and masks the aliased GraphQL field",
  async (source) => {
    const failure = new Error("private diagnostic");
    const fail = async () => {
      throw failure;
    };
    const services = {
      logger: { error: jest.fn() },
      repository: {
        authorization: {
          readCurrent:
            source === "postgres"
              ? fail
              : async () => ({
                  kind: "ready",
                  snapshot: {
                    get coverage(): never {
                      throw failure;
                    },
                  },
                  invites: [],
                }),
        },
      },
    } as unknown as IamKernelServices;
    const run = () =>
      new AuthorizeScript(services).run({
        subject: actor,
        organizationId: org,
        domain: "org",
        resource: "org.profile",
        action: "read",
      });
    await expect(run()).rejects.toBe(failure);
    const result = await authorize(true, run);
    expect(result.data).toBeNull();
    expect(result.errors?.[0].path).toEqual(["can"]);
    expect(JSON.stringify(result)).not.toContain(failure.message);
  },
);

it("SC-ou31 acceptance cannot supply new delegation authority during the same preview", async () => {
  const projectId = v7();
  const scope = { kind: "project" as const, organizationId: org, projectId };
  const orgScope = { kind: "org" as const, organizationId: org };
  const domain = `project:${projectId}` as const;
  const operator = v7();
  const snapshot = accessSnapshot(scope, {
    ownerId: owner,
    memberships: [actor, owner, operator].map((userId) => ({
      userId,
      membershipId: v7(),
      organizationId: org,
    })),
    assignments: [
      ...[owner, actor].map((userId) => ({
        scope: orgScope,
        userId,
        assignmentId: v7(),
        role: "admin",
      })),
      { scope, userId: operator, assignmentId: v7(), role: "operator" },
    ],
    customRoles: [
      {
        scope,
        roleId: v7(),
        name: "operator",
        permissions: [{ resource: "project.data", action: "read" }],
      },
    ],
  });
  const result = {
    kind: "ready",
    invites: [],
    snapshot: {
      ...snapshot,
      profile: { name: "live", displayName: "Live", logoId: null },
      coverage: {
        ...snapshot.coverage,
        roleSelectors: [{ kind: "name", scope, name: "operator" }],
      },
    },
  };
  const readCurrent = jest.fn(async () => result);
  const local = {
    ...service,
    repository: {
      organizationUpdateResult,
      authorization: { readCurrent },
      organization: {
        acceptOwnership: async () => ({
          from: {
            userId: owner,
            organizationId: org,
            membershipId: snapshot.subjects.find((s) => s.userId === owner)!.membership!
              .membershipId,
          },
        }),
      },
    },
  };
  // DBOS registers configured instances by class name. Each fixture owns a distinct binding.
  class PreviewUpdate extends OrganizationUpdateWorkflow {}
  const command = new PreviewUpdate(broker, local as never);
  const logoId = v7();
  const reply = await command.run(
    {
      organizationId: org,
      context,
      operations: [
        {
          type: "fields",
          fieldPath: ["operations", "fields"],
          command: { organizationId: org, logoId, context },
        },
        {
          type: "ownership",
          fieldPath: ["operations", "ownership"],
          command: { organizationId: org, newOwnerId: actor, proposalId: v7() },
        },
        {
          type: "memberAccessGrant",
          fieldPath: ["operations", "members", "0", "grantAccess"],
          command: { organizationId: org, userId: owner, domain, role: "operator" },
        },
      ],
    },
    { ...execution, commandId: v7(), requestHash: "test" },
  );
  expect(reply.organization).toBeNull();
  expect(reply.operationResults.map((r) => r.applied)).toEqual([false, false, false]);
  expect(reply.operationResults[2]!.errors[0]).toMatchObject({
    code: "FORBIDDEN",
    field: ["operations", "members", "0", "grantAccess", "role"],
  });
  expect(readCurrent).toHaveBeenCalledTimes(2);
  expect(local.runScript).not.toHaveBeenCalled();
  expect(broker.call).not.toHaveBeenCalled();
  expect(emitEvent).not.toHaveBeenCalled();
});

it("keeps the original intent when the Media preparation response is lost", async () => {
  const logoId = v7();
  const resolveAttempt = jest.fn(async (_input: { commandId: string }) => null);
  const resolveOrCancel = jest.fn();
  const profile = { name: "live", displayName: "Live", logoId: null };
  const read = async () => {
    const access = await runOperation();
    return { ...access, snapshot: { ...access.snapshot, profile } };
  };
  const local = {
    ...service,
    runScript: jest.fn(async () => ({ found: true, ...profile })),
    repository: {
      ...service.repository,
      authorization: {
        ...service.repository.authorization,
        readCurrent: read,
        readInTransaction: read,
      },
      organizationUpdateResult: { ...organizationUpdateResult, resolveAttempt, resolveOrCancel },
    },
  };
  const call = jest.fn(async (_action: string, _params: unknown) => {
    throw new Error("Lost preparation response");
  });
  class LostPreparation extends OrganizationUpdateWorkflow {}
  const command = new LostPreparation(
    { ...broker, call } as unknown as runtime.ServiceBroker,
    local as never,
  );
  const commandId = v7();
  await expect(
    command.run(
      {
        organizationId: org,
        context,
        operations: [
          {
            type: "fields",
            fieldPath: ["operations", "fields"],
            command: { organizationId: org, logoId, context },
          },
        ],
      },
      { ...execution, commandId, requestHash: "test" },
    ),
  ).rejects.toMatchObject({ message: "Lost preparation response" });
  expect(resolveAttempt).toHaveBeenCalledWith(expect.objectContaining({ commandId }));
  expect(resolveOrCancel).not.toHaveBeenCalled();
  expect(call).toHaveBeenCalledWith(
    "media.logoAttachment",
    expect.objectContaining({ operation: "prepare", fileId: logoId }),
  );
  expect(call).not.toHaveBeenCalledWith(
    "media.logoAttachment",
    expect.objectContaining({ operation: "release" }),
  );
});

it("SC-ou30 releases the prepared logo when the final locked decision loses access", async () => {
  const logoId = v7();
  const profile = { name: "live", displayName: "Live", logoId: null };
  const snapshot = accessSnapshot(
    { kind: "org", organizationId: org },
    {
      memberships: [{ organizationId: org, userId: actor, membershipId: v7() }],
      assignments: [
        {
          userId: actor,
          scope: { kind: "org", organizationId: org },
          assignmentId: v7(),
          role: "admin",
        },
      ],
    },
  );
  const initial: ReadyAuthorization = {
    kind: "ready",
    invites: [],
    snapshot: { ...snapshot, profile },
  };
  const revoked: ReadyAuthorization = {
    ...initial,
    snapshot: {
      ...initial.snapshot,
      assignments: [],
    },
  };
  const readInTransaction = jest
    .fn(async () => revoked)
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce(initial);
  const local = {
    ...service,
    runScript: jest.fn(async () => ({ found: true, ...profile })),
    repository: {
      ...service.repository,
      authorization: {
        ...service.repository.authorization,
        readCurrent: async () => initial,
        readInTransaction,
      },
    },
  };
  const call = jest.fn(async (_action: string, _params: unknown) => ({
    attachmentId: (_params as { attachmentId: string }).attachmentId,
    code: (_params as { operation: string }).operation === "release" ? "RELEASED" : "LINKED",
  }));
  class LockedUpdate extends OrganizationUpdateWorkflow {}
  const command = new LockedUpdate(
    { ...broker, call } as unknown as runtime.ServiceBroker,
    local as never,
  );
  const reply = await command.run(
    {
      organizationId: org,
      context,
      operations: [
        {
          type: "fields",
          fieldPath: ["operations", "fields"],
          command: { organizationId: org, logoId, context },
        },
      ],
    },
    { ...execution, commandId: v7(), requestHash: "test" },
  );
  expect(reply.organization).toBeNull();
  expect(reply.operationResults[0]).toMatchObject({
    applied: false,
    errors: [{ code: "FORBIDDEN" }],
  });
  expect(readInTransaction).toHaveBeenCalledTimes(3);
  expect(lockDependencies).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenNthCalledWith(
    1,
    "media.logoAttachment",
    expect.objectContaining({ fileId: logoId }),
  );
  expect(call).toHaveBeenNthCalledWith(
    2,
    "media.logoAttachment",
    expect.objectContaining({ fileId: logoId, fenceIfAbsent: true }),
  );
  expect(emitEvent).not.toHaveBeenCalled();
});

it("SC-rb29 refuses a role position from a mismatched actor before any lookup", async () => {
  const result = await workflow().run(
    [
      {
        type: "roleDelete",
        command: { organizationId: org, roleId: v7() },
        fieldPath: ["operations", "roles", "0", "delete"],
      },
    ],
    { ...authorization, subject: owner },
  );
  expect(result.userErrors).toMatchObject([{ code: "UNAUTHENTICATED" }]);
  expect(runOperation).not.toHaveBeenCalled();
  expect(emitEvent).not.toHaveBeenCalled();
});

it("SC-rb29 replays a committed role result with the original actor, ID and event identities", async () => {
  const commandId = v7();
  const roleId = v7();

  const event = {
    eventType: "organizationUpdated",
    emitKey: "organization:" + org,
    context: { organizationId: org },
  };
  const request = {
    source: "workflow",
    workflowId: commandId,
    stepId: "emitOrganizationUpdated",
    callId: org,
    organizationId: org,
  };
  const accepted = await eventReply(null, event, request);
  outcomes.set(commandId, {
    status: "pending",
    outcome: {
      kind: "committed",
      eventId: accepted.eventId,
      application: await commandResults.application({ type: "Organization", id: org }, [0]),
      operations: [
        {
          type: "roleCreate",
          applied: true,
          entity: { type: "Role", id: roleId },
          role: { name: "editor", domain: "org" },
          audit: {
            action: "CREATE",
            changes: [{ path: "roles", kind: "ADD" }],
            affectedUserIds: [],
          },
        },
      ],
    },
  });
  const command = instance;
  const input: OrganizationUpdateOperation = {
    type: "roleCreate",
    fieldPath: ["operations", "roles", "0", "create"],
    command: {
      organizationId: org,
      domain: "org",
      name: "editor",
      displayName: "Editor",
      permissions: [{ resource: "org.profile", action: "read" }],
    },
  };
  emitEvent.mockReturnValue(accepted);
  const replay = () =>
    command.run(
      { organizationId: org, context, operations: [input] },
      { ...execution, commandId, requestHash: "test" },
    );
  const first = await replay();
  expect(first.operationResults[0]).toMatchObject({
    applied: true,
    entityId: roleId,
    role: { name: "editor", domain: "org" },
  });
  expect(await replay()).toEqual(first);
  expect(runOperation).not.toHaveBeenCalled();
  expect(publish.mock.calls[0]?.[1]).toMatchObject({
    eventType: "roleCreated",
    actor: { type: "user", id: actor },
    payload: { roleId },
  });
  expect(publish.mock.calls[1]?.[2]).toEqual(publish.mock.calls[0]?.[2]);
});

it("SC-ou4a resumes a committed transfer after the group response is lost, preserving the original owner change", async () => {
  const commandId = v7();
  const request = {
    source: "workflow",
    workflowId: commandId,
    stepId: "emitOrganizationUpdated",
    callId: org,
    organizationId: org,
  };
  const accepted = await eventReply(
    null,
    {
      eventType: "organizationUpdated",
      emitKey: "organization:" + org,
      context: { organizationId: org },
    },
    request,
  );
  const application = await commandResults.application({ type: "Organization", id: org }, [0]);
  outcomes.set(commandId, {
    status: "pending",
    outcome: {
      kind: "committed",
      eventId: accepted.eventId,
      application,
      operations: [
        {
          type: "ownership",
          applied: true,
          entity: { type: GlobalIdEntity.User, id: actor },
          audit: {
            action: "UPDATE",
            changes: [{ path: "ownerId", kind: "SET" }],
            affectedUserIds: [owner, actor],
          },
        },
      ],
    },
  });
  const proposalId = v7();
  const replay = () =>
    instance.run(
      {
        organizationId: org,
        context,
        operations: [
          {
            type: "ownership",
            fieldPath: ["operations", "ownership"],
            command: { organizationId: org, newOwnerId: actor, proposalId },
          },
        ],
      },
      { ...execution, commandId, requestHash: "test" },
    );
  emitEvent
    .mockImplementationOnce(async () => {
      throw Error("Lost group reply");
    })
    .mockReturnValueOnce(accepted);
  await expect(replay()).rejects.toThrow("Lost group reply");
  await expect(replay()).resolves.toMatchObject({ organization: { id: org }, userErrors: [] });
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish.mock.calls[0]?.[1]).toMatchObject({
    eventType: "organization.ownerChanged",
    emitKey: commandId,
    payload: {
      organizationId: org,
      previousOwnerUserId: owner,
      newOwnerUserId: actor,
      changedAt: application.appliedAt,
    },
  });
  expect(publish.mock.calls[1]).toEqual(publish.mock.calls[0]);
  expect(acceptOwnership).not.toHaveBeenCalled();
  expect(runOperation).not.toHaveBeenCalled();
});

it("SC-ou35 reports skipped positions separately from the primary error", async () => {
  const result = await workflow().run([
    {
      type: "fields",
      fieldPath: ["operations", "fields"],
      command: { organizationId: org, context, displayName: "Updated" },
    },
    {
      type: "memberAccessGrant",
      fieldPath: ["operations", "members", "0", "grantAccess"],
      command: { organizationId: org, userId: actor, domain: "org", role: "admin" },
    },
  ]);
  expect(result.userErrors.map((e) => e.code)).toEqual(["FORBIDDEN"]);
  expect(result.operationResults.map((r) => r.errors[0]?.code)).toEqual([
    "BATCH_SKIPPED",
    "FORBIDDEN",
  ]);
  expect(result.operationResults[0].errors[0]?.field).toEqual(["operations", "fields"]);
});

it("SC-ou40 restores the original grant without a fresh transition or event", async () => {
  const commandId = v7(),
    assignmentId = v7();
  outcomes.set(commandId, {
    status: "completed",
    outcome: {
      kind: "committed",
      eventId: v7(),
      operations: [
        {
          type: "memberAccessGrant",
          applied: true,
          entity: { type: "Member", id: assignmentId },
          userId: owner,
          domain: "org",
          audit: {
            action: "LINK",
            affectedUserIds: [owner],
            changes: [{ path: "members.role.org", kind: "ADD" }],
          },
        },
      ],
    },
  });
  const result = await instance.run(
    {
      organizationId: org,
      context,
      operations: [
        {
          type: "memberAccessGrant",
          command: { organizationId: org, userId: owner, domain: "org", role: "member" },
          fieldPath: ["members", "0"],
        },
      ],
    },
    { ...execution, commandId, requestHash: "original" },
  );
  expect(result.operationResults[0]).toMatchObject({
    entityId: assignmentId,
    memberId: assignmentId,
    applied: true,
  });
  expect(runOperation).not.toHaveBeenCalled();
  expect(emitEvent).not.toHaveBeenCalled();
});

it.each(["failed", "unknown", "committed"] as const)(
  "SC-ou32 resolves %s writes under the command key before releasing",
  async (state) => {
    const fileId = v7(),
      commandId = v7(),
      attachmentId = commandId + ":0:logo";
    const markReleased = jest.fn();
    const call = jest.fn(async () => ({ code: "RELEASED", attachmentId }));
    const resolveOrCancel = jest.fn(async () => {
      if (state === "unknown") {
        throw new Error("read unavailable");
      }
      if (state === "committed") {
        return {
          result: {
            status: "completed",
            outcome: { kind: "committed", operations: [{ type: "fields", applied: false }] },
          },
        };
      }
      return { cancelled: true, release: { fileId, attachmentId } };
    });
    const Recovery = class extends OrganizationUpdateWorkflow {};
    Object.defineProperty(Recovery, "name", { value: "Recovery_" + state });
    const sut = new Recovery(
      { ...broker, call } as unknown as runtime.ServiceBroker,
      {
        ...service,
        repository: { organizationUpdateResult: { resolveOrCancel, markReleased } },
      } as never,
    );
    const recovery = { organizationId: org, actorId: actor, commandId, inputHash: "original" };
    const run = () =>
      sut.run(
        { organizationId: org, recovery, publicationContext: execution },
        { callerService: "iam", scope: execution.scope },
      );
    if (state === "committed") {
      await expect(run()).resolves.toMatchObject({ organization: { id: org } });
    } else {
      await expect(run()).rejects.toThrow(
        state === "unknown" ? "read unavailable" : "Preparation cancelled",
      );
    }
    expect(call).toHaveBeenCalledTimes(state === "failed" ? 1 : 0);
    expect(markReleased).toHaveBeenCalledTimes(state === "failed" ? 1 : 0);
    expect(runOperation).not.toHaveBeenCalled();
  },
);

it("rejects unknown broker operations before storing an outcome or invoking a script", async () => {
  const reply = await runAggregate([
    { type: "unknown", command: { organizationId: org } } as unknown as OrganizationUpdateOperation,
  ]);
  expect(reply).toMatchObject({
    operationResults: [],
    userErrors: [{ code: "INVALID_INPUT", field: ["operations"] }],
  });
  expect(outcomes.size).toBe(0);
  expect(runOperation).not.toHaveBeenCalled();
  expect(emitEvent).not.toHaveBeenCalled();
});

it("requires a typed organization even for a valid internal UUID", async () => {
  const runScript = jest.fn(async () => ({ allowed: true }));
  const result = await authorize(true, runScript, org);
  expect(result.errors?.[0]?.extensions.code).toBe("INVALID_ID");
  expect(runScript).not.toHaveBeenCalled();
});
