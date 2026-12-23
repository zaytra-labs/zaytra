import { z } from "zod";
import { Actions, type RbacGrant } from "@zaytra/rbac";
import {
  domainOf,
  type AccessScope,
  type AssignmentRef,
  type MembershipRef,
  type RoleRef,
} from "./accessScope.js";

export type TenantSelector =
  | Readonly<{ kind: "organizationId"; organizationId: string; organizationName?: string }>
  | Readonly<{ kind: "organizationName"; organizationName: string }>
  | Readonly<{
      kind: "projectName";
      projectName: string;
      organizationId?: string;
      projectId?: string;
    }>;

export type RoleSelector =
  | Readonly<{ kind: "id"; organizationId: string; roleId: string }>
  | Readonly<{ kind: "name"; scope: AccessScope; name: string }>;

export type AuthorizationRead = Readonly<{
  tenant: TenantSelector;
  /** Include the actor in org and in the domains resolved by name or role ID. */
  actorId?: string;
  pairs?: readonly Readonly<{ userId: string; domain: string }>[];
  roles?: readonly RoleSelector[];
  invites?: readonly Readonly<{ position: number; email: string; domains: readonly string[] }>[];
  includeOrgAdmins?: boolean;
  includeProfile?: boolean;
}>;

export type ReadCoverage = Readonly<{
  userIds: readonly string[];
  pairs: readonly Readonly<{ userId: string; scope: AccessScope }>[];
  roleSelectors: readonly RoleSelector[];
  includeOrgAdmins: boolean;
  projectIds?: readonly string[];
}>;

export type ReadyProject = Readonly<{
  id: string;
  organizationId: string;
  name: string;
  displayName: string;
  status: "active" | "inactive";
}>;

export type SubjectFact = Readonly<{
  userId: string;
  membership: (MembershipRef & { readonly isOwner: boolean }) | null;
}>;

export type RoleFact = RoleRef &
  Readonly<{ name: string }> &
  (Readonly<{ isSystem: true }> | Readonly<{ isSystem: false; permissions: readonly RbacGrant[] }>);

export type AssignmentFact = AssignmentRef & Readonly<{ roleId: string }>;
export type OrganizationProfile = Readonly<{
  name: string;
  displayName: string;
  logoId: string | null;
}>;

export type AuthorizationSnapshot = Readonly<{
  organizationId: string;
  coverage: ReadCoverage;
  projects: readonly ReadyProject[];
  subjects: readonly SubjectFact[];
  roles: readonly RoleFact[];
  assignments: readonly AssignmentFact[];
  orgAdminIds?: readonly string[];
  profile?: OrganizationProfile;
}>;

export type InviteMatch = Readonly<{ position: number; userId: string | null }>;
export type ReadyAuthorization = Readonly<{
  kind: "ready";
  snapshot: AuthorizationSnapshot;
  invites: readonly InviteMatch[];
}>;
export type ReadResult = { readonly kind: "unavailable" } | ReadyAuthorization;

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const text = z.string().min(1);
const scope = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("org"), organizationId: id }),
  z.strictObject({ kind: z.literal("project"), organizationId: id, projectId: id }),
]);
const role = { scope, roleId: id, name: text };
const snapshotSchema = z.strictObject({
  organizationId: id,
  coverage: z.strictObject({
    userIds: z.array(text),
    pairs: z.array(z.strictObject({ userId: text, scope })),
    roleSelectors: z.array(
      z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("name"), scope, name: text }),
        z.strictObject({ kind: z.literal("id"), organizationId: id, roleId: id }),
      ]),
    ),
    includeOrgAdmins: z.boolean(),
    projectIds: z.array(id).optional(),
  }),
  projects: z.array(
    z.strictObject({
      id,
      organizationId: id,
      name: text,
      displayName: text,
      status: z.enum(["active", "inactive"]),
    }),
  ),
  subjects: z.array(
    z.strictObject({
      userId: text,
      membership: z
        .strictObject({
          membershipId: id,
          organizationId: id,
          userId: text,
          isOwner: z.boolean(),
        })
        .nullable(),
    }),
  ),
  roles: z.array(
    z.discriminatedUnion("isSystem", [
      z.strictObject({ ...role, isSystem: z.literal(true) }),
      z.strictObject({
        ...role,
        isSystem: z.literal(false),
        permissions: z.array(z.strictObject({ resource: text, action: z.enum(Actions) })),
      }),
    ]),
  ),
  assignments: z.array(z.strictObject({ userId: text, scope, assignmentId: id, roleId: id })),
  orgAdminIds: z.array(text).optional(),
  profile: z.strictObject({ name: text, displayName: text, logoId: text.nullable() }).optional(),
});

export function freezeFacts<T>(copy: T): T {
  if (copy && typeof copy === "object" && !Object.isFrozen(copy)) {
    for (const child of Object.values(copy)) {
      freezeFacts(child);
    }
    Object.freeze(copy);
  }
  return copy;
}

export function pairKey(userId: string, domain: string): string {
  return JSON.stringify([userId, domain]);
}

function requireFact(valid: unknown): asserts valid {
  if (!valid) {
    throw new Error("Inconsistent IAM authorization snapshot");
  }
}

/** Normalize selector IDs once per lookup. Role names and opaque user IDs remain exact. */
export function readRoleSelector(selector: RoleSelector): RoleSelector {
  if (selector.kind === "id") {
    return {
      kind: "id",
      organizationId: selector.organizationId.toLowerCase(),
      roleId: selector.roleId.toLowerCase(),
    };
  }
  const { scope } = selector;
  const organizationId = scope.organizationId.toLowerCase();
  return {
    kind: "name",
    name: selector.name,
    scope:
      scope.kind === "org"
        ? { kind: "org", organizationId }
        : { kind: "project", organizationId, projectId: scope.projectId.toLowerCase() },
  };
}

export function selectorKey(selector: RoleSelector) {
  return selector.kind === "id"
    ? JSON.stringify([selector.organizationId, selector.roleId])
    : JSON.stringify([selector.scope.organizationId, domainOf(selector.scope), selector.name]);
}

/** Decode both database and serialized values into a new, deeply immutable object graph. */
export function restoreSnapshot(value: unknown): AuthorizationSnapshot {
  const snapshot = snapshotSchema.parse(value);
  const { organizationId, coverage, projects, roles, subjects, assignments, orgAdminIds } =
    snapshot;
  const users = new Set(coverage.userIds);
  const pairs = new Set<string>();
  const projectIds = new Set<string>();
  const scopeCovered = (s: AccessScope) =>
    s.organizationId === organizationId && (s.kind === "org" || projectIds.has(s.projectId));
  const requestedProjects = new Set(coverage.projectIds);
  for (const pair of coverage.pairs) {
    requireFact(pair.scope.organizationId === organizationId && users.has(pair.userId));
    pairs.add(pairKey(pair.userId, domainOf(pair.scope)));
    if (pair.scope.kind === "project") {
      requestedProjects.add(pair.scope.projectId);
    }
  }
  requireFact(users.size === coverage.userIds.length && pairs.size === coverage.pairs.length);
  for (const user of users) {
    requireFact(pairs.has(pairKey(user, "org")));
  }
  const selectors = new Set(coverage.roleSelectors.map(selectorKey));
  for (const selector of coverage.roleSelectors) {
    if (selector.kind === "id") {
      requireFact(selector.organizationId === organizationId);
    } else {
      requireFact(selector.scope.organizationId === organizationId);
      if (selector.scope.kind === "project") {
        requestedProjects.add(selector.scope.projectId);
      }
    }
  }
  for (const r of roles) {
    if (
      r.scope.kind === "project" &&
      selectors.has(selectorKey({ kind: "id", organizationId, roleId: r.roleId }))
    ) {
      requestedProjects.add(r.scope.projectId);
    }
  }
  for (const project of projects) {
    requireFact(project.organizationId === organizationId && requestedProjects.has(project.id));
    projectIds.add(project.id);
  }
  requireFact(projectIds.size === projects.length);
  const members = new Set<string>();
  const membershipIds = new Set<string>();
  for (const { userId, membership } of subjects) {
    requireFact(users.has(userId));
    if (membership) {
      requireFact(membership.organizationId === organizationId && membership.userId === userId);
      members.add(userId);
      membershipIds.add(membership.membershipId);
    }
  }
  requireFact(
    new Set(subjects.map((s) => s.userId)).size === subjects.length &&
      members.size === membershipIds.size &&
      subjects.filter((s) => s.membership?.isOwner).length <= 1,
  );
  const byId = new Map(roles.map((r) => [r.roleId, r]));
  requireFact(byId.size === roles.length);
  const assigned = new Set<string>();
  const assignedRoles = new Set<string>();
  const admins = new Set(orgAdminIds);
  requireFact(
    coverage.includeOrgAdmins === (orgAdminIds !== undefined) &&
      admins.size === (orgAdminIds?.length ?? 0),
  );
  const requestedAdmins = new Set<string>();
  for (const assignment of assignments) {
    const domain = domainOf(assignment.scope);
    const key = pairKey(assignment.userId, domain);
    const target = byId.get(assignment.roleId);
    requireFact(
      members.has(assignment.userId) &&
        scopeCovered(assignment.scope) &&
        pairs.has(key) &&
        !assigned.has(key) &&
        target &&
        domainOf(target.scope) === domain,
    );
    assigned.add(key);
    assignedRoles.add(assignment.roleId);
    if (domain === "org" && target.isSystem && target.name === "admin") {
      requestedAdmins.add(assignment.userId);
    }
  }
  if (orgAdminIds) {
    for (const userId of users) {
      requireFact(admins.has(userId) === requestedAdmins.has(userId));
    }
  }
  requireFact(new Set(assignments.map((a) => a.assignmentId)).size === assignments.length);
  const names = new Set<string>();
  for (const r of roles) {
    const nameKey = selectorKey({ kind: "name", scope: r.scope, name: r.name });
    requireFact(
      scopeCovered(r.scope) &&
        !names.has(nameKey) &&
        (assignedRoles.has(r.roleId) ||
          selectors.has(nameKey) ||
          selectors.has(selectorKey({ kind: "id", organizationId, roleId: r.roleId }))),
    );
    names.add(nameKey);
    if (!r.isSystem) {
      for (const grant of r.permissions) {
        requireFact(
          grant.resource.startsWith(`${r.scope.kind}.`) &&
            grant.resource.length > r.scope.kind.length + 1 &&
            !/[*\s\0]/.test(grant.resource),
        );
      }
    }
  }
  return freezeFacts(snapshot);
}
