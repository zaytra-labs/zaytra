/**
 * Runtime RBAC catalog: the platform resources and roles from `definitions.ts` plus the resources
 * and role grants that services contribute through their declarations.
 */
import { operatorRoles, type OperatorContribution } from "./operator.js";
import { createHash } from "node:crypto";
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
  readonly operator?: OperatorContribution;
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

type RoleKind = "organization" | "project";
type ResourceEntry = readonly [string, RbacResourceDefinition];

export interface RbacCatalog {
  operatorCapabilities(role: string): readonly string[] | undefined;
  /** Changes with the model, resources, actions and effective system grants. */
  readonly fingerprint: string;
  findResource(resource: string): RbacResourceDefinition | undefined;
  resources(domain: RbacDomainKind): readonly ResourceEntry[];
  roleNames(kind: RoleKind): readonly string[];
  grants(kind: RoleKind, name: string): readonly RbacGrant[] | undefined;
}

function domainOf(resource: string): RbacDomainKind {
  if (resource.includes("*") || /[\s\0]/.test(resource)) {
    throw new Error(`RBAC resource "${resource}" must be an exact name`);
  }
  if (resource.startsWith("org.") && resource.length > 4) {
    return "org";
  }
  if (resource.startsWith("project.") && resource.length > 8) {
    return "project";
  }
  throw new Error(`RBAC resource "${resource}" must start with "org." or "project."`);
}

function byName([left]: readonly [string, unknown], [right]: readonly [string, unknown]) {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/** Build an isolated catalog, resolving grants only after collecting all resources. */
export function createRbacCatalog(
  contributions: readonly RbacContributionInput[] = [],
): RbacCatalog {
  const operators = operatorRoles(
    contributions.flatMap((entry) => (entry.operator ? [entry.operator] : [])),
  );
  const definitions = new Map<string, RbacResourceDefinition>();
  const resources = { org: [] as ResourceEntry[], project: [] as ResourceEntry[] };
  const roles = {
    organization: new Map<string, readonly RbacGrant[]>(),
    project: new Map<string, readonly RbacGrant[]>(),
  };
  const inputs = [
    { resources: { ...Resources.org, ...Resources.project }, roleGrants: Roles },
    ...contributions,
  ];
  for (const input of inputs) {
    for (const [resource, definition] of Object.entries(input.resources ?? {})) {
      const domain = domainOf(resource);
      if (definitions.has(resource)) {
        throw new Error(`RBAC resource "${resource}" is already registered`);
      }
      const { displayName, description } = definition;
      if (
        typeof displayName !== "string" ||
        typeof description !== "string" ||
        ("actions" in definition && JSON.stringify(definition.actions) !== JSON.stringify(Actions))
      ) {
        throw new Error(`Invalid RBAC definition for "${resource}"`);
      }
      const copy = Object.freeze({
        displayName,
        description,
        actions: Object.freeze([...Actions]),
      });
      definitions.set(resource, copy);
      resources[domain].push(Object.freeze([resource, copy] as const));
    }
  }
  for (const entries of Object.values(resources)) {
    Object.freeze(entries.sort(byName));
  }

  for (const input of inputs) {
    for (const [kind, byRole] of Object.entries(input.roleGrants ?? {})) {
      if (kind !== "organization" && kind !== "project") {
        throw new Error(`Invalid RBAC role kind "${kind}"`);
      }
      for (const [role, grants] of Object.entries(byRole) as [string, readonly RbacGrant[]][]) {
        if (!Object.hasOwn(Roles[kind], role)) {
          throw new Error(`RBAC role "${kind}.${role}" does not exist`);
        }
        const pairs = new Map<string, RbacGrant>();
        for (const { resource, action } of [...(roles[kind].get(role) ?? []), ...grants]) {
          const definition = definitions.get(resource);
          if (!definition) {
            throw new Error(`RBAC grant references unknown resource "${resource}"`);
          }
          const domain = domainOf(resource);
          if (
            !definition.actions.includes(action) ||
            (kind === "project" && domain !== "project") ||
            (kind === "organization" && role !== "admin" && domain !== "org")
          ) {
            throw new Error(`Invalid grant for RBAC role "${kind}.${role}"`);
          }
          pairs.set(`${resource}\0${action}`, Object.freeze({ resource, action }));
        }
        roles[kind].set(
          role,
          Object.freeze([...pairs.entries()].sort(byName).map(([, grant]) => grant)),
        );
      }
    }
  }
  const names = {
    organization: Object.freeze([...roles.organization.keys()]),
    project: Object.freeze([...roles.project.keys()]),
  };
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        "rbac-exact-v1",
        [...resources.org, ...resources.project].map(([key, value]) => [key, value.actions]),
        [...roles.organization].sort(byName),
        [...roles.project].sort(byName),
      ]),
    )
    .digest("hex");
  return Object.freeze({
    fingerprint,
    operatorCapabilities: (role: string) => operators.get(role),
    findResource: (resource: string) => definitions.get(resource),
    resources: (domain: RbacDomainKind) => resources[domain],
    roleNames: (kind: RoleKind) => names[kind],
    grants: (kind: RoleKind, name: string) => roles[kind].get(name),
  });
}

const contributors = new Map<string, RbacContributionInput>();
let current = createRbacCatalog();

/** A failed contribution must leave the running catalog intact. */
export function registerRbacContribution(service: string, input: RbacContributionInput): void {
  if (contributors.has(service)) {
    return;
  }
  const copy = structuredClone(input);
  const next = createRbacCatalog([...contributors.values(), copy]);
  contributors.set(service, copy);
  current = next;
}

export function snapshotRbacCatalog(): RbacCatalog {
  return current;
}

export function findResource(resource: string): RbacResourceDefinition | undefined {
  return current.findResource(resource);
}

export function listResources(domain: RbacDomainKind): readonly [string, RbacResourceDefinition][] {
  return current.resources(domain).map(([name, definition]) => [name, definition]);
}

export function roleGrants(kind: RoleKind): ReadonlyMap<string, readonly RbacGrant[]> {
  return new Map(current.roleNames(kind).map((name) => [name, current.grants(kind, name)!]));
}
