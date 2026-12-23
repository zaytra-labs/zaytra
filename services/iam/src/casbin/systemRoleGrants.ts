import { domainOf, projectDomainId } from "../authorization/accessScope.js";
import type { RoleFact } from "../authorization/authorizationSnapshot.js";
import type { RbacCatalog, RbacGrant } from "@zaytra/rbac";

function kindOf(domain: string) {
  if (domain === "org") {
    return "organization";
  }
  if (projectDomainId(domain)) {
    return "project";
  }
  throw new Error("Invalid system role domain");
}

export function systemRolePermissions(
  catalog: RbacCatalog,
  domain: string,
  name: string,
): readonly RbacGrant[] {
  const grants = catalog.grants(kindOf(domain), name);
  if (!grants) {
    throw new Error("Unknown IAM system role");
  }
  return grants;
}

export function isSystemRole(catalog: RbacCatalog, domain: string, name: string): boolean {
  return catalog.grants(kindOf(domain), name) !== undefined;
}

/** Never silently narrow the set when displaying or delegating a role. */
export function declaredPermissions(catalog: RbacCatalog, role: RoleFact): readonly RbacGrant[] {
  return role.isSystem
    ? systemRolePermissions(catalog, domainOf(role.scope), role.name)
    : role.permissions;
}
