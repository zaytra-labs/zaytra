export type { OperatorContribution } from "./operator.js";
export { Resources, Roles, RolesMeta, RBAC, Actions } from "./definitions.js";
export type { Action, Permission } from "./definitions.js";
export {
  validateDomainPermissions,
  normalizeReadDomain,
  validateAuthorizeInput,
  getActionsForResource,
  OrgResources,
  ProjectResources,
  AllResources,
} from "./validators.js";

export type {
  Domain,
  OrgDomain,
  ProjectDomain,
  OrgRoleName,
  ProjectRoleName,
  RuntimePermission,
} from "./types.js";
export type {
  DomainPermissions,
  ValidationResult,
  AuthorizeInput,
  ValidatedAuthorizeInput,
  ResourceName,
} from "./validators.js";
export type { RoleMeta } from "./definitions.js";
export {
  createRbacCatalog,
  snapshotRbacCatalog,
  type RbacCatalog,
  registerRbacContribution,
  findResource,
  listResources,
  roleGrants,
  type RbacContributionInput,
  type RbacDomainKind,
  type RbacGrant,
  type RbacResourceDefinition,
  type RbacResourceRegistry,
  type RegisteredResourceName,
} from "./registry.js";

// Authorization types
export type {
  ActionsForResource,
  AuthorizeParams,
  BrokerAuthorizeParams,
  Authorizer,
  ProtectedResourceAuthorizeParams,
  AuthProvider,
  Authorizable,
  BasePolicyOptions,
  LinkedOwnerRef,
  ProtectedResourceRef,
  ServiceLinkedAuthorizationDetails,
} from "./auth.js";
export { ServiceLinkedResourceAuthorizationError } from "./auth.js";
export {
  AdminContextAuthorizer,
  adminContextAllows,
  authorizeAdminContext,
  type AdminAuthorizationContext,
  type AdminAuthorizationPermission,
  type AdminContextAuthorizeInput,
} from "./authorization.js";
export { parseAdminGrant, type AdminGrant } from "./adminGrant.js";
export * from "./metrics.js";
