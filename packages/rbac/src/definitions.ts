/**
 * RBAC Definitions - all domains, resources, and actions in one place
 *
 * Action hierarchy (enforced by Casbin g2):
 *   read  ←  write  ←  admin
 *
 * - "admin" includes "write" and "read"
 * - "write" includes "read"
 * - "read" is read-only
 */

// Unified actions for all resources
export const Actions = ["read", "write", "admin"] as const;
export type Action = (typeof Actions)[number];

// Resource definitions with unified actions
export const Resources = {
  org: {
    "org.profile": {
      actions: Actions,
      displayName: "Profile",
      description: "Organization profile",
    },
    "org.members": {
      actions: Actions,
      displayName: "Members",
      description: "Organization members",
    },
    "org.roles": {
      actions: Actions,
      displayName: "Roles",
      description: "Role management",
    },
    "org.projects": {
      actions: Actions,
      displayName: "Projects",
      description: "Project management",
    },
    "org.access": {
      actions: Actions,
      displayName: "Access",
      description: "Member access to projects",
    },
    "org.applications": {
      actions: Actions,
      displayName: "Applications",
      description: "Application metadata and lifecycle",
    },
    "org.application-auth": {
      actions: Actions,
      displayName: "Application authentication",
      description: "Application realm authentication configuration",
    },
    "org.application-auth-providers": {
      actions: Actions,
      displayName: "Application authentication providers",
      description: "Application social provider configuration and credentials",
    },
    "org.application-oauth-clients": {
      actions: Actions,
      displayName: "Application OAuth clients",
      description: "Application OAuth client lifecycle and secrets",
    },
    "org.application-users": {
      actions: Actions,
      displayName: "Application users",
      description: "Application user security administration",
    },
  },
  project: {
    "project.profile": {
      actions: Actions,
      displayName: "Profile",
      description: "Project profile",
    },
    "project.members": {
      actions: Actions,
      displayName: "Members",
      description: "Project members",
    },
    "project.roles": {
      actions: Actions,
      displayName: "Roles",
      description: "Role management",
    },
    "project.access": {
      actions: Actions,
      displayName: "Access",
      description: "Member permissions in project",
    },
    "project.data": {
      actions: Actions,
      displayName: "Data",
      description: "Project data management",
    },
    "project.audit": {
      actions: Actions,
      displayName: "Audit",
      description: "Project audit trail",
    },
    "project.apps": {
      actions: Actions,
      displayName: "Apps",
      description: "Project App installations",
    },
  },
} as const;

// ============ Types for validation ============

type OrgResource = keyof typeof Resources.org;
type ProjectResource = keyof typeof Resources.project;
type AllResource = OrgResource | ProjectResource;

// Permission with resource and action
export type Permission = {
  resource: AllResource;
  action: Action;
};

export type RoleDefinitions = {
  organization: Record<string, Permission[]>;
  project: Record<string, Permission[]>;
};

// ============ Role definitions ============
// Note: Due to action hierarchy, "write" includes "read", "admin" includes "write" + "read"

export const Roles = {
  organization: {
    admin: [
      { resource: "org.profile", action: "write" }, // write (not admin - delete is owner-only)
      { resource: "org.members", action: "admin" },
      { resource: "org.roles", action: "admin" },
      { resource: "org.projects", action: "admin" },
      { resource: "org.access", action: "admin" },
      { resource: "org.applications", action: "admin" },
      { resource: "org.application-auth", action: "admin" },
      { resource: "org.application-auth-providers", action: "admin" },
      { resource: "org.application-oauth-clients", action: "admin" },
      { resource: "org.application-users", action: "admin" },
      { resource: "project.profile", action: "admin" },
      { resource: "project.members", action: "admin" },
      { resource: "project.roles", action: "admin" },
      { resource: "project.access", action: "admin" },
    ],
    member: [
      { resource: "org.profile", action: "read" },
      { resource: "org.members", action: "read" },
    ],
  },
  project: {
    viewer: [{ resource: "project.profile", action: "read" }],
    manager: [
      { resource: "project.profile", action: "write" },
      { resource: "project.data", action: "write" },
      { resource: "project.audit", action: "read" },
    ],
    admin: [
      { resource: "project.profile", action: "write" }, // write (not admin - delete requires org permission)
      { resource: "project.members", action: "admin" },
      { resource: "project.roles", action: "admin" },
      { resource: "project.access", action: "admin" },
      { resource: "project.data", action: "admin" },
      { resource: "project.audit", action: "admin" },
      { resource: "project.apps", action: "admin" },
    ],
  },
} as const satisfies RoleDefinitions;

// ============ Role metadata ============

export type RoleMeta = {
  displayName: string;
  description: string;
};

export const RolesMeta = {
  organization: {
    admin: {
      displayName: "Administrator",
      description: "Full access to organization and all projects",
    },
    member: {
      displayName: "Member",
      description: "Basic organization member with read-only access",
    },
  },
  project: {
    viewer: {
      displayName: "Viewer",
      description: "Read-only access to project",
    },
    manager: {
      displayName: "Manager",
      description: "Can manage project settings and content",
    },
    admin: {
      displayName: "Administrator",
      description: "Full access to project management",
    },
  },
} as const satisfies {
  organization: Record<keyof typeof Roles.organization, RoleMeta>;
  project: Record<keyof typeof Roles.project, RoleMeta>;
};

// Combined export
export const RBAC = {
  resources: Resources,
  roles: Roles,
  rolesMeta: RolesMeta,
} as const;
