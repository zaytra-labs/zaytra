import { snapshotRbacCatalog } from "@zaytra/rbac";
import type {
  AuthorizationRead,
  ReadyAuthorization,
} from "../authorization/authorizationSnapshot.js";
import { accessSnapshot } from "./support/accessSnapshot.js";
import { expect, it, jest } from "@jest/globals";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findResource } from "@zaytra/rbac";
import { buildIdempotencyKey, type IdempotencyContext } from "@zaytra/service-runtime";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import {
  OrganizationMemberOperationAction,
  OrganizationRoleOperationAction,
  type OrganizationMemberOperationInput,
} from "../api/graphql-admin/generated/types.js";
import type { ServiceContext } from "../context/types.js";
import { OrganizationMutationResolver } from "../resolvers/admin/OrganizationMutationResolver.js";
import { domainOf } from "../authorization/accessScope.js";
import { systemRolePermissions } from "../casbin/systemRoleGrants.js";
import type { IamKernelServices } from "../kernel/types.js";
import { AuthorizeScript } from "../scripts/organization/AuthorizeScript.js";
import { BatchAuthorizeScript } from "../scripts/organization/BatchAuthorizeScript.js";
import { accessCases, componentCases, contractOnlyCases } from "./support/accessCases.js";
import { delegationPolicy } from "./support/delegationPolicy.js";

const componentCount = accessCases.length - contractOnlyCases.length;

it(`checks the matrix and scenario links for ${componentCount} component inputs and ${contractOnlyCases.length} contract-only examples`, () => {
  const root = fileURLToPath(new URL("../../../../specs/canonical/services/iam/", import.meta.url));
  const specs = readdirSync(root)
    .filter((name) => name.endsWith(".md"))
    .map((name) => readFileSync(join(root, name), "utf8"))
    .join("\n");
  const scenarios = new Set([...specs.matchAll(/^#### (SC-\w{4}) /gm)].map((match) => match[1]));
  const examples = new Set<string>();
  for (const example of accessCases) {
    expect(new Set(Object.keys(example))).toEqual(
      new Set(["actor", "expected", "facts", "operation", "scenarioId", "scope", "target"]),
    );
    expect(scenarios).toContain(example.scenarioId);
    examples.add(example.operation.kind + "/" + example.scenarioId);
  }
  const matrix = readFileSync(join(root, "contract-rbac.md"), "utf8");
  const rows = [...matrix.matchAll(/^\|\s*`(\w+)`.*?\|\s*(SC-\w{4})\s*\|$/gm)];
  expect(rows).toHaveLength(18);
  for (const [, operation, scenario] of rows) {
    expect(examples).toContain(operation + "/" + scenario);
  }
});

it("derives the registry domain from the verified scope", () => {
  const organizationId = "018F8F6D-7980-7000-9000-000000000001";
  const projectId = "018F8F6D-7980-7000-9000-000000000002";
  expect(domainOf({ kind: "org", organizationId })).toBe("org");
  expect(domainOf({ kind: "project", organizationId, projectId })).toBe(
    "project:018f8f6d-7980-7000-9000-000000000002",
  );
});

it.each(componentCases.foreignProject)(
  "SC-x9bv denies missing and foreign projects identically before checking exceptions",
  async ({ actor, scope, operation, facts, expected }) => {
    const { organizationId, projectId } = scope;
    const [foreign] = facts.projects;
    expect(foreign.projectId).toBe(projectId);
    expect(foreign.organizationId).not.toBe(organizationId);
    const missingId = "018f8f6d-7980-7000-9000-000000000099";
    const snapshot = accessSnapshot(scope, facts, {
      users: [actor.userId],
      projects: [missingId],
      unavailable: [missingId, projectId],
    });
    const readCurrent = jest.fn(
      async (_request: AuthorizationRead): Promise<ReadyAuthorization> => ({
        kind: "ready",
        snapshot,
        invites: [],
      }),
    );
    const services = {
      repository: { authorization: { readCurrent } },
      logger: { error: jest.fn() },
    } as unknown as IamKernelServices;
    const input = {
      domain: domainOf(scope),
      resource: operation.resource,
      action: operation.action,
    };
    const missing = { ...input, domain: domainOf({ ...scope, projectId: missingId }) };
    const decision = await new AuthorizeScript(services).run({
      ...input,
      organizationId,
      subject: actor.userId,
    });
    await expect(
      new AuthorizeScript(services).run({ ...missing, organizationId, subject: actor.userId }),
    ).resolves.toEqual(decision);
    expect(decision.allowed ? "allowed" : "denied").toBe(expected.outcome);
    expect(decision.deniedReason).toBeTruthy();
    expect(decision.deniedReason).not.toContain(foreign.organizationId);
    expect(decision.deniedReason).not.toContain(projectId);
    await expect(
      new BatchAuthorizeScript(services).run({
        organizationId,
        requests: [
          { ...input, userId: actor.userId },
          { ...missing, userId: actor.userId },
        ],
      }),
    ).resolves.toEqual({ results: [false, false] });
    expect(readCurrent).toHaveBeenCalledTimes(3);
    expect(readCurrent).toHaveBeenLastCalledWith({
      tenant: { kind: "organizationId", organizationId },
      pairs: [input, missing].map(({ domain }) => ({ userId: actor.userId, domain })),
    });
  },
);

it.each(componentCases.grantDelegation)(
  "$scenarioId evaluates delegation of $operation.role in the target domain",
  async ({ actor, scope, operation, facts, expected }) => {
    const domain = domainOf(scope);
    const permissions = systemRolePermissions(snapshotRbacCatalog(), domain, operation.role);
    expect(permissions.length).toBeGreaterThan(0);
    const errors = await delegationPolicy(facts).validate({
      subject: actor.userId,
      organizationId: scope.organizationId,
      domain,
      permissions,
      requirePermissions: true,
      fieldPrefix: ["role"],
    });
    if (expected.outcome === "denied") {
      expect(errors[0]?.code).toBe(expected.error);
    } else {
      expect(errors).toEqual([]);
    }
  },
);

it("does not substitute a different tenant or another user's membership for the initiator", async () => {
  const { actor, scope, facts, operation } = componentCases.grantDelegation[0];
  const [foreign] = componentCases.foreignProject[0].facts.projects;
  const memberships = facts.memberships.map((member) =>
    member.userId === actor.userId ? { ...member, organizationId: foreign.organizationId } : member,
  );
  const domain = domainOf(scope);
  const errors = await delegationPolicy({ ...facts, memberships }).validate({
    subject: actor.userId,
    organizationId: scope.organizationId,
    domain,
    permissions: systemRolePermissions(snapshotRbacCatalog(), domain, operation.role),
    requirePermissions: true,
    fieldPrefix: ["role"],
  });
  expect(errors[0]?.code).toBe("FORBIDDEN");
});

it.each(componentCases.roleDelegation)(
  "$scenarioId delegates profile writes but rejects data administration with the base registry (case $#)",
  async ({ actor, scope, facts, operation, expected }) => {
    expect(
      findResource(componentCases.contributedDelegation[0].facts.extraOrgAdminGrants[0].resource),
    ).toBeUndefined();
    const errors = await delegationPolicy(facts).validate({
      subject: actor.userId,
      organizationId: scope.organizationId,
      domain: domainOf(scope),
      permissions: operation.permissions,
      requirePermissions: true,
      fieldPrefix: ["permissions"],
    });
    expect(errors).toEqual([
      expect.objectContaining({ code: expected.error, field: expected.errorPath }),
    ]);
  },
);

const changeRoleInput = ({
  userId,
  domain,
  role,
}: {
  userId: string;
  domain: string;
  role: string;
}) => ({
  action: OrganizationMemberOperationAction.ChangeRole,
  changeRole: { userId: encodeGlobalIdByType(userId, GlobalIdEntity.User), domain, role },
});

it("rejects malformed organization fields and member operations before workflow admission", async () => {
  const registry = createResolverRegistry<ServiceContext>()({
    organizationMutation: OrganizationMutationResolver,
  });
  const runWorkflow = jest.fn();
  const organizationId = componentCases.commandIdentity[0]!.scope.organizationId;
  const context = {
    adminContext: { user: { id: "actor" }, organizationId },
    kernel: { getServices: () => ({ broker: { runWorkflow } }) },
  } as unknown as ServiceContext;
  const resolver: OrganizationMutationResolver = await registry(context).organizationMutation({});
  const invite = { email: "user@example.test", roles: [] };
  const result = await resolver.organizationUpdate({
    organizationId: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
    operations: {
      members: [
        {
          action: OrganizationMemberOperationAction.Remove,
          remove: { userId: encodeGlobalIdByType("target", GlobalIdEntity.User) },
          invite,
        },
        { action: OrganizationMemberOperationAction.Invite, invite },
      ],
    },
  });
  expect(result.userErrors).toMatchObject([
    { code: "INVALID_INPUT", field: ["operations", "members", "0"] },
    { code: "INVALID_INPUT", field: ["operations", "members", "1", "invite", "roles"] },
  ]);
  const invalidFields = await resolver.organizationUpdate({
    organizationId: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
    operations: { fields: { name: "Bad Slug", logoId: "invalid" } },
  });
  expect(invalidFields.userErrors).toMatchObject([
    { code: "INVALID_ID", field: ["operations", "fields", "logoId"] },
    { code: "INVALID_INPUT", field: ["operations", "fields", "name"] },
  ]);
  const roleId = encodeGlobalIdByType(organizationId, GlobalIdEntity.Role);
  const invalidRoles = await resolver.organizationUpdate({
    organizationId: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
    operations: {
      roles: [
        { action: OrganizationRoleOperationAction.Create },
        {
          action: OrganizationRoleOperationAction.Update,
          update: { roleId, operations: { displayName: "Updated" } },
          delete: { roleId },
        },
        {
          action: OrganizationRoleOperationAction.Delete,
          delete: { roleId: encodeGlobalIdByType(organizationId, GlobalIdEntity.User) },
        },
      ],
    },
  });
  expect(invalidRoles.userErrors).toMatchObject([
    { code: "INVALID_INPUT", field: ["operations", "roles", "0"] },
    { code: "INVALID_INPUT", field: ["operations", "roles", "1"] },
    { code: "INVALID_ID", field: ["operations", "roles", "2", "delete", "roleId"] },
  ]);
  expect(runWorkflow).not.toHaveBeenCalled();
});

it.each(componentCases.commandIdentity)(
  "$scenarioId derives the command key from the actor, organization and ordered member operations",
  async ({ actor, scope, facts, operation, expected }) => {
    const registry = createResolverRegistry<ServiceContext>()({
      organizationMutation: OrganizationMutationResolver,
    });
    let nextRequest = 0;
    const submit = async (
      userId: string,
      members: OrganizationMemberOperationInput[],
      selected?: string,
      organizationId: string = scope.organizationId,
    ) => {
      const calls: IdempotencyContext[] = [];
      const broker = {
        runWorkflow: async (_name: string, _input: unknown, key: IdempotencyContext) => {
          calls.push(key);
          return { organization: null, operationResults: [], userErrors: [] };
        },
      };
      const context = {
        adminContext: {
          user: { id: userId },
          organizationId,
          project: selected ? { id: selected, organizationId } : null,
          permissions: [],
        },
        requestId: "request-" + nextRequest++,
        requestTimestamp: facts.delivery.atMs,
        kernel: { getServices: () => ({ broker }) },
      } as unknown as ServiceContext;
      const resolver: OrganizationMutationResolver = await registry(context).organizationMutation(
        {},
      );
      await resolver.organizationUpdate({
        organizationId: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
        operations: { members },
      });
      expect(calls).toHaveLength(1);
      const key = calls[0]!;
      expect(key).toMatchObject({
        source: "time-window",
        actorId: userId,
        organizationId,
        resourceId: organizationId,
        operation: "organizationUpdate",
        windowMs: expected.windowMs,
      });
      return { id: buildIdempotencyKey("iam.organizationUpdate", key), key };
    };
    const [first, second] = operation.members;
    const commands = operation.members.map(changeRoleInput);
    const original = await submit(actor.userId, commands);
    expect(original.key).toHaveProperty("content", {
      operations: [
        { type: "memberRoleChange", userId: first.userId, domain: first.domain, role: first.role },
        {
          type: "memberRoleChange",
          userId: second.userId,
          domain: second.domain,
          role: second.role,
        },
      ],
    });
    expect((await submit(actor.userId, commands)).id).toBe(original.id);
    expect((await submit(actor.userId, commands, facts.selectedProjectId)).id).toBe(original.id);
    const otherAdmin = facts.assignments.find(
      (entry) => entry.role === "admin" && entry.userId !== actor.userId,
    )!;
    const otherOrganization = componentCases.foreignProject[0].facts.projects[0].organizationId;
    const removal = {
      action: OrganizationMemberOperationAction.RemoveAccess,
      removeAccess: {
        userId: encodeGlobalIdByType(first.userId, GlobalIdEntity.User),
        domain: first.domain,
      },
    };
    const variants = [
      [changeRoleInput(second), changeRoleInput(first)],
      [changeRoleInput({ ...first, userId: otherAdmin.userId }), changeRoleInput(second)],
      [changeRoleInput({ ...first, domain: "org" }), changeRoleInput(second)],
      [changeRoleInput({ ...first, role: "admin" }), changeRoleInput(second)],
      [removal, changeRoleInput(second)],
    ];
    const different = await Promise.all([
      submit(otherAdmin.userId, commands),
      submit(actor.userId, commands, undefined, otherOrganization),
      ...variants.map((members) => submit(actor.userId, members)),
    ]);
    expect(different.map(({ id }) => id)).not.toContain(original.id);
  },
);

it.each(componentCases.grantInput)(
  "$scenarioId binds GRANT_ACCESS to its own normalized position and idempotency key",
  async ({ scope, actor, operation, target }) => {
    const registry = createResolverRegistry<ServiceContext>()({
      organizationMutation: OrganizationMutationResolver,
    });
    const runWorkflow = jest.fn(
      async (_name: string, _input: unknown, _key: IdempotencyContext) => ({
        organization: null,
        operationResults: [],
        userErrors: [],
      }),
    );
    const organizationId = scope.organizationId;
    const context = {
      adminContext: { user: { id: actor.userId }, organizationId },
      requestId: "grant-input",
      requestTimestamp: 1000,
      kernel: { getServices: () => ({ broker: { runWorkflow } }) },
    } as unknown as ServiceContext;
    const resolver: OrganizationMutationResolver = await registry(context).organizationMutation({});
    const grantAccess = {
      userId: encodeGlobalIdByType(target, GlobalIdEntity.User),
      domain: domainOf(scope),
      role: operation.role,
    };
    const input = {
      organizationId: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
      operations: {
        members: [{ action: OrganizationMemberOperationAction.GrantAccess, grantAccess }],
      },
    };
    expect((await resolver.organizationUpdate(input)).userErrors).toEqual([]);
    const command = {
      organizationId,
      userId: target,
      domain: grantAccess.domain,
      role: operation.role,
    };
    expect(runWorkflow.mock.calls[0]![1]).toMatchObject({
      operations: [
        {
          type: "memberAccessGrant",
          fieldPath: ["operations", "members", "0", "grantAccess"],
          command,
        },
      ],
    });
    expect(runWorkflow.mock.calls[0]![2]).toMatchObject({
      content: {
        operations: [
          {
            type: "memberAccessGrant",
            userId: target,
            domain: grantAccess.domain,
            role: operation.role,
          },
        ],
      },
    });
    for (const domain of [
      grantAccess.domain.toUpperCase(),
      `project:${scope.projectId.toUpperCase()}`,
    ]) {
      const bad = await resolver.organizationUpdate({
        ...input,
        operations: {
          members: [
            {
              action: OrganizationMemberOperationAction.GrantAccess,
              grantAccess: { ...grantAccess, domain },
            },
          ],
        },
      });
      expect(bad.userErrors[0]).toMatchObject({
        field: ["operations", "members", "0", "grantAccess", "domain"],
      });
    }
    expect(runWorkflow).toHaveBeenCalledTimes(1);
  },
);
