import { randomUUID } from "node:crypto";
import { describe, expect, it, jest } from "@jest/globals";
import { Enforcer } from "casbin";
import { createRbacCatalog, type ResourceName } from "@zaytra/rbac";
import { AuthorizationPolicy } from "../authorization/AuthorizationPolicy.js";
import { restoreSnapshot } from "../authorization/authorizationSnapshot.js";
import { domainOf } from "../authorization/accessScope.js";
import { createEvaluator } from "../casbin/CasbinEvaluator.js";
import { authorize } from "../services/authorize.js";
import { accessSnapshot } from "./support/accessSnapshot.js";
import { componentCases } from "./support/accessCases.js";

const catalog = createRbacCatalog();
const { actor, scope, facts } = componentCases.hierarchy[4]!;
const { organizationId, projectId } = scope;
const org = { kind: "org", organizationId } as const;
const { userId } = actor;
const q = { ...scope, projectId: randomUUID() };
const check = { userId, request: { scope, resource: "project.profile", action: "read" } } as const;

describe("IAM authorization projection", () => {
  it.each(componentCases.hierarchy)(
    "SC-7ygn evaluates $operation.action alone, in a batch and on a rebuilt model (case $#)",
    async ({ actor, scope, facts, operation, expected }) => {
      const snapshot = accessSnapshot(scope, facts);
      const input = {
        userId: actor.userId,
        request: { scope, resource: operation.resource, action: operation.action },
      };
      const allowed = expected.outcome === "allowed";
      for (let i = 0; i < 2; i++) {
        const evaluator = await createEvaluator(snapshot, catalog);
        expect(Object.keys(evaluator).sort()).toEqual(["allows", "allowsMany"]);
        expect(await evaluator.allows(input)).toBe(allowed);
        expect(await evaluator.allowsMany([input, input])).toEqual([allowed, allowed]);
      }
    },
  );

  it.each(componentCases.grantAdmission)(
    "$scenarioId distinguishes membership from project management in $scope.kind",
    async ({ actor, facts, scope, expected }) => {
      const policy = new AuthorizationPolicy(accessSnapshot(scope, facts), catalog);
      const checks = (["org.members", "org.projects"] as const).map((resource) => ({
        userId: actor.userId,
        request: { scope: org, resource, action: "write" as const },
      }));
      expect(await policy.allowsMany(checks)).toEqual(
        expected.outcome === "applied" ? [true, false] : [false, true],
      );
    },
  );

  it.each([undefined, "viewer", "admin"] as const)(
    "SC-rb16 projects explicit grants alongside direct %s",
    async (role) => {
      const assignments = facts.assignments.filter(
        (row) => row.scope.kind === "org" && row.userId !== userId,
      );
      const snapshot = accessSnapshot(
        scope,
        {
          memberships: facts.memberships,
          assignments: [
            ...assignments,
            { scope: org, userId, role: "admin", assignmentId: randomUUID() },
            ...(role ? [{ scope, userId, role, assignmentId: randomUUID() }] : []),
          ],
        },
        { projects: [q.projectId] },
      );
      const policy = new AuthorizationPolicy(snapshot, catalog);
      const checks = [scope, q].flatMap(
        (scope) =>
          [
            { userId, request: { scope, resource: "project.profile", action: "write" } },
            { userId, request: { scope, resource: "project.data", action: "admin" } },
          ] as const,
      );
      expect(await policy.allowsMany(checks)).toEqual([true, role === "admin", true, false]);
      const permissions = await policy.permissionsFor(userId, projectId);
      expect(permissions.filter((p) => p.domain === "org")).toHaveLength(41);
      if (role !== "admin") {
        expect(permissions).toHaveLength(53);
      }
      expect(permissions.some((p) => p.domain === domainOf(q))).toBe(false);
    },
  );

  it("isolates equal role names, skips a disabled pair, and never reattaches a recreated role", async () => {
    const snapshot = accessSnapshot(scope, {
      memberships: facts.memberships,
      assignments: [scope, q].map((scope) => ({
        scope,
        userId,
        assignmentId: randomUUID(),
        role: "operator",
      })),
      customRoles: [
        {
          scope,
          roleId: randomUUID(),
          name: "operator",
          permissions: [
            { resource: "project.data", action: "read" },
            { resource: "project.grant-reports", action: "read" },
          ],
        },
        {
          scope: q,
          roleId: randomUUID(),
          name: "operator",
          permissions: [{ resource: "project.apps", action: "admin" }],
        },
      ],
    });
    const policy = new AuthorizationPolicy(snapshot, catalog);
    expect(policy.disabledGrantCount).toBe(1);
    expect(
      await policy.allowsMany(
        [scope, q].flatMap((scope) =>
          ["project.data", "project.apps", "project.grant-reports"].map((resource) => ({
            userId,
            request: { scope, resource: resource as ResourceName, action: "read" as const },
          })),
        ),
      ),
    ).toEqual([true, false, false, false, true, false]);
    const roles = snapshot.roles.map((r) => ({ ...r, roleId: randomUUID() }));
    expect(() => restoreSnapshot({ ...snapshot, roles })).toThrow();
    expect(() => restoreSnapshot({ ...snapshot, roles: [] })).toThrow();
    expect(() =>
      restoreSnapshot({ ...snapshot, assignments: [{ ...snapshot.assignments[0], scope: q }] }),
    ).toThrow();
  });

  it("checks coverage and recursively freezes copies after a JSON round trip", async () => {
    const snapshot = accessSnapshot(scope, facts);
    const raw = JSON.parse(JSON.stringify(snapshot));
    const restored = restoreSnapshot(raw);
    expect(restored).toEqual(snapshot);
    raw.coverage.pairs[0].scope.organizationId = randomUUID();
    expect(() => restoreSnapshot(raw)).toThrow();
    expect(Object.isFrozen(restored.coverage.pairs[0]?.scope)).toBe(true);
    const custom = restored.roles.find((r) => !r.isSystem)!;
    expect(Object.isFrozen(custom.permissions[0])).toBe(true);
    expect(() => Object.assign(custom.permissions[0]!, { action: "admin" })).toThrow();
    const policy = new AuthorizationPolicy(restored, catalog);
    await expect(policy.allows({ ...check, userId: "not-requested" })).rejects.toThrow(/coverage/);
    await expect(
      policy.allows({ userId, request: { ...check.request, scope: q } }),
    ).rejects.toThrow(/coverage/);
    expect(() => policy.role({ kind: "id", organizationId, roleId: custom.roleId })).toThrow(
      /coverage/,
    );
    expect(() =>
      restoreSnapshot({ ...restored, coverage: { ...restored.coverage, includeOrgAdmins: true } }),
    ).toThrow();
    const roles = restored.roles.map((role) =>
      role.isSystem ? { ...role, name: "unknown" } : role,
    );
    expect(() => new AuthorizationPolicy({ ...restored, roles }, catalog)).toThrow(/system role/);
  });

  it("retains positions and avoids all reads for a semantically invalid batch", async () => {
    const snapshot = accessSnapshot(scope, facts, { projects: [q.projectId] });
    const readCurrent = jest.fn(async () => ({ kind: "ready" as const, snapshot, invites: [] }));
    const item = { userId, domain: domainOf(scope), action: "read", resource: "project.profile" };
    const invalid = [
      { ...item, domain: "" },
      { ...item, domain: item.domain.toUpperCase() },
      { ...item, resource: "org.members" },
      { ...item, resource: "project.*" },
    ];
    expect(await authorize({ readCurrent }, { organizationId }, invalid)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(readCurrent).not.toHaveBeenCalled();
    expect(
      await authorize({ readCurrent }, { organizationId }, [
        item,
        { ...item, domain: domainOf(q) },
        invalid[2]!,
        { ...item, domain: `project:${projectId.toUpperCase()}` },
        item,
      ]),
    ).toEqual([true, false, false, true, true]);
    expect(readCurrent).toHaveBeenCalledTimes(1);
  });

  it.each([
    "addPolicies",
    "addGroupingPolicies",
    "addNamedGroupingPolicies",
    "batchEnforce",
  ] as const)("SC-svb8 rejects the entire result on a partial %s", async (method) => {
    const stub = jest.spyOn(Enforcer.prototype, method);
    try {
      stub.mockResolvedValueOnce((method === "batchEnforce" ? [] : false) as never);
      const policy = new AuthorizationPolicy(accessSnapshot(scope, facts), catalog);
      await expect(policy.allowsMany([check, check])).rejects.toThrow();
    } finally {
      stub.mockRestore();
    }
  });
});
