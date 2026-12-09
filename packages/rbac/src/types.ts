/**
 * RBAC Types - public types for external use
 */

// Domain types
export type OrgDomain = "org";
export type ProjectDomain = `project:${string}`;
export type Domain = OrgDomain | ProjectDomain;

// Role names
export type OrgRoleName = "admin" | "member";
export type ProjectRoleName = "viewer" | "manager" | "admin";

// Generic permission (for runtime)
// Note: Permission is now defined in definitions.ts with action: Action
// This is kept for backwards compatibility with runtime code
export type RuntimePermission = {
  resource: string;
  action: string;
};

// Policy for access check
export type Policy = {
  subject: string;
  domain: Domain;
  resource: string;
  action: string;
};
