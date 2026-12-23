import { newEnforcer, newModelFromString } from "casbin";
import type { RbacCatalog } from "@zaytra/rbac";
import { domainOf, type AccessRequest } from "../authorization/accessScope.js";
import type { AuthorizationSnapshot, RoleFact } from "../authorization/authorizationSnapshot.js";
import { declaredPermissions } from "./systemRoleGrants.js";

const model = `
[request_definition]
r = sub, dom, obj, act

[policy_definition]
p = sub, dom, obj, act

[role_definition]
g = _, _, _
g2 = _, _

[policy_effect]
e = some(where (p.eft == allow))

[matchers]
m = r.dom == p.dom && r.obj == p.obj && g(r.sub, p.sub, r.dom) && (r.act == p.act || g2(r.act, p.act))
`.trim();

export type Check = Readonly<{ userId: string; request: AccessRequest }>;
export interface Evaluator {
  allows(check: Check): Promise<boolean>;
  allowsMany(checks: readonly Check[]): Promise<readonly boolean[]>;
}

/** The returned capability has no policy mutation or persistence API. */
export async function createEvaluator(
  snapshot: AuthorizationSnapshot,
  catalog: RbacCatalog,
): Promise<Evaluator> {
  const policies: string[][] = [];
  const groupings: string[][] = [];
  const emitted = new Set<string>();
  const roles = new Map(snapshot.roles.map((role) => [role.roleId, role]));
  const orgAdmins = new Map<string, RoleFact>();
  const projects = new Set(snapshot.projects.map((project) => project.id));

  function bind(userId: string, role: RoleFact, domain: string, projection = false) {
    const key = `role:${snapshot.organizationId}:${domain}:${role.roleId}`;
    groupings.push([`user:${userId}`, key, domain]);
    if (emitted.has(key)) {
      return;
    }
    emitted.add(key);
    const pairs = new Set<string>();
    for (const { resource, action } of declaredPermissions(catalog, role)) {
      if (projection && !resource.startsWith("project.")) {
        continue;
      }
      if (!catalog.findResource(resource)) {
        continue;
      }
      const pair = `${resource}\0${action}`;
      if (!pairs.has(pair)) {
        policies.push([key, domain, resource, action]);
      }
      pairs.add(pair);
    }
  }

  for (const assignment of snapshot.assignments) {
    const role = roles.get(assignment.roleId);
    const domain = domainOf(assignment.scope);
    if (
      !role ||
      role.scope.organizationId !== snapshot.organizationId ||
      assignment.scope.organizationId !== snapshot.organizationId ||
      domainOf(role.scope) !== domain
    ) {
      throw new Error("IAM assignment has no matching role");
    }
    bind(assignment.userId, role, domain);
    if (domain === "org" && role.isSystem && role.name === "admin") {
      orgAdmins.set(assignment.userId, role);
    }
  }
  for (const { userId, scope } of snapshot.coverage.pairs) {
    const admin = orgAdmins.get(userId);
    if (admin && scope.kind === "project" && projects.has(scope.projectId)) {
      bind(userId, admin, domainOf(scope), true);
    }
  }

  const enforcer = await newEnforcer(newModelFromString(model));
  enforcer.enableAutoSave(false);
  if (
    (policies.length && !(await enforcer.addPolicies(policies))) ||
    (groupings.length && !(await enforcer.addGroupingPolicies(groupings))) ||
    !(await enforcer.addNamedGroupingPolicies("g2", [
      ["read", "write"],
      ["write", "admin"],
    ]))
  ) {
    throw new Error("Incomplete IAM policy projection");
  }

  async function allowsMany(checks: readonly Check[]) {
    if (!checks.length) {
      return [];
    }
    const requests = checks.map(({ userId, request }) => {
      if (request.scope.organizationId !== snapshot.organizationId) {
        throw new Error("Foreign IAM policy scope");
      }
      return [`user:${userId}`, domainOf(request.scope), request.resource, request.action];
    });
    const results = await enforcer.batchEnforce(requests);
    if (results.length !== checks.length || results.some((result) => typeof result !== "boolean")) {
      throw new Error("Invalid Casbin response");
    }
    return results;
  }
  return Object.freeze({
    allowsMany,
    allows: async (check: Check) => (await allowsMany([check]))[0]!,
  });
}
