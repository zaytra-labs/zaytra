/**
 * Zod validators for RBAC permissions
 */
import { z } from "zod";
import { Resources, type Action } from "./definitions.js";
import {
  findResource,
  listResources,
  snapshotRbacCatalog,
  type RbacCatalog,
  type RegisteredResourceName,
} from "./registry.js";

// Action enum for validation
const ActionSchema = z.enum(["read", "write", "admin"]);

const PermissionSchema = (domain: "org" | "project") =>
  z.object({
    resource: z
      .string()
      .refine(
        (resource) => listResources(domain).some(([name]) => name === resource),
        `Unknown ${domain} resource`,
      ),
    action: ActionSchema,
  });

// Project domain format: project:<uuid>
const ProjectDomainSchema = z
  .string()
  .regex(/^project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, {
    message: "Project domain must be in format 'project:<uuid>'",
  });

// Org permissions schema
const OrgDomainPermissionsSchema = z.object({
  domain: z.literal("org"),
  permissions: z.array(PermissionSchema("org")).min(1),
});

// Project permissions schema
const ProjectDomainPermissionsSchema = z.object({
  domain: ProjectDomainSchema,
  permissions: z.array(PermissionSchema("project")).min(1),
});

// Domain permissions validation
const DomainPermissionsSchema = z.union([
  OrgDomainPermissionsSchema,
  ProjectDomainPermissionsSchema,
]);

export type DomainPermissions = z.infer<typeof DomainPermissionsSchema>;

export type ValidationResult<T> = { success: true; data: T } | { success: false; errors: string[] };

/**
 * Validates domain permissions input
 * @param input - The input to validate
 * @returns Validation result with parsed data or errors
 */
export function validateDomainPermissions(input: unknown): ValidationResult<DomainPermissions> {
  const result = DomainPermissionsSchema.safeParse(input);

  if (result.success) {
    return { success: true, data: result.data };
  }

  return {
    success: false,
    errors: result.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`),
  };
}

// ============ Authorization Request Validation ============

/** Platform org resources */
export const OrgResources = Object.keys(Resources.org) as Array<keyof typeof Resources.org>;

/** Platform project resources */
export const ProjectResources = Object.keys(Resources.project) as Array<
  keyof typeof Resources.project
>;

/** Platform resources; services add theirs through `registerRbacContribution`. */
export const AllResources = [...OrgResources, ...ProjectResources] as const;

/** Resource type: platform resources plus the names in `RbacResourceRegistry`. */
export type ResourceName = (typeof AllResources)[number] | RegisteredResourceName;

/** Get valid actions for a resource */
export function getActionsForResource(resource: ResourceName): readonly string[] {
  return findResource(resource)?.actions ?? [];
}

/** Authorization request input */
export interface AuthorizeInput {
  domain: string;
  resource: string;
  action: string;
}

/** Validated authorization request */
export interface ValidatedAuthorizeInput {
  domain: "org" | `project:${string}`;
  resource: ResourceName;
  action: Action;
}

/** Reads normalize only hexadecimal digits. Write schemas require canonical input. */
export function normalizeReadDomain(domain: string): ValidatedAuthorizeInput["domain"] | null {
  if (domain === "org") {
    return domain;
  }
  if (
    !/^project:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
      domain,
    )
  ) {
    return null;
  }
  return `project:${domain.slice(8).toLowerCase()}`;
}

export function validateAuthorizeInput(
  input: AuthorizeInput,
  catalog: RbacCatalog = snapshotRbacCatalog(),
): ValidationResult<ValidatedAuthorizeInput> {
  const { resource, action } = input;
  const domain = normalizeReadDomain(input.domain);
  if (!domain) {
    return { success: false, errors: ['Expected "org" or "project:<uuid>"'] };
  }
  const definition = catalog.findResource(resource);
  if (!definition || (domain !== "org" && !resource.startsWith("project."))) {
    return { success: false, errors: ["Invalid resource for this domain"] };
  }
  if (!definition.actions.includes(action as Action)) {
    return { success: false, errors: ["Invalid action for this resource"] };
  }
  return {
    success: true,
    data: { domain, resource: resource as ResourceName, action: action as Action },
  };
}
