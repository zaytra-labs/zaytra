/**
 * Zod validators for RBAC permissions
 */
import { z } from "zod";
import { Resources } from "./definitions.js";
import { findResource, listResources, type RegisteredResourceName } from "./registry.js";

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
  .regex(/^project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, {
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
  action: string;
}

/**
 * Validates authorization request parameters.
 * Checks that:
 * - domain is valid ("org" or "project:uuid")
 * - resource is valid for the domain (org.* for org, project.* for project)
 * - action is valid for the resource
 */
export function validateAuthorizeInput(
  input: AuthorizeInput,
): ValidationResult<ValidatedAuthorizeInput> {
  const errors: string[] = [];
  const { domain, resource, action } = input;

  // Validate domain
  const isOrgDomain = domain === "org";
  const isProjectDomain =
    /^project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(domain);

  if (!isOrgDomain && !isProjectDomain) {
    errors.push(`Invalid domain "${domain}". Must be "org" or "project:<uuid>"`);
  }

  // Validate resource exists
  const known = findResource(resource) !== undefined;
  const isOrgResource = known && resource.startsWith("org.");
  const isProjectResource = known && resource.startsWith("project.");

  if (!known) {
    const valid = [...listResources("org"), ...listResources("project")].map(([name]) => name);
    errors.push(`Invalid resource "${resource}". Valid resources: ${valid.join(", ")}`);
  }

  // Validate resource matches domain
  if (isOrgDomain && !isOrgResource && isProjectResource) {
    // Org domain can access project resources (org admin)
  } else if (isProjectDomain && isOrgResource) {
    errors.push(`Resource "${resource}" is not valid for project domain. Use project.* resources`);
  }

  // Validate action for resource
  if (isOrgResource || isProjectResource) {
    const validActions = getActionsForResource(resource as ResourceName);
    if (!validActions.includes(action)) {
      errors.push(
        `Invalid action "${action}" for resource "${resource}". Valid actions: ${validActions.join(", ")}`,
      );
    }
  }

  if (errors.length > 0) {
    return { success: false, errors };
  }

  return {
    success: true,
    data: {
      domain: domain as "org" | `project:${string}`,
      resource: resource as ResourceName,
      action,
    },
  };
}
