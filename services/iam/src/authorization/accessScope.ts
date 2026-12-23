import type { Action, Domain, ResourceName } from "@zaytra/rbac";

/** Internal references after input validation. The caller still verifies the session and live scope. */
export type AccessScope =
  | { readonly kind: "org"; readonly organizationId: string }
  | { readonly kind: "project"; readonly organizationId: string; readonly projectId: string };

/** OrganizationMember identifies iam.organization_member.id for a platform user (iam.user.id). */
export type MembershipRef = Readonly<{
  organizationId: string;
  userId: string;
  membershipId: string;
}>;

export type RoleRef = Readonly<{ scope: AccessScope; roleId: string }>;

/** GraphQL Member identifies iam.user_role.id until this particular assignment is revoked. */
export type AssignmentRef = Readonly<{
  scope: AccessScope;
  userId: string;
  assignmentId: string;
}>;

export type AccessRequest = Readonly<{
  scope: AccessScope;
  resource: ResourceName;
  action: Action;
}>;

/** Callers cannot supply a domain independently of the verified project. */
export function domainOf(scope: AccessScope): Domain {
  return scope.kind === "org" ? "org" : `project:${scope.projectId.toLowerCase()}`;
}

export function projectDomainId(domain: string) {
  return /^project:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(domain)
    ? domain.slice(8)
    : null;
}

/** Construct a canonical key. Readiness is established by the tenant snapshot. */
export function scopeOf(organizationId: string, domain: string): AccessScope {
  if (domain === "org") {
    return { kind: "org", organizationId };
  }
  const projectId = projectDomainId(domain);
  if (!projectId) {
    throw new Error("Invalid role domain");
  }
  return { kind: "project", organizationId, projectId };
}
