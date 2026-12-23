import { tenantExecution } from "./support/workflowExecution.js";
import { componentCases } from "./support/accessCases.js";
import { AuthorizationPolicy } from "../authorization/AuthorizationPolicy.js";
import { authorizeAdminContext, snapshotRbacCatalog } from "@zaytra/rbac";
import { AuthProvider } from "../kernel/Authorizable.js";
import { runWithContext } from "../context/index.js";
import type {
  AuthorizationRead,
  ReadyAuthorization,
} from "../authorization/authorizationSnapshot.js";
import { accessSnapshot } from "./support/accessSnapshot.js";
import { randomUUID } from "node:crypto";
import { expect, it, jest } from "@jest/globals";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { BaseType, createResolverRegistry } from "@zaytra/graphql-resolver";
import { parseResolvedAdminAccessContext, type AdminContextClaims } from "@zaytra/request-context";
import type { ServiceContext } from "../context/types.js";
import { resolveNotificationsSender } from "../infrastructure/notifications/NotificationsSender.js";
import type { IamKernelServices } from "../kernel/types.js";
import type { Repository } from "../repositories/Repository.js";
import { organizationContext } from "../resolvers/admin/organizationContext.js";
import { ProjectMutationResolver } from "../resolvers/admin/ProjectMutationResolver.js";
import { AuthorizeScript } from "../scripts/organization/AuthorizeScript.js";
import { BatchAuthorizeScript } from "../scripts/organization/BatchAuthorizeScript.js";

const organizationId = randomUUID();
const projectId = "018f8f6d-7980-7000-9000-000000000011";
const domain = `project:${projectId}` as const;
const upper = `project:${projectId.toUpperCase()}` as const;

it("SC-r9c7 SC-z8c4 scopes project commands to the caller's organization", async () => {
  const registry = createResolverRegistry<ServiceContext>()({
    projectMutation: ProjectMutationResolver,
  });
  const permissions = ["read", "write", "admin"].map((action) => ({
    domain: "org",
    resource: "org.projects",
    action,
  }));
  const identity = { name: "store", displayName: "Store" };
  const runWorkflow = jest.fn(
    async (
      _operation: string,
      _command: unknown,
      _key: unknown,
      _options: { adminContext: unknown; enqueueOptions?: { queuePartitionKey: string } },
    ) => ({ projectId: null, applied: false, userErrors: [] }),
  );
  const resolver = async (org: string, selected: string): Promise<ProjectMutationResolver> => {
    const ctx = {
      requestId: "test-request",
      requestTimestamp: 12345,
      adminContext: {
        organizationId: org,
        user: { id: "member", name: "Member" },
        sessionId: "session",
        grant: {
          id: randomUUID(),
          scopes: ["openid"],
          expiresAt: Date.now() + 60_000,
          expirySource: "session",
        },
        project: { id: selected, organizationId: org, ...identity },
        permissions: [
          ...permissions,
          { domain: `project:${selected}`, resource: "project.profile", action: "read" },
          { domain: `project:${selected}`, resource: "project.profile", action: "write" },
        ],
        isOrganizationOwner: false,
      },
      kernel: {
        getServices: () => ({ broker: { runWorkflow } }),
        applicationTokenValidation: { verifyWorkflowGrant: async () => true },
        repository: {
          txManager: { getConnection: () => ({ execute: async () => ({ rows: [] }) }) },
        },
        workflow: { instanceId: "test" },
      },
      loaders: { project: { clearAll: jest.fn() } },
    } as unknown as ServiceContext;
    return registry(ctx).projectMutation({});
  };
  const mutation = await resolver(organizationId, projectId);
  const target = {
    projectId: encodeGlobalIdByType(projectId, GlobalIdEntity.Project),
    commandKey: "remove",
  };
  await mutation.projectCreate({
    input: {
      ...identity,
      organizationId: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
    },
  });
  await mutation.projectDelete(target);
  await mutation.projectUpdate({ ...target, operations: { identity } });
  const otherOrg = randomUUID();
  const outsider = await resolver(otherOrg, randomUUID());
  await outsider.projectDelete(target);

  for (const [operation, input, key] of runWorkflow.mock.calls) {
    if (operation === "iam.projectDelete") {
      expect(key).toMatchObject({ source: "client", apiKeyId: "lifecycle" });
      expect(input).toMatchObject({
        authority: { kind: "tenant", subject: "member" },
        change: { kind: "delete", projectId },
      });
      continue;
    }
    expect(input).toMatchObject({
      userId: "member",
      requestId: "test-request",
      requestTimestamp: 12345,
    });
    expect(key).toMatchObject({ requestTimestamp: 12345 });
    expect(key).not.toHaveProperty("content.requestId");
    expect(key).not.toHaveProperty("content.requestTimestamp");
  }
  expect(runWorkflow.mock.calls[0]![1]).not.toHaveProperty("projectId");
  const [create, remove, update, foreign] = runWorkflow.mock.calls.map((call) => call[3]);
  for (const options of [remove, foreign]) {
    expect(options.adminContext).toBeUndefined();
  }
  expect(runWorkflow.mock.calls[1]![2]).not.toEqual(runWorkflow.mock.calls[3]![2]);
  expect(runWorkflow.mock.calls[3]![1]).toMatchObject({ change: { organizationId: otherOrg } });
  for (const options of [create]) {
    expect(parseResolvedAdminAccessContext(options.adminContext)).toMatchObject({
      project: null,
      permissions,
    });
  }
  expect(parseResolvedAdminAccessContext(update.adminContext).project?.id).toBe(projectId);
  expect(create.enqueueOptions).toBeUndefined();
  expect(update.enqueueOptions?.queuePartitionKey).toBe(`${organizationId}:project:${projectId}`);
  expect(remove.enqueueOptions).toEqual(update.enqueueOptions);
  expect(foreign.enqueueOptions?.queuePartitionKey).toBe(`${otherOrg}:project:${projectId}`);
});

it("SC-pc12 returns the created project only while its creator can still read it", async () => {
  const userId = "creator";
  const registry = createResolverRegistry<ServiceContext>()({
    projectMutation: ProjectMutationResolver,
    projectFromOrganization: class extends BaseType<{ id: string; organizationId: string }> {},
  });
  const org = { kind: "org" as const, organizationId };
  const readCurrent = jest.fn(async (_request: AuthorizationRead): Promise<ReadyAuthorization> => ({
    kind: "ready",
    snapshot: accessSnapshot(org, current, { users: [userId] }),
    invites: [],
  }));
  const member: Parameters<typeof accessSnapshot>[1] = {
    memberships: [{ organizationId, userId, membershipId: randomUUID() }],
    assignments: [{ scope: org, userId, assignmentId: randomUUID(), role: "admin" }],
  };
  let current = member;
  const ctx = {
    requestId: "test-request",
    requestTimestamp: 12345,
    adminContext: {
      organizationId,
      user: { id: userId, name: "Creator" },
      sessionId: "session",
      project: null,
      // The claims were issued before the membership ended and stay the same.
      permissions: ["read", "write", "admin"].map((action) => ({
        domain: "org",
        resource: "org.projects",
        action,
      })),
      isOrganizationOwner: false,
    },
    kernel: {
      getServices: () => ({
        broker: { runWorkflow: async () => ({ projectId, applied: true, userErrors: [] }) },
      }),
      repository: { authorization: { readCurrent } },
    },
    loaders: { project: { clearAll: jest.fn() } },
  } as unknown as ServiceContext;
  const create = async () =>
    (await registry(ctx).projectMutation({})).projectCreate({
      input: {
        name: "store",
        displayName: "Store",
        organizationId: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
      },
    });
  const created = await create();
  expect(created.userErrors).toEqual([]);
  expect(await created.project).toBeTruthy();
  current = { memberships: [], assignments: [] };
  await expect(create()).resolves.toEqual({ project: null, userErrors: [] });
});

it("SC-y8p2 SC-ou16 answers a foreign organization like a missing one", () => {
  const claims = {
    organizationId,
    user: { id: "member", name: "Member" },
    project: null,
  } as unknown as AdminContextClaims;
  expect(organizationContext(claims, organizationId)).toMatchObject({ organizationId });
  expect(() => organizationContext(claims, randomUUID())).toThrow(
    expect.objectContaining({
      errors: [{ code: "NOT_FOUND", message: "Organization not found", field: ["organizationId"] }],
    }),
  );
});

it("SC-ia2d uses the resolved project ID for a mixed-case notification sender", async () => {
  const applicationId = randomUUID();
  const repository = {
    application: {
      getByKeys: async () => [{ id: applicationId, organizationId, status: "active" }],
    },
    applicationAuthConfiguration: {
      findDeliveryProfile: async () => ({
        transportProfile: "notifications",
        senderIdentity: projectId.toUpperCase(),
      }),
    },
    project: { findIdentityById: async () => ({ id: projectId, organizationId }) },
  } as unknown as Repository;
  await expect(resolveNotificationsSender(repository, applicationId)).resolves.toEqual({
    applicationId,
    organizationId,
    projectId,
  });
});

it("SC-m7u4 resolves both UUID spellings inside and outside the organization", async () => {
  const subject = "member";
  const foreign = "018f8f6d-7980-7000-9000-000000000012";
  const scope = { kind: "project" as const, organizationId, projectId };
  const snapshot = accessSnapshot(
    scope,
    {
      memberships: [{ organizationId, userId: subject, membershipId: randomUUID() }],
      assignments: [{ scope, userId: subject, assignmentId: randomUUID(), role: "viewer" }],
    },
    { projects: [foreign], unavailable: [foreign] },
  );
  const readCurrent = jest.fn(async (_request: AuthorizationRead): Promise<ReadyAuthorization> => ({
    kind: "ready",
    snapshot,
    invites: [],
  }));
  const services = {
    repository: { authorization: { readCurrent } },
    logger: { error: jest.fn() },
  } as unknown as IamKernelServices;
  const check = { resource: "project.profile", action: "read" };
  const spellings = [
    domain,
    upper,
    `project:${foreign}`,
    `project:${foreign.toUpperCase()}`,
  ] as const;
  const decisions = await Promise.all(
    spellings.map((spelling) =>
      new AuthorizeScript(services).run({ ...check, subject, organizationId, domain: spelling }),
    ),
  );
  expect(decisions.map(({ allowed }) => allowed)).toEqual([true, true, false, false]);
  expect(readCurrent).toHaveBeenCalledTimes(4);
  readCurrent.mockClear();
  const request = { ...check, userId: subject };
  await expect(
    new BatchAuthorizeScript(services).run({
      organizationId,
      requests: [
        { ...request, domain: `project:${foreign.toUpperCase()}` },
        { ...request, domain: upper },
        { ...request, domain: "project:invalid" },
        { ...request, domain, action: "write" },
      ],
    }),
  ).resolves.toEqual({ results: [false, true, false, false] });
  expect(readCurrent).toHaveBeenCalledTimes(1);
  expect(readCurrent).toHaveBeenCalledWith({
    tenant: { kind: "organizationId", organizationId },
    pairs: [
      { userId: subject, domain: `project:${foreign}` },
      { userId: subject, domain },
      { userId: subject, domain },
    ],
  });
});

it("SC-m7u4 rechecks workflow selections locally without the original HTTP request", async () => {
  const subject = "member";
  const scope = { kind: "project" as const, organizationId, projectId };
  const snapshot = accessSnapshot(scope, {
    memberships: [{ organizationId, userId: subject, membershipId: randomUUID() }],
    ownerId: subject,
    assignments: [],
  });
  const readCurrent = jest.fn(async (_request: AuthorizationRead): Promise<ReadyAuthorization> => ({
    kind: "ready",
    snapshot,
    invites: [],
  }));
  const call = jest.fn();
  const context = {
    loaders: {},
    workflowAuthorization: tenantExecution(subject, organizationId, projectId).authorization,
    kernel: {
      getServices: () => ({ broker: { call }, repository: { authorization: { readCurrent } } }),
    },
  } as unknown as ServiceContext;
  const provider = new AuthProvider();
  const params = {
    subject,
    organizationId,
    domain: upper,
    resource: "project.profile",
    action: "read",
  } as const;
  await runWithContext(context, async () => {
    await expect(provider.authorize(params)).resolves.toBe(true);
    await expect(provider.authorize({ ...params, domain })).resolves.toBe(true);
    for (const change of [
      { subject: "other" },
      { subject: "" },
      { organizationId: randomUUID() },
      { domain: `project:${randomUUID()}` },
      { domain: domain.toUpperCase() },
      { domain: "project:*" },
    ]) {
      await expect(provider.authorize({ ...params, ...change } as typeof params)).resolves.toBe(
        false,
      );
    }
    expect(call).not.toHaveBeenCalled();
    expect(readCurrent).toHaveBeenCalledTimes(2);
    expect(readCurrent).toHaveBeenCalledWith(
      expect.objectContaining({ pairs: [{ userId: subject, domain }] }),
    );
  });
});

it.each(componentCases.contextualAuthorization)(
  "$scenarioId checks live IAM and the separately selected project (case $#)",
  async ({ actor, facts, operation, scope, expected }) => {
    const selected = facts.selectedProjectId;
    const unavailable = "projectStatus" in facts && facts.projectStatus === "pending";
    const snapshot = accessSnapshot(scope, facts, {
      projects: [selected],
      unavailable: unavailable ? [scope.projectId] : [],
    });
    const { userId } = actor;
    const { resource, action } = operation;
    const query = {
      organizationId: scope.organizationId,
      subject: userId,
      domain: `project:${scope.projectId}` as const,
      resource,
      action,
    };
    const readCurrent = async () => ({ kind: "ready", snapshot, invites: [] });
    const services = {
      repository: { authorization: { readCurrent } },
    } as unknown as IamKernelServices;
    const live = expected.outcome === "allowed";
    expect((await new AuthorizeScript(services).run(query)).allowed).toBe(live);
    expect(
      (
        await new BatchAuthorizeScript(services).run({
          organizationId: scope.organizationId,
          requests: [{ userId, domain: query.domain, resource, action }],
        })
      ).results,
    ).toEqual([live]);
    const policy = new AuthorizationPolicy(snapshot, snapshotRbacCatalog());
    const subject = policy.subject(userId)!;
    const adminContext = unavailable
      ? undefined
      : {
          user: { id: userId },
          organizationId: scope.organizationId,
          project: { id: selected, organizationId: scope.organizationId },
          permissions: await policy.permissionsFor(userId, selected),
          isOrganizationOwner: !!subject.membership?.isOwner,
        };
    expect(authorizeAdminContext(adminContext, query)).toBe(expected.contextAllowed);
    await runWithContext({ adminContext, loaders: {} } as unknown as ServiceContext, async () => {
      expect(await new AuthProvider().authorize(query)).toBe(expected.contextAllowed);
    });
  },
);
