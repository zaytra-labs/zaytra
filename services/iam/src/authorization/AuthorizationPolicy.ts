import { Logger } from "@nestjs/common";
import {
  measureAuthorization,
  validateAuthorizeInput,
  type AdminAuthorizationPermission,
  type RbacCatalog,
  type ResourceName,
} from "@zaytra/rbac";
import { createEvaluator, type Check, type Evaluator } from "../casbin/CasbinEvaluator.js";
import { domainOf, type AccessScope } from "./accessScope.js";
import {
  pairKey,
  readRoleSelector,
  selectorKey,
  type AssignmentFact,
  type AuthorizationSnapshot,
  type RoleFact,
  type RoleSelector,
  type SubjectFact,
} from "./authorizationSnapshot.js";
import { declaredPermissions } from "../casbin/systemRoleGrants.js";

/** Request-local capability. Scope, permission exceptions and action expansion use the same facts. */
export class AuthorizationPolicy {
  private readonly pairs = new Set<string>();
  private readonly users = new Map<string, SubjectFact | null>();
  private readonly assignments = new Map<string, AssignmentFact>();
  private readonly byId = new Map<string, RoleFact>();
  private readonly byName = new Map<string, RoleFact>();
  private readonly selectors = new Set<string>();
  private readonly projects = new Set<string>();
  private readonly requestedProjects: Set<string>;
  private evaluator?: Promise<Evaluator>;
  readonly disabledGrantCount: number;

  constructor(
    readonly snapshot: AuthorizationSnapshot,
    readonly catalog: RbacCatalog,
  ) {
    this.requestedProjects = new Set(snapshot.coverage.projectIds);
    for (const { scope } of snapshot.coverage.pairs) {
      if (scope.kind === "project") {
        this.requestedProjects.add(scope.projectId);
      }
    }
    for (const role of snapshot.coverage.roleSelectors) {
      if (role.kind === "name" && role.scope.kind === "project") {
        this.requestedProjects.add(role.scope.projectId);
      }
    }
    for (const id of snapshot.coverage.userIds) {
      this.users.set(id, null);
    }
    for (const { userId, scope } of snapshot.coverage.pairs) {
      this.pairs.add(pairKey(userId, domainOf(scope)));
    }
    for (const selector of snapshot.coverage.roleSelectors) {
      this.selectors.add(selectorKey(selector));
    }
    for (const project of snapshot.projects) {
      this.projects.add(project.id);
    }
    for (const subject of snapshot.subjects) {
      this.users.set(subject.userId, subject);
    }
    let disabled = 0;
    for (const role of snapshot.roles) {
      this.byId.set(role.roleId, role);
      this.byName.set(selectorKey({ kind: "name", scope: role.scope, name: role.name }), role);
      for (const grant of declaredPermissions(catalog, role)) {
        if (!catalog.findResource(grant.resource)) {
          disabled++;
        }
      }
    }
    this.disabledGrantCount = disabled;
    if (disabled > 0) {
      Logger.warn(
        { message: "Unknown RBAC resources disabled in snapshot", disabledGrantCount: disabled },
        AuthorizationPolicy.name,
      );
    }
    for (const assignment of snapshot.assignments) {
      this.assignments.set(pairKey(assignment.userId, domainOf(assignment.scope)), assignment);
    }
  }

  subject(userId: string): SubjectFact | null {
    if (!this.users.has(userId)) {
      throw new Error("User outside authorization coverage");
    }
    return this.users.get(userId)!;
  }

  role(input: RoleSelector): RoleFact | null {
    const selector = readRoleSelector(input);
    const key = selectorKey(selector);
    if (!this.selectors.has(key)) {
      throw new Error("Role outside authorization coverage");
    }
    return (selector.kind === "id" ? this.byId.get(selector.roleId) : this.byName.get(key)) ?? null;
  }

  ready(scope: AccessScope) {
    if (scope.organizationId !== this.snapshot.organizationId) {
      throw new Error("Foreign authorization scope");
    }
    if (scope.kind === "org") {
      return true;
    }
    if (this.projects.has(scope.projectId)) {
      return true;
    }
    if (!this.requestedProjects.has(scope.projectId)) {
      throw new Error("Project outside authorization coverage");
    }
    return false;
  }

  assignment(userId: string, scope: AccessScope): AssignmentFact | null {
    this.requirePair(userId, scope);
    return this.assignments.get(pairKey(userId, domainOf(scope))) ?? null;
  }

  assignedRole(assignment: AssignmentFact): RoleFact {
    const role = this.byId.get(assignment.roleId);
    if (!role || domainOf(role.scope) !== domainOf(assignment.scope)) {
      throw new Error("Missing assigned role");
    }
    return role;
  }

  private requirePair(userId: string, scope: AccessScope) {
    if (
      scope.organizationId !== this.snapshot.organizationId ||
      !this.pairs.has(pairKey(userId, domainOf(scope)))
    ) {
      throw new Error("Pair outside authorization coverage");
    }
  }

  async allows(check: Check): Promise<boolean> {
    return (await this.allowsMany([check]))[0]!;
  }

  async allowsMany(checks: readonly Check[]): Promise<readonly boolean[]> {
    const results: boolean[] = checks.map(() => false);
    const evaluate: Check[] = [];
    const positions: number[] = [];
    checks.forEach(({ userId, request }, index) => {
      const { scope, resource, action } = request;
      this.requirePair(userId, scope);
      if (
        !this.ready(scope) ||
        !validateAuthorizeInput({ domain: domainOf(scope), resource, action }, this.catalog).success
      ) {
        return;
      }
      const subject = this.subject(userId);
      if (subject?.membership?.isOwner) {
        results[index] = true;
      } else if (subject?.membership) {
        evaluate.push({ userId, request });
        positions.push(index);
      }
    });
    if (evaluate.length) {
      this.evaluator ??= measureAuthorization("evaluator", () =>
        createEvaluator(this.snapshot, this.catalog),
      );
      const evaluator = await this.evaluator;
      const answers = await measureAuthorization(evaluate.length === 1 ? "single" : "batch", () =>
        evaluator.allowsMany(evaluate),
      );
      positions.forEach((position, i) => {
        results[position] = answers[i]!;
      });
    }
    return results;
  }

  async permissionsFor(
    userId: string,
    projectId?: string,
  ): Promise<readonly AdminAuthorizationPermission[]> {
    const organizationId = this.snapshot.organizationId;
    const scopes: AccessScope[] = [{ kind: "org", organizationId }];
    if (projectId) {
      scopes.push({ kind: "project", organizationId, projectId });
    }
    const checks: Check[] = [];
    for (const scope of scopes) {
      this.requirePair(userId, scope);
      const resources =
        scope.kind === "org"
          ? [...this.catalog.resources("org"), ...this.catalog.resources("project")]
          : this.catalog.resources("project");
      for (const [resource, { actions }] of resources) {
        for (const action of actions) {
          checks.push({ userId, request: { scope, resource: resource as ResourceName, action } });
        }
      }
    }
    const allowed = await measureAuthorization("permissions", () => this.allowsMany(checks));
    return checks.flatMap(({ request: { scope, action, resource } }, i) =>
      allowed[i] ? [{ domain: domainOf(scope), resource, action }] : [],
    );
  }
}
