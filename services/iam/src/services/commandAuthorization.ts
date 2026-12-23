import { KernelError } from "@zaytra/service-runtime";
import { z } from "zod";
import { snapshotRbacCatalog, type RbacCatalog } from "@zaytra/rbac";
import { AuthorizationPolicy } from "../authorization/AuthorizationPolicy.js";
import { domainOf, projectDomainId } from "../authorization/accessScope.js";
import {
  checkOperations,
  reject,
  type OperationGate,
  type RejectedOperation,
} from "../authorization/operationAccess.js";
import type {
  AuthorizationRead,
  ReadyAuthorization,
} from "../authorization/authorizationSnapshot.js";
import type { Repository } from "../repositories/Repository.js";

/** Direct command identifiers must already match PostgreSQL's canonical representation. */
export const canonicalWriteId = z.uuid().refine((value) => value === value.toLowerCase());

type Command = Omit<AuthorizationRead, "tenant" | "actorId"> & {
  organizationId: string;
  actorId: string;
  gates: readonly OperationGate[];
  durableGroup?: boolean;
};
type Checked = { kind: "ready"; authorization: ReadyAuthorization; policy: AuthorizationPolicy };
export type CommandDecision = Checked | RejectedOperation;
export type CommandMode = "preview" | "organization" | "project" | "role";

class AuthorizationDependenciesChanged extends Error {
  constructor() {
    super("Authorization dependencies changed while acquiring locks. Restart the transaction.");
  }
}

/** Compare identities, never carry permissions or exception flags across a lock wait. */
function dependencies({ snapshot, invites }: ReadyAuthorization) {
  return JSON.stringify([
    snapshot.organizationId,
    snapshot.projects.map((p) => p.id),
    invites,
    snapshot.subjects.map((s) => [s.userId, s.membership?.membershipId]),
    snapshot.roles.map((r) => [r.roleId, domainOf(r.scope), r.name, r.isSystem]),
    snapshot.assignments.map((a) => [a.userId, domainOf(a.scope), a.assignmentId, a.roleId]),
    snapshot.orgAdminIds,
  ]);
}

/** Preflight can reject a command. Only the read after the last lock authorizes writes. */
export async function commandAuthorization(
  repository: Pick<Repository, "authorization" | "organization" | "project">,
  input: Command,
  mode: CommandMode,
  catalog: RbacCatalog = snapshotRbacCatalog(),
): Promise<CommandDecision> {
  if (!canonicalWriteId.safeParse(input.organizationId).success) {
    return reject(0, "INVALID_INPUT", "Invalid organization ID", ["organizationId"]);
  }
  for (const {
    position,
    request: { scope },
  } of input.gates) {
    if (scope.organizationId !== input.organizationId) {
      return reject(position, "INVALID_INPUT", "Invalid organization ID", ["organizationId"]);
    }
    if (scope.kind === "project" && !canonicalWriteId.safeParse(scope.projectId).success) {
      return reject(position, "INVALID_INPUT", "Invalid project ID", ["projectId"]);
    }
  }
  for (const role of input.roles ?? []) {
    const org = role.kind === "id" ? role.organizationId : role.scope.organizationId;
    if (org !== input.organizationId) {
      return reject(0, "INVALID_INPUT", "Invalid organization ID", ["organizationId"]);
    }
    if (role.kind === "id" && !canonicalWriteId.safeParse(role.roleId).success) {
      return reject(0, "INVALID_INPUT", "Invalid role ID", ["roleId"]);
    }
    if (
      role.kind === "name" &&
      role.scope.kind === "project" &&
      !canonicalWriteId.safeParse(role.scope.projectId).success
    ) {
      return reject(0, "INVALID_INPUT", "Invalid project ID", ["projectId"]);
    }
  }
  const invalidDomain = (domain: string) => domain !== "org" && !projectDomainId(domain);
  if (
    input.pairs?.some(({ domain }) => invalidDomain(domain)) ||
    input.invites?.some(({ domains }) => domains.some(invalidDomain))
  ) {
    return reject(0, "INVALID_INPUT", "Invalid project domain", ["domain"]);
  }
  const attempt = () => authorizeAttempt(repository, input, mode, catalog);
  if (mode === "preview" || input.durableGroup) {
    return attempt();
  }
  for (let retries = 0; ; retries++) {
    try {
      return await repository.authorization.withLockAttempt(attempt);
    } catch (error) {
      // Recompute the entire ordered lock set. Never take a newly discovered lock at the end.
      if (!(error instanceof AuthorizationDependenciesChanged) || retries >= 2) {
        throw error;
      }
    }
  }
}

async function authorizeAttempt(
  repository: Pick<Repository, "authorization" | "organization" | "project">,
  { organizationId, actorId, gates, durableGroup, ...targets }: Command,
  mode: CommandMode,
  catalog: RbacCatalog,
): Promise<CommandDecision> {
  const reader = repository.authorization;
  const read = (input: AuthorizationRead) =>
    mode === "preview" ? reader.readCurrent(input) : reader.readInTransaction(input);
  const tenant = { kind: "organizationId", organizationId } as const;
  const unavailable = () =>
    reject(gates[0]?.position ?? 0, "NOT_FOUND", "Organization not found", ["organizationId"]);
  if (!actorId?.trim() || !gates.length) {
    return reject(0, "FORBIDDEN", "A verified actor and operation are required");
  }
  const admission = await read({
    tenant,
    actorId,
    pairs: gates.map(({ request }) => ({ userId: actorId, domain: domainOf(request.scope) })),
  });
  if (admission.kind === "unavailable") {
    return unavailable();
  }
  const admissionPolicy = new AuthorizationPolicy(admission.snapshot, catalog);
  const denied = await checkOperations(admissionPolicy, admissionPolicy, actorId, gates);
  if (denied) {
    return denied;
  }

  const request: AuthorizationRead = {
    tenant,
    actorId,
    ...targets,
    pairs: [
      ...(targets.pairs ?? []),
      ...gates.map(({ request }) => ({ userId: actorId, domain: domainOf(request.scope) })),
    ],
  };
  const checked = async (value: ReadyAuthorization): Promise<CommandDecision> => {
    const policy = new AuthorizationPolicy(value.snapshot, catalog);
    return (
      (await checkOperations(policy, policy, actorId, gates)) ?? {
        kind: "ready",
        authorization: value,
        policy,
      }
    );
  };
  if (mode === "preview") {
    const value = await read(request);
    return value.kind === "ready" ? checked(value) : unavailable();
  }

  // An ID selector first discovers the domain, after authorization and before any role lock.
  const selector = mode === "role" ? targets.roles?.[0] : undefined;
  const roleUnavailable = () => reject(0, "NOT_FOUND", "Role not found", ["roleId"]);
  let projectOnly = mode === "project";
  let selectedDomain: string | undefined;
  if (selector) {
    const lookup = await read(request);
    if (lookup.kind !== "ready") {
      return unavailable();
    }
    const result = await checked(lookup);
    if (result.kind === "rejected") {
      return result;
    }
    const target = result.policy.role(selector);
    if (!target) {
      return roleUnavailable();
    }
    selectedDomain = domainOf(target.scope);
    projectOnly = target.scope.kind === "project";
  }
  const parent = projectOnly
    ? await repository.project.lockOrganization(organizationId)
    : await repository.organization.lockForAccessChange(organizationId);
  if (!parent) {
    return unavailable();
  }

  const candidate = await read(request);
  if (candidate.kind !== "ready") {
    return unavailable();
  }
  const before = await checked(candidate);
  if (before.kind === "rejected") {
    return before;
  }
  if (selector) {
    const target = before.policy.role(selector);
    if (!target || domainOf(target.scope) !== selectedDomain) {
      return roleUnavailable();
    }
  }
  const projectIds = candidate.snapshot.projects.map((p) => p.id);
  if (
    projectIds.length &&
    !(await repository.project.lockReadyProjects(organizationId, projectIds))
  ) {
    return selector
      ? roleUnavailable()
      : reject(0, "NOT_FOUND", "Project not found", ["projectId"]);
  }
  await reader.lockDependencies(candidate.snapshot, projectOnly ? "share" : "update");
  const final = await read(request);
  if (final.kind !== "ready") {
    return unavailable();
  }
  const decision = await checked(final);
  if (decision.kind === "rejected") {
    return decision;
  }
  if (dependencies(candidate) !== dependencies(final)) {
    if (durableGroup) {
      throw new KernelError("Recompute authorization dependencies", "IAM_LOCK_PLAN_CHANGED");
    }
    throw new AuthorizationDependenciesChanged();
  }
  return decision;
}
