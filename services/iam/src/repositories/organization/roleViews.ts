import { Actions, type RbacCatalog } from "@zaytra/rbac";
import { systemRolePermissions } from "../../casbin/systemRoleGrants.js";
import type { AccessScope } from "../../authorization/accessScope.js";
import type { RoleSelector } from "../../authorization/authorizationSnapshot.js";
import type { Role } from "../models/authorization.js";

export type RoleViewKey = RoleSelector | { kind: "domain"; scope: AccessScope };
export interface RoleView extends Role {
  permissions: Array<{ resource: string; actions: string[] }>;
}

export function groupRoleViews(
  rows: readonly { role: Role; resource: string | null; action: string | null }[],
  catalog: RbacCatalog,
): RoleView[] {
  const roles = new Map<string, { role: Role; permissions: Map<string, Set<string>> }>();
  function add(map: Map<string, Set<string>>, resource: string, action: string) {
    if (!Actions.some((value) => value === action)) {
      throw new Error("Invalid declared action");
    }
    const actions = map.get(resource) ?? new Set<string>();
    actions.add(action);
    map.set(resource, actions);
  }
  for (const { role, resource, action } of rows) {
    let entry = roles.get(role.id);
    if (!entry) {
      entry = { role, permissions: new Map() };
      roles.set(role.id, entry);
      if (role.isSystem) {
        for (const grant of systemRolePermissions(catalog, role.domain, role.name)) {
          add(entry.permissions, grant.resource, grant.action);
        }
      }
    }
    if (!role.isSystem && resource !== null && action !== null) {
      add(entry.permissions, resource, action);
    }
  }
  return [...roles.values()].map(({ role, permissions }) => ({
    ...role,
    permissions: [...permissions].map(([resource, actions]) => ({
      resource,
      actions: Actions.filter((a) => actions.has(a)),
    })),
  }));
}
