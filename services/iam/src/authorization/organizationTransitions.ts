import { isSystemRole } from "../casbin/systemRoleGrants.js";
import type { OrganizationRolePosition } from "./organizationRole.js";
import type { UserError } from "@zaytra/service-runtime";
import { domainOf, scopeOf, type MembershipRef } from "./accessScope.js";
import {
  freezeFacts,
  type AssignmentFact,
  type AuthorizationSnapshot,
  type InviteMatch,
  type OrganizationProfile,
  type RoleFact,
} from "./authorizationSnapshot.js";
import { AuthorizationPolicy } from "./AuthorizationPolicy.js";
import {
  checkOperations,
  organizationGate,
  reject,
  type RejectedOperation,
} from "./operationAccess.js";
import { RolePermissionPolicy } from "../services/RolePermissionPolicy.js";

type Target = Readonly<{ userId: string }>;
type RequestedRole = Readonly<{ domain: string; role: string }>;
type Scoped<T> = Readonly<T & { organizationId: string }>;

export type OrganizationPosition =
  | OrganizationRolePosition
  | { readonly type: "fields"; readonly command: Scoped<Partial<OrganizationProfile>> }
  | {
      readonly type: "ownership";
      readonly command: Scoped<{ newOwnerId: string; proposalId: string }>;
    }
  | {
      readonly type: "memberInvite";
      readonly command: Scoped<{ email: string; roles: readonly RequestedRole[] }>;
    }
  | { readonly type: "memberRemove"; readonly command: Scoped<Target> }
  | { readonly type: "memberAccessRemove"; readonly command: Scoped<Target & { domain: string }> }
  | {
      readonly type: "memberRoleChange" | "memberAccessGrant";
      readonly command: Scoped<Target & RequestedRole>;
    };

type Grant = Readonly<{ assignment: AssignmentFact; role: RoleFact }>;
export type OrganizationWrite =
  | (OrganizationRolePosition & { readonly role: RoleFact })
  | {
      readonly type: "fields";
      readonly before: OrganizationProfile;
      readonly after: OrganizationProfile;
    }
  | { readonly type: "ownership"; readonly from: MembershipRef; readonly to: MembershipRef }
  | {
      readonly type: "memberInvite";
      readonly membership: MembershipRef;
      readonly grants: readonly Grant[];
    }
  | { readonly type: "memberRemove"; readonly membership: MembershipRef }
  | { readonly type: "memberAccessRemove"; readonly assignment: AssignmentFact }
  | { readonly type: "memberRoleChange"; readonly grant: Grant; readonly before: RoleFact }
  | { readonly type: "memberAccessGrant"; readonly grant: Grant };

export type Transition =
  | { readonly kind: "next"; readonly position: number; readonly write: OrganizationWrite }
  | { readonly kind: "unchanged"; readonly position: number; readonly grant?: Grant };

export type OrganizationTransitionState = Readonly<{
  snapshot: AuthorizationSnapshot;
  policy: AuthorizationPolicy;
  invites: readonly InviteMatch[];
}>;

export interface OrganizationPlan {
  readonly kind: "accepted";
  readonly steps: readonly Transition[];
  readonly final: AuthorizationSnapshot;
}

export function operationAuthorization(operation: OrganizationPosition, position: number) {
  const { organizationId } = operation.command;
  switch (operation.type) {
    case "roleCreate":
    case "roleUpdate":
      return organizationGate(organizationId, "org.roles", "write", position);
    case "roleDelete":
      return organizationGate(organizationId, "org.roles", "admin", position);
    case "fields":
      return organizationGate(organizationId, "org.profile", "write", position);
    case "ownership":
      return organizationGate(organizationId, "org.members", "admin", position, "member");
    case "memberAccessRemove":
    case "memberRemove":
      return organizationGate(organizationId, "org.members", "admin", position);
    case "memberAccessGrant":
    case "memberRoleChange":
    case "memberInvite":
      return organizationGate(organizationId, "org.members", "write", position);
  }
}

/** A known self-target is rejected before resolving any recipient, role or audit detail. */
export function selfModification(
  operation: OrganizationPosition,
  actorId: string,
  position: number,
) {
  if ("userId" in operation.command && operation.command.userId === actorId) {
    return reject(position, "FORBIDDEN", "Users cannot change their own membership or access", [
      "userId",
    ]);
  }
  return null;
}

function isAdmin(role: RoleFact) {
  return role.scope.kind === "org" && role.isSystem && role.name === "admin";
}

function withAdmin(snapshot: AuthorizationSnapshot, userId: string, added: boolean) {
  if (!snapshot.orgAdminIds) {
    return {};
  }
  const ids = new Set(snapshot.orgAdminIds);
  if (added) {
    ids.add(userId);
  } else {
    ids.delete(userId);
  }
  return { orgAdminIds: [...ids].sort() };
}

function lastAdmin(snapshot: AuthorizationSnapshot, userId: string) {
  if (!snapshot.orgAdminIds) {
    throw new Error("Missing administrator coverage");
  }
  return snapshot.orgAdminIds.length === 1 && snapshot.orgAdminIds[0] === userId;
}

function localAssignment(position: number, index: number, userId: string, role: RoleFact): Grant {
  return {
    role,
    assignment: {
      scope: role.scope,
      userId,
      roleId: role.roleId,
      assignmentId: `assignment:${position}:${index}`,
    },
  };
}

type Outcome = RejectedOperation | { state: OrganizationTransitionState; step: Transition };

/** Pure transition over S0 and Si. Local references cannot collide with persisted UUIDs. */
export async function transition(
  initial: OrganizationTransitionState,
  current: OrganizationTransitionState,
  actorId: string,
  operation: OrganizationPosition,
  position: number,
  fromOwner?: MembershipRef,
): Promise<Outcome> {
  const { snapshot, policy } = current;
  const { organizationId, subjects, assignments } = snapshot;
  const self = selfModification(operation, actorId, position);
  if (self) {
    return self;
  }
  const denied = await checkOperations(initial.policy, policy, actorId, [
    operationAuthorization(operation, position),
  ]);
  if (denied) {
    return denied;
  }

  function next(write: OrganizationWrite, updates: Partial<AuthorizationSnapshot>): Outcome {
    const changed = freezeFacts({ ...snapshot, ...updates });
    return {
      state: {
        ...current,
        snapshot: changed,
        policy: new AuthorizationPolicy(changed, policy.catalog),
      },
      step: freezeFacts({ kind: "next", position, write } as const),
    };
  }
  function unchanged(grant?: Grant): Outcome {
    return { state: current, step: { kind: "unchanged", position, grant } };
  }
  function refused(error: UserError): RejectedOperation {
    return { kind: "rejected", position, error };
  }
  function protectedAdmin() {
    return reject(
      position,
      "CANNOT_CHANGE_LAST_ADMIN_ROLE",
      "The organization must retain a system administrator",
      ["userId"],
    );
  }
  function targetRole(request: RequestedRole) {
    const scope = scopeOf(organizationId, request.domain);
    return policy.ready(scope) ? policy.role({ kind: "name", scope, name: request.role }) : null;
  }

  if (operation.type === "fields") {
    const before = snapshot.profile;
    if (!before) {
      throw new Error("Missing organization profile");
    }
    const { name, displayName, logoId } = operation.command;
    const after = {
      name: name ?? before.name,
      displayName: displayName?.trim() ?? before.displayName,
      logoId: logoId === undefined ? before.logoId : logoId,
    };
    if (
      before.name === after.name &&
      before.displayName === after.displayName &&
      before.logoId === after.logoId
    ) {
      return unchanged();
    }
    return next({ type: "fields", before, after }, { profile: after });
  }

  if (operation.type === "ownership") {
    const from = fromOwner;
    const userId = operation.command.newOwnerId;
    if (!from || userId !== actorId || from.userId === actorId || !operation.command.proposalId) {
      return reject(position, "FORBIDDEN", "A valid ownership proposal is required");
    }
    const to = policy.subject(userId)?.membership;
    const assignment = policy.assignment(userId, scopeOf(organizationId, "org"));
    if (!to || !assignment || !isAdmin(policy.assignedRole(assignment))) {
      return reject(
        position,
        "INVALID_TARGET",
        "New owner must hold the system organization admin role",
        ["proposalId"],
      );
    }
    return next(
      { type: "ownership", from, to },
      {
        subjects: subjects.map((s) => {
          if (s.userId === from.userId && s.membership) {
            return { ...s, membership: { ...from, isOwner: false } };
          }
          if (s.userId === userId) {
            return { ...s, membership: { ...to, isOwner: true } };
          }
          return s;
        }),
      },
    );
  }

  const delegation = new RolePermissionPolicy(initial.policy, policy);
  if (operation.type === "roleCreate") {
    const { name, domain, permissions } = operation.command;
    const scope = scopeOf(organizationId, domain);
    const [error] = await delegation.validate({
      organizationId,
      subject: actorId,
      domain,
      permissions,
      requirePermissions: true,
      fieldPrefix: ["permissions"],
    });
    if (error) {
      return refused(error);
    }
    if (isSystemRole(policy.catalog, domain, name)) {
      return reject(position, "SYSTEM_ROLE", "Reserved system role name", ["name"]);
    }
    if (policy.role({ kind: "name", scope, name })) {
      return reject(position, "DUPLICATE", "Role already exists", ["name"]);
    }
    // A local identity can detect repeated names, but can never be selected by a public role ID.
    const role: RoleFact = {
      scope,
      name,
      permissions,
      roleId: "role:" + position,
      isSystem: false,
    };
    return next({ ...operation, role }, { roles: [...snapshot.roles, role] });
  }
  if (operation.type === "roleDelete" || operation.type === "roleUpdate") {
    const { roleId } = operation.command;
    const role = policy.role({ kind: "id", organizationId, roleId });
    if (!role || !policy.ready(role.scope)) {
      return reject(position, "NOT_FOUND", "Role not found", ["roleId"]);
    }
    if (role.isSystem) {
      return reject(position, "SYSTEM_ROLE", "Cannot change a system role", ["roleId"]);
    }
    if (operation.type === "roleDelete") {
      return next(
        { ...operation, role },
        {
          roles: snapshot.roles.filter((r) => r.roleId !== roleId),
          assignments: assignments.filter((a) => a.roleId !== roleId),
        },
      );
    }
    const { permissions } = operation.command.operations;
    if (permissions) {
      const [error] = await delegation.validate({
        organizationId,
        subject: actorId,
        domain: domainOf(role.scope),
        permissions,
        requirePermissions: false,
        fieldPrefix: ["operations", "permissions"],
      });
      if (error) {
        return refused(error);
      }
    }
    return next(
      { ...operation, role },
      {
        roles: snapshot.roles.map((r) =>
          r.roleId === roleId && permissions ? { ...role, permissions } : r,
        ),
      },
    );
  }

  if (operation.type === "memberInvite") {
    const match = current.invites.find((i) => i.position === position);
    if (!match) {
      throw new Error("Missing invitation lookup");
    }
    const { userId } = match;
    if (!userId) {
      return reject(
        position,
        "USER_NOT_FOUND",
        "Joining requires an active account with a verified email address",
        ["email"],
      );
    }
    if (userId === actorId) {
      return reject(position, "FORBIDDEN", "Users cannot invite themselves", ["email"]);
    }
    const subject = policy.subject(userId);
    if (!subject) {
      throw new Error("Missing invited user");
    }
    if (subject.membership) {
      return reject(
        position,
        "USER_ALREADY_MEMBER",
        "User is already a member of this organization",
        ["email"],
      );
    }
    const domains = new Set<string>();
    const grants: Grant[] = [];
    for (const [index, requested] of operation.command.roles.entries()) {
      const field = ["roles", String(index)];
      if (domains.has(requested.domain)) {
        return reject(position, "DUPLICATE_DOMAIN", "Only one role per domain is allowed", [
          ...field,
          "domain",
        ]);
      }
      domains.add(requested.domain);
      if (!policy.ready(scopeOf(organizationId, requested.domain))) {
        return reject(position, "NOT_FOUND", "Project not found", [...field, "domain"]);
      }
      const role = targetRole(requested);
      if (!role) {
        return reject(position, "ROLE_NOT_FOUND", "Role not found in this domain", [
          ...field,
          "role",
        ]);
      }
      grants.push(localAssignment(position, index, userId, role));
    }
    if (!grants.length) {
      return reject(position, "INVALID_INPUT", "At least one role is required", ["roles"]);
    }
    const [error] = await delegation.validateRoleGrants(
      actorId,
      grants.map(({ role }, i) => ({ role, field: ["roles", String(i), "role"] })),
    );
    if (error) {
      return refused(error);
    }
    const membership = { organizationId, userId, membershipId: `membership:${position}` };
    return next(
      { type: "memberInvite", membership, grants },
      {
        subjects: subjects.map((s) =>
          s.userId === userId ? { ...s, membership: { ...membership, isOwner: false } } : s,
        ),
        assignments: [...assignments, ...grants.map((g) => g.assignment)],
        ...withAdmin(
          snapshot,
          userId,
          grants.some((g) => isAdmin(g.role)),
        ),
      },
    );
  }

  const { userId } = operation.command;
  const membership = policy.subject(userId)?.membership;
  if (operation.type === "memberRemove") {
    if (!membership) {
      return reject(position, "NOT_FOUND", "Member not found", ["userId"]);
    }
    if (membership.isOwner) {
      return reject(
        position,
        "CANNOT_REMOVE_OWNER",
        "Transfer ownership before removing the owner",
        ["userId"],
      );
    }
    if (lastAdmin(snapshot, userId)) {
      return protectedAdmin();
    }
    return next(
      { type: "memberRemove", membership },
      {
        subjects: subjects.map((s) => (s.userId === userId ? { ...s, membership: null } : s)),
        assignments: assignments.filter((a) => a.userId !== userId),
        ...withAdmin(snapshot, userId, false),
      },
    );
  }

  const scope = scopeOf(organizationId, operation.command.domain);
  const existing = policy.assignment(userId, scope);
  const changing = operation.type === "memberRoleChange";
  const removing = operation.type === "memberAccessRemove";
  if (!membership || !policy.ready(scope) || ((changing || removing) && !existing)) {
    return removing
      ? reject(position, "NOT_FOUND", "User does not have access to this domain", ["domain"])
      : reject(
          position,
          "MEMBER_NOT_FOUND",
          "User is not a member or has no assignment in this domain",
          ["userId"],
        );
  }
  if (scope.kind === "org" && membership.isOwner && (changing || removing)) {
    return reject(
      position,
      "CANNOT_CHANGE_OWNER_ROLE",
      "Transfer ownership before changing the owner's organization role",
      ["userId"],
    );
  }
  if (removing) {
    if (scope.kind === "org" && lastAdmin(snapshot, userId)) {
      return protectedAdmin();
    }
    return next(
      { type: "memberAccessRemove", assignment: existing! },
      {
        assignments: assignments.filter((a) => a.assignmentId !== existing!.assignmentId),
        ...(scope.kind === "org" ? withAdmin(snapshot, userId, false) : {}),
      },
    );
  }

  const role = targetRole(operation.command);
  if (!role) {
    return reject(position, "ROLE_NOT_FOUND", "Role not found in this domain", ["role"]);
  }
  if (existing?.roleId === role.roleId) {
    return unchanged({ assignment: existing, role });
  }
  if (!changing && existing) {
    return reject(position, "CONFLICT", "Use CHANGE_ROLE to replace the current assignment", [
      "role",
    ]);
  }
  if (changing && scope.kind === "org" && lastAdmin(snapshot, userId) && !isAdmin(role)) {
    return protectedAdmin();
  }
  const [error] = await delegation.validateRoleGrant({ subject: actorId, role, field: ["role"] });
  if (error) {
    return refused(error);
  }
  const admins = scope.kind === "org" ? withAdmin(snapshot, userId, isAdmin(role)) : {};
  if (changing && existing) {
    const grant = { role, assignment: { ...existing, roleId: role.roleId } };
    return next(
      { type: "memberRoleChange", grant, before: policy.assignedRole(existing) },
      {
        assignments: assignments.map((a) =>
          a.assignmentId === existing.assignmentId ? grant.assignment : a,
        ),
        ...admins,
      },
    );
  }
  const grant = localAssignment(position, 0, userId, role);
  return next(
    { type: "memberAccessGrant", grant },
    { assignments: [...assignments, grant.assignment], ...admins },
  );
}

export async function simulateOrganization(
  policy: AuthorizationPolicy,
  invites: readonly InviteMatch[],
  actorId: string,
  operations: readonly OrganizationPosition[],
  fromOwner?: MembershipRef,
): Promise<OrganizationPlan | RejectedOperation> {
  const initial: OrganizationTransitionState = { policy, snapshot: policy.snapshot, invites };
  let current = initial;
  const steps: Transition[] = [];
  for (const [position, operation] of operations.entries()) {
    const result = await transition(initial, current, actorId, operation, position, fromOwner);
    if ("kind" in result) {
      return result;
    }
    steps.push(result.step);
    current = result.state;
  }
  return freezeFacts({ kind: "accepted", steps, final: current.snapshot });
}
