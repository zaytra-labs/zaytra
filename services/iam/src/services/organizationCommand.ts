import { getContext } from "../context/index.js";
import { InvalidationScope, iamTags } from "@zaytra/cache";
import { KernelError, RetryableError } from "@zaytra/service-runtime";
import { isDeepStrictEqual } from "node:util";
import { domainOf, scopeOf, type MembershipRef } from "../authorization/accessScope.js";
import type {
  AssignmentFact,
  AuthorizationRead,
  AuthorizationSnapshot,
  OrganizationProfile,
  RoleFact,
  RoleSelector,
} from "../authorization/authorizationSnapshot.js";
import { reject, type RejectedOperation } from "../authorization/operationAccess.js";
import {
  operationAuthorization,
  selfModification,
  simulateOrganization,
  type OrganizationPosition,
  type OrganizationPlan,
} from "../authorization/organizationTransitions.js";
import type { Repository } from "../repositories/Repository.js";

type OrganizationCommandStore = Pick<
  Repository,
  "organization" | "membership" | "role" | "authorization" | "project"
>;
import type { Organization, UserRole } from "../repositories/models/authorization.js";
import { commandAuthorization, type CommandMode } from "./commandAuthorization.js";

const ACCEPTANCE_REFUSALS: ReadonlyMap<string, string> = new Map([
  ["REAUTHENTICATION_REQUIRED", "Sign in again before accepting this proposal"],
  ["STALE_PROPOSAL", "This ownership proposal is no longer available"],
  ["LIMIT_EXCEEDED", "The recipient has no remaining ownership capacity"],
]);

export interface OrganizationCommand {
  organizationId: string;
  actorId: string;
  operations: readonly OrganizationPosition[];
  exclusive?: boolean;
}

function readTargets({ organizationId, actorId, operations }: OrganizationCommand) {
  const roles: RoleSelector[] = [];
  const pairs: { userId: string; domain: string }[] = [];
  const invites: { position: number; email: string; domains: string[] }[] = [];
  let includeOrgAdmins = false;
  let includeProfile = false;
  for (const [position, operation] of operations.entries()) {
    switch (operation.type) {
      case "roleCreate": {
        const { name, domain } = operation.command;
        roles.push({ kind: "name", scope: scopeOf(organizationId, domain), name });
        break;
      }
      case "roleUpdate":
      case "roleDelete":
        roles.push({ kind: "id", organizationId, roleId: operation.command.roleId });
        break;
      case "fields":
        includeProfile = true;
        break;
      case "ownership":
        pairs.push({ userId: operation.command.newOwnerId, domain: "org" });
        break;
      case "memberInvite": {
        const { email, roles: requested } = operation.command;
        invites.push({ position, email, domains: requested.map((r) => r.domain) });
        for (const { role: name, domain } of requested) {
          roles.push({ kind: "name", scope: scopeOf(organizationId, domain), name });
        }
        break;
      }
      case "memberRemove":
        pairs.push({ userId: operation.command.userId, domain: "org" });
        includeOrgAdmins = true;
        break;
      default: {
        const { userId, domain } = operation.command;
        pairs.push({ userId, domain });
        if (domain !== "org") {
          pairs.push({ userId: actorId, domain });
        }
        if (
          domain === "org" &&
          (operation.type === "memberRoleChange" || operation.type === "memberAccessRemove")
        ) {
          includeOrgAdmins = true;
        }
        if (operation.type !== "memberAccessRemove") {
          roles.push({
            kind: "name",
            scope: scopeOf(organizationId, domain),
            name: operation.command.role,
          });
        }
      }
    }
  }
  return { roles, pairs, invites, includeOrgAdmins, includeProfile };
}

async function prepare(
  repository: OrganizationCommandStore,
  command: OrganizationCommand,
  mode: "organization" | "preview",
) {
  const { organizationId, actorId, operations } = command;
  if (!operations.length) {
    return reject(0, "INVALID_INPUT", "At least one operation is required", ["operations"]);
  }
  let reachedRoles = false;
  let members = false;
  let ownership = false;
  for (const [i, operation] of operations.entries()) {
    const rolePosition =
      operation.type === "roleCreate" ||
      operation.type === "roleUpdate" ||
      operation.type === "roleDelete";
    if (reachedRoles && !rolePosition) {
      return reject(i, "INVALID_INPUT", "Role operations must run last");
    }
    reachedRoles ||= rolePosition;
    if (operation.command.organizationId !== organizationId) {
      return reject(i, "INVALID_SCOPE", "Invalid organization", ["organizationId"]);
    }
    if (
      (operation.type === "fields" && i !== 0) ||
      (operation.type === "ownership" && (members || ownership))
    ) {
      return reject(i, "INVALID_INPUT", "Invalid organization operation order");
    }
    if (operation.type === "ownership") {
      ownership = true;
    } else if (operation.type !== "fields") {
      members = true;
    }
    const denied = selfModification(operation, actorId, i);
    if (denied) {
      return denied;
    }
  }
  const targets = readTargets(command);
  let from: MembershipRef | undefined;
  if (ownership) {
    const index = operations.findIndex((o) => o.type === "ownership");
    const op = operations[index]!;
    if (op.type !== "ownership" || !op.command.proposalId || op.command.newOwnerId !== actorId) {
      return reject(index, "FORBIDDEN", "Proposal required");
    }
    const { workflowAuthorization: auth, workflowExecution: execution } = getContext();
    if (
      !execution?.scope.instanceId ||
      auth?.kind !== "tenant" ||
      auth.subject !== actorId ||
      auth.organizationId !== organizationId
    ) {
      return reject(index, "FORBIDDEN", "Invalid acceptance");
    }
    const acceptance = await repository.organization.acceptOwnership(
      execution.scope.instanceId,
      organizationId,
      op.command.proposalId,
      actorId,
      auth.sessionId,
      mode === "organization",
    );
    if (!acceptance.from) {
      const code = acceptance.error!;
      const message = ACCEPTANCE_REFUSALS.get(code) ?? "Cannot accept ownership";
      return reject(index, code, message, ["proposalId"]);
    }
    from = acceptance.from;
    targets.pairs.push({ userId: from.userId, domain: "org" });
  }
  const seats =
    mode === "organization" && targets.invites.length
      ? await repository.membership.lockSeats(organizationId)
      : undefined;
  let authorizationMode: CommandMode = mode;
  if (mode === "organization" && !command.exclusive) {
    if (
      operations.length === 1 &&
      (operations[0]?.type === "roleUpdate" || operations[0]?.type === "roleDelete")
    ) {
      authorizationMode = "role";
    } else if (
      operations.every(
        (op) =>
          (op.type === "memberRoleChange" ||
            op.type === "memberAccessGrant" ||
            op.type === "memberAccessRemove") &&
          op.command.domain !== "org",
      )
    ) {
      authorizationMode = "project";
    }
  }
  const decision = await commandAuthorization(
    repository,
    {
      organizationId,
      actorId,
      durableGroup: command.exclusive !== undefined,
      gates: operations.map(operationAuthorization),
      ...targets,
    },
    authorizationMode,
  );
  if (decision.kind === "rejected") {
    return decision;
  }
  const { policy, authorization } = decision;
  const plan = await simulateOrganization(policy, authorization.invites, actorId, operations, from);
  if (plan.kind === "rejected") {
    return plan;
  }
  if (seats) {
    // Count only accepted transitions. A role-only edit or replay cannot allocate a seat.
    let delta = 0;
    for (const step of plan.steps) {
      if (step.kind === "unchanged") {
        continue;
      }
      if (step.write.type === "memberRemove") {
        delta--;
      }
      if (step.write.type !== "memberInvite") {
        continue;
      }
      const error = seats(delta);
      delta++;
      if (error === "POLICY_UNAVAILABLE") {
        throw new RetryableError(error);
      }
      if (error) {
        return reject(step.position, error, "Organization member limit reached", ["email"]);
      }
    }
  }
  const request: AuthorizationRead = {
    tenant: { kind: "organizationId", organizationId },
    actorId,
    ...targets,
    // Preserve actor coverage if the only ID selector discovering a project is deleted.
    pairs: authorization.snapshot.coverage.pairs.map(({ userId, scope }) => ({
      userId,
      domain: domainOf(scope),
    })),
  };
  return { kind: "prepared" as const, plan, request, profile: authorization.snapshot.profile };
}

/** Neither a policy nor a snapshot is passed to the workflow checkpoint. */
export async function previewOrganizationCommand(
  repository: OrganizationCommandStore,
  command: OrganizationCommand,
) {
  const decision = await prepare(repository, command, "preview");
  return decision.kind === "rejected"
    ? decision
    : { kind: "accepted" as const, profile: decision.profile };
}

export type AppliedPosition = {
  applied: boolean;
  entityId?: string;
  member?: { id: string; userId: string; domain: string; organizationId: string; role: string };
  role?: { name: string; domain: string };
  roleChanges?: string[];
  firstAssignment?: UserRole;
  previousRole?: string;
  before?: OrganizationProfile;
  organization?: Organization;
  affectedUserIds: string[];
};

function invariant(value: unknown): asserts value {
  if (!value) {
    throw new Error("IAM write diverged from the locked organization transition");
  }
}

function materialized(snapshot: AuthorizationSnapshot, ids: ReadonlyMap<string, string>) {
  const resolve = (id: string) => ids.get(id) ?? id;
  return {
    organizationId: snapshot.organizationId,
    profile: snapshot.profile,
    subjects: snapshot.subjects.map((s) => [
      s.userId,
      s.membership ? [resolve(s.membership.membershipId), s.membership.isOwner] : null,
    ]),
    assignments: snapshot.assignments
      .map((a) => JSON.stringify([resolve(a.assignmentId), a.userId, domainOf(a.scope), a.roleId]))
      .sort(),
    admins: snapshot.orgAdminIds ? [...snapshot.orgAdminIds].sort() : undefined,
  };
}

/** Bind local IDs only to the exact rows returned by the transaction. No authorization decisions here. */
async function writeTransitions(
  repository: OrganizationCommandStore,
  actorId: string,
  plan: OrganizationPlan,
  request: AuthorizationRead,
  attachmentId?: string,
): Promise<AppliedPosition[]> {
  const { organization } = repository;
  const { organizationId } = plan.final;
  const ids = new Map<string, string>();
  const resolve = (id: string) => ids.get(id) ?? id;
  const membership = (ref: MembershipRef) => ({ ...ref, membershipId: resolve(ref.membershipId) });
  const assignment = (ref: AssignmentFact) => ({ ...ref, assignmentId: resolve(ref.assignmentId) });
  const member = ({ assignment: a, role }: { assignment: AssignmentFact; role: RoleFact }) => ({
    id: resolve(a.assignmentId),
    userId: a.userId,
    organizationId,
    domain: domainOf(a.scope),
    role: role.name,
  });
  const bind = (local: string, id: string) => {
    invariant(id && !ids.has(local) && ![...ids.values()].includes(id));
    ids.set(local, id);
  };
  function verify(row: UserRole | null, a: AssignmentFact): asserts row is UserRole {
    invariant(
      row &&
        row.organizationId === organizationId &&
        row.domain === domainOf(a.scope) &&
        row.userId === a.userId &&
        row.roleId === a.roleId &&
        row.id === resolve(a.assignmentId),
    );
  }
  async function create(a: AssignmentFact) {
    const row = await repository.role.createUserRole({
      scope: a.scope,
      userId: a.userId,
      roleId: a.roleId,
      grantedBy: actorId,
    });
    bind(a.assignmentId, row.id);
    verify(row, a);
    invariant(row.grantedBy === actorId);
    return row;
  }

  const results: AppliedPosition[] = [];
  for (const step of plan.steps) {
    invariant(results.length === step.position);
    if (step.kind === "unchanged") {
      const current = step.grant && member(step.grant);
      results.push({ applied: false, entityId: current?.id, member: current, affectedUserIds: [] });
      continue;
    }
    const { write } = step;
    try {
      switch (write.type) {
        case "roleCreate": {
          const { name, displayName, description, permissions, domain } = write.command;
          const { scope } = write.role;
          const row = await repository.role.createRoleIfAbsent({
            scope,
            name,
            displayName,
            description,
          });
          if (!row) {
            throw new KernelError("Role already exists", "IAM_WRITE_REJECTED", {
              position: step.position,
              field: "name",
              applied: results.flatMap((item, p) => (item.applied ? [p] : [])),
            });
          }
          invariant(
            row.domain === domain &&
              row.name === name &&
              row.organizationId === organizationId &&
              !row.isSystem,
          );
          bind(write.role.roleId, row.id);
          const saved = await repository.role.setRolePermissions(
            { scope, roleId: row.id },
            permissions,
          );
          invariant(saved?.changed);
          results.push({
            applied: true,
            entityId: row.id,
            role: { name, domain },
            roleChanges: ["roles"],
            affectedUserIds: [],
          });
          break;
        }
        case "roleUpdate": {
          const { role } = write;
          const current = await repository.role.findRoleByIdForUpdate(role);
          invariant(
            current &&
              !current.isSystem &&
              current.name === role.name &&
              current.domain === domainOf(role.scope),
          );
          const { displayName, description, permissions } = write.command.operations;
          const paths: string[] = [];
          if (displayName !== undefined && displayName !== current.displayName) {
            paths.push("displayName");
          }
          if (description !== undefined && description !== current.description) {
            paths.push("description");
          }
          if (paths.length) {
            invariant(await repository.role.updateRole(role, { displayName, description }));
          }
          if (permissions) {
            const saved = await repository.role.setRolePermissions(role, permissions);
            invariant(saved);
            if (saved.changed) {
              paths.push("permissions");
            }
          }
          results.push({
            applied: paths.length > 0,
            entityId: role.roleId,
            role: { name: role.name, domain: current.domain },
            roleChanges: paths,
            affectedUserIds: [],
          });
          break;
        }
        case "roleDelete": {
          const deleted = await repository.role.deleteRole(write.role);
          invariant(deleted && deleted.name === write.role.name);
          results.push({
            applied: true,
            entityId: write.role.roleId,
            role: { name: deleted.name, domain: domainOf(write.role.scope) },
            roleChanges: ["roles"],
            affectedUserIds: deleted.affectedUserIds,
          });
          break;
        }
        case "fields": {
          const row = await organization.update(organizationId, {
            ...write.after,
            ...(write.before.logoId !== write.after.logoId
              ? { logoAttachmentId: attachmentId ?? null }
              : {}),
          });
          invariant(
            row &&
              row.id === organizationId &&
              row.name === write.after.name &&
              row.displayName === write.after.displayName &&
              row.logoId === write.after.logoId,
          );
          results.push({
            applied: true,
            entityId: row.id,
            before: write.before,
            organization: row,
            affectedUserIds: [],
          });
          break;
        }
        case "ownership":
          await repository.organization.invalidateProposals(organizationId);
          await repository.membership.transferOwnership(
            membership(write.from),
            membership(write.to),
          );
          results.push({
            applied: true,
            entityId: write.to.userId,
            affectedUserIds: [write.from.userId, write.to.userId],
          });
          break;
        case "memberInvite": {
          const { userId, membershipId } = write.membership;
          const row = await repository.membership.addMemberIfAbsent({
            organizationId,
            userId,
            invitedBy: actorId,
          });
          invariant(
            row &&
              row.organizationId === organizationId &&
              row.userId === userId &&
              !row.isOwner &&
              row.invitedBy === actorId,
          );
          bind(membershipId, row.id);
          let firstAssignment: UserRole | undefined;
          for (const grant of write.grants) {
            const created = await create(grant.assignment);
            firstAssignment ??= created;
          }
          invariant(firstAssignment && write.grants[0]);
          results.push({
            applied: true,
            entityId: row.id,
            member: member(write.grants[0]),
            firstAssignment,
            affectedUserIds: [userId],
          });
          break;
        }
        case "memberAccessGrant":
          await create(write.grant.assignment);
          results.push({
            applied: true,
            entityId: resolve(write.grant.assignment.assignmentId),
            member: member(write.grant),
            affectedUserIds: [write.grant.assignment.userId],
          });
          break;
        case "memberRoleChange": {
          const ref = assignment(write.grant.assignment);
          verify(await repository.role.updateUserRole(ref, ref.roleId), ref);
          results.push({
            applied: true,
            entityId: ref.assignmentId,
            member: member(write.grant),
            previousRole: write.before.name,
            affectedUserIds: [ref.userId],
          });
          break;
        }
        case "memberAccessRemove": {
          const ref = assignment(write.assignment);
          invariant(await repository.role.deleteUserRole(ref));
          results.push({
            applied: true,
            entityId: ref.assignmentId,
            affectedUserIds: [ref.userId],
          });
          break;
        }
        case "memberRemove": {
          const ref = membership(write.membership);
          invariant(await repository.membership.removeMember(ref));
          results.push({
            applied: true,
            entityId: ref.membershipId,
            affectedUserIds: [ref.userId],
          });
          break;
        }
      }
    } catch (error) {
      const conflict = writeConflict(error, write.type);
      if (!conflict) {
        throw error;
      }
      throw new KernelError(conflict.message, "IAM_WRITE_REJECTED", {
        position: step.position,
        field: conflict.field,
        applied: results.flatMap((item, p) => (item.applied ? [p] : [])),
      });
    }
  }
  if (results.some((r) => r.applied)) {
    const persisted = await repository.authorization.readInTransaction(request);
    invariant(
      persisted.kind === "ready" &&
        isDeepStrictEqual(
          materialized(plan.final, ids),
          materialized(persisted.snapshot, new Map()),
        ),
    );
  }
  return results;
}

export type PreparedLogo = Readonly<{ previous: string | null; attachmentId?: string }>;

export async function applyOrganizationCommand(
  repository: OrganizationCommandStore,
  command: OrganizationCommand,
  preparedLogo?: PreparedLogo,
): Promise<
  | RejectedOperation
  | {
      kind: "applied";
      results: AppliedPosition[];
      previous?: { fileId: string; attachmentId: string };
      unused?: boolean;
    }
> {
  const decision = await prepare(repository, command, "organization");
  if (decision.kind === "rejected") {
    return decision;
  }
  const first = command.operations[0];
  const logo = first?.type === "fields" ? first.command.logoId : undefined;
  if (logo !== undefined) {
    if (!preparedLogo || !decision.profile) {
      throw new Error("Missing logo preparation");
    }
    if (
      preparedLogo.previous !== decision.profile.logoId &&
      decision.profile.logoId !== null &&
      !(logo === decision.profile.logoId && preparedLogo.attachmentId)
    ) {
      return reject(0, "CONFLICT", "Organization logo changed during preparation", ["logoId"]);
    }
  }
  const previous =
    logo !== undefined && decision.profile?.logoId && decision.profile.logoId !== logo
      ? await repository.organization.findById(command.organizationId)
      : undefined;
  if (logo && logo !== decision.profile?.logoId && !preparedLogo?.attachmentId) {
    throw new KernelError("Logo preparation required", "IAM_LOCK_PLAN_CHANGED");
  }
  const results = await writeTransitions(
    repository,
    command.actorId,
    decision.plan,
    decision.request,
    preparedLogo?.attachmentId,
  );
  if (
    results.some((item) => item.applied) &&
    !InvalidationScope.current()?.tags.has(iamTags.org(command.organizationId))
  ) {
    throw new Error("Missing IAM organization invalidation");
  }
  return {
    kind: "applied",
    results,
    ...(previous?.logoId && previous.logoAttachmentId
      ? { previous: { fileId: previous.logoId, attachmentId: previous.logoAttachmentId } }
      : {}),
    unused: !!preparedLogo?.attachmentId && logo === decision.profile?.logoId,
  };
}

export async function applyOrganizationPosition(
  repository: OrganizationCommandStore,
  actorId: string,
  operation: OrganizationPosition,
  preparedLogo?: PreparedLogo,
) {
  const decision = await applyOrganizationCommand(
    repository,
    {
      actorId,
      organizationId: operation.command.organizationId,
      operations: [operation],
    },
    preparedLogo,
  );
  if (decision.kind === "rejected") {
    return decision;
  }
  invariant(decision.results.length === 1);
  return { kind: "applied" as const, result: decision.results[0]! };
}

// Only named business constraints are safe to translate into a rejected position.
function writeConflict(error: unknown, type: string) {
  const seen = new Set<object>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    if ("code" in error && error.code === "23505" && "constraint" in error) {
      if (type === "fields" && error.constraint === "idx_organization_name") {
        return { field: "name", message: "Organization name is already in use" };
      }
      if (type === "memberInvite" && error.constraint === "idx_org_member_unique") {
        return { field: "email", message: "Membership already exists" };
      }
      if (
        (type === "memberInvite" || type === "memberAccessGrant" || type === "memberRoleChange") &&
        error.constraint === "idx_user_role_unique"
      ) {
        return {
          field: type === "memberInvite" ? "roles" : "role",
          message: "Assignment already exists",
        };
      }
    }
    error = "cause" in error ? error.cause : undefined;
  }
  return undefined;
}
