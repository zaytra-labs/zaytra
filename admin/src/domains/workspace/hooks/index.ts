/**
 * Workspace domain hooks.
 * Provides React hooks for all IAM and Project service operations.
 */

// ============================================
// Authentication Hooks
// @deprecated - These hooks have moved to @/domains/auth
// Import from there instead for new code.
// ============================================
export { useSignIn } from "./use-sign-in";
export { useSignUp } from "./use-sign-up";
export { useSignOut } from "./use-sign-out";
export { useTokenRefresh } from "./use-token-refresh";

// ============================================
// User Hooks
// @deprecated useCurrentUser - moved to @/domains/auth
// @deprecated Profile hooks moved to @/domains/profile
// ============================================
export { useCurrentUser } from "./use-current-user";

// ============================================
// Organization Hooks
// ============================================
export { useOrganizations } from "./use-organizations";
export { useOrganization } from "./use-organization";
export { useWorkspace } from "./use-workspace";
export { useCreateOrganization } from "./use-create-organization";
export { useUpdateOrganization } from "./use-update-organization";
export { useDeleteOrganization } from "./use-delete-organization";
export { useTransferOwnership } from "./use-transfer-ownership";

// ============================================
// Project Hooks
// ============================================
export { useProjects } from "./use-projects";
export { useProject } from "./use-project";
export { useCurrentProject } from "./use-current-project";
export { useCreateProject } from "./use-create-project";
export { useUpdateProject } from "./use-update-project";
export { useDeleteProject } from "./use-delete-project";

// ============================================
// Member Hooks
// ============================================
export { useInviteMember } from "./use-invite-member";
export { useRemoveMember } from "./use-remove-member";
export { useChangeMemberRole } from "./use-change-member-role";
export { useRemoveMemberAccess } from "./use-remove-member-access";

// ============================================
// Role Hooks
// ============================================
export { useCreateRole } from "./use-create-role";
export { useUpdateRole } from "./use-update-role";
export { useDeleteRole } from "./use-delete-role";

// ============================================
// Authorization Hooks
// ============================================
export { useAuthorize, useAuthorizeCheck } from "./use-authorize";

export { useProjectAuthorization } from "./use-project-authorization";
