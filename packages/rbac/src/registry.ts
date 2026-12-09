/**
 * Runtime RBAC catalog: the platform resources and roles from `definitions.ts` plus the resources
 * and role grants that services contribute through their declarations.
 */
import { Actions, Resources, Roles, type Action } from "./definitions.js";

export type RbacDomainKind = "org" | "project";

export interface RbacResourceDefinition {
  readonly actions: readonly Action[];
  readonly displayName: string;
  readonly description: string;
}

export interface RbacGrant {
  readonly resource: string;
  readonly action: Action;
}

/** Resources and built-in role grants a service adds to the platform catalog. */
export interface RbacContributionInput {
  readonly resources?: Readonly<
    Record<string, { readonly displayName: string; readonly description: string }>
  >;
  readonly roleGrants?: Readonly<
    Partial<Record<"organization" | "project", Readonly<Record<string, readonly RbacGrant[]>>>>
  >;
}

/**
 * Resource names contributed by services. Extend it through declaration merging so that
 * `@Authorize` and resolvers accept the new names at compile time. A client project augments
 * `zaytra/rbac`; platform code inside the monorepo augments `@zaytra/rbac`:
 *
 * ```typescript
 * declare module "zaytra/rbac" {
 *   interface RbacResourceRegistry {
 *     "project.invoices": true;
 *   }
 * }
 * ```
 */
// oxlint-disable-next-line no-empty-interface
export interface RbacResourceRegistry {}

export type RegisteredResourceName = Extract<keyof RbacResourceRegistry, string>;

const resources: Record<RbacDomainKind, Map<string, RbacResourceDefinition>> = {
  org: new Map(Object.entries(Resources.org)),
  project: new Map(Object.entries(Resources.project)),
};
const roles: Record<"organization" | "project", Map<string, RbacGrant[]>> = {
  organization: new Map(Object.entries(Roles.organization).map(([name, g]) => [name, [...g]])),
  project: new Map(Object.entries(Roles.project).map(([name, g]) => [name, [...g]])),
};
const contributors = new Set<string>();

function domainOf(resource: string): RbacDomainKind {
  if (resource.startsWith("org.")) return "org";
  if (resource.startsWith("project.")) return "project";
  throw new Error(`RBAC resource "${resource}" must start with "org." or "project."`);
}

/**
 * Adds a service's resources and role grants. Registering the same service twice is a no-op, so
 * every runtime may register all configured services at startup.
 */
export function registerRbacContribution(service: string, input: RbacContributionInput): void {
  if (contributors.has(service)) return;
  for (const [resource, definition] of Object.entries(input.resources ?? {})) {
    const domain = domainOf(resource);
    if (resources[domain].has(resource))
      throw new Error(`RBAC resource "${resource}" is already registered`);
    resources[domain].set(resource, { actions: Actions, ...definition });
  }
  for (const [kind, byRole] of Object.entries(input.roleGrants ?? {}) as [
    "organization" | "project",
    Readonly<Record<string, readonly RbacGrant[]>>,
  ][]) {
    for (const [role, grants] of Object.entries(byRole)) {
      const target = roles[kind].get(role);
      if (!target) throw new Error(`RBAC role "${kind}.${role}" does not exist`);
      for (const grant of grants) {
        if (!findResource(grant.resource))
          throw new Error(`RBAC grant references unknown resource "${grant.resource}"`);
        target.push(grant);
      }
    }
  }
  contributors.add(service);
}

export function findResource(resource: string): RbacResourceDefinition | undefined {
  return resources.org.get(resource) ?? resources.project.get(resource);
}

export function listResources(domain: RbacDomainKind): readonly [string, RbacResourceDefinition][] {
  return [...resources[domain].entries()];
}

/** Built-in role grants, including the grants contributed by services. */
export function roleGrants(
  kind: "organization" | "project",
): ReadonlyMap<string, readonly RbacGrant[]> {
  return roles[kind];
}
