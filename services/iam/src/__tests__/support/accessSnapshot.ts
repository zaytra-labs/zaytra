import { randomUUID } from "node:crypto";
import { domainOf, type AccessScope } from "../../authorization/accessScope.js";
import { restoreSnapshot, type RoleFact } from "../../authorization/authorizationSnapshot.js";
import type { AccessCase } from "./accessCases.js";

/** Adapt L0 examples to relational facts without using the permission evaluator. */
export function accessSnapshot(
  scope: AccessScope,
  facts: AccessCase["facts"],
  options: {
    users?: readonly string[];
    projects?: readonly string[];
    unavailable?: readonly string[];
  } = {},
) {
  const { organizationId } = scope;
  const org = { kind: "org", organizationId } as const;
  const members = facts.memberships?.filter((m) => m.organizationId === organizationId) ?? [];
  const users = [...new Set([...members.map((m) => m.userId), ...(options.users ?? [])])];
  const projects = new Set([
    ...(options.projects ?? []),
    ...(scope.kind === "project" ? [scope.projectId] : []),
  ]);
  const roles = new Map<string, RoleFact>();
  const assignments = (facts.assignments ?? []).flatMap((row) => {
    if (
      row.scope.organizationId !== organizationId ||
      !members.some((m) => m.userId === row.userId)
    ) {
      return [];
    }
    if (row.scope.kind === "project") {
      projects.add(row.scope.projectId);
    }
    const domain = domainOf(row.scope);
    const custom = facts.customRoles?.find(
      (r) =>
        r.scope.organizationId === organizationId &&
        r.name === row.role &&
        domainOf(r.scope) === domain,
    );
    const key = `${domain}:${row.role}`;
    const role =
      roles.get(key) ??
      (custom
        ? { ...custom, isSystem: false as const }
        : { scope: row.scope, roleId: randomUUID(), name: row.role, isSystem: true as const });
    roles.set(key, role);
    return [
      { userId: row.userId, assignmentId: row.assignmentId, scope: row.scope, roleId: role.roleId },
    ];
  });
  const scopes = [
    org,
    ...[...projects].map((projectId) => ({ kind: "project" as const, organizationId, projectId })),
  ];
  return restoreSnapshot({
    organizationId,
    coverage: {
      userIds: users,
      pairs: users.flatMap((userId) => scopes.map((scope) => ({ userId, scope }))),
      roleSelectors: [],
      includeOrgAdmins: false,
    },
    projects: [...projects]
      .filter((id) => !options.unavailable?.includes(id))
      .map((id) => ({
        id,
        organizationId,
        name: "demo",
        displayName: "Demo",
        status: "inactive",
      })),
    subjects: users.map((userId) => {
      const member = members.find((m) => m.userId === userId);
      return {
        userId,
        membership: member ? { ...member, isOwner: userId === facts.ownerId } : null,
      };
    }),
    roles: [...roles.values()],
    assignments,
  });
}
