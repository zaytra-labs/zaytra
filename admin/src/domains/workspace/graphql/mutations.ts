import { gql } from "@apollo/client";
import {
  USER_FRAGMENT,
  AUTH_TOKEN_FRAGMENT,
  USER_ERROR_FRAGMENT,
  ORGANIZATION_FRAGMENT,
  ROLE_FRAGMENT,
  PROJECT_FRAGMENT,
  PROJECT_BASIC_FRAGMENT,
} from "./fragments";

/**
 * GraphQL mutations for workspace domain.
 * Covers authentication, user, organization, role, and member mutations.
 */

// ============================================
// Authentication Mutations
// ============================================

/**
 * Sign up a new user with email and password.
 * Returns the created user and authentication tokens.
 */
export const SIGN_UP_MUTATION = gql`
  mutation WorkspaceSignUp($input: UserSignUpInput!) {
    authMutation {
      signUp(input: $input) {
        user {
          ...UserFields
        }
        token {
          ...AuthTokenFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_FRAGMENT}
  ${AUTH_TOKEN_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Sign in with email and password.
 * Returns the authenticated user and tokens.
 */
export const SIGN_IN_MUTATION = gql`
  mutation WorkspaceSignIn($input: UserSignInInput!) {
    authMutation {
      signIn(input: $input) {
        user {
          ...UserFields
        }
        token {
          ...AuthTokenFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_FRAGMENT}
  ${AUTH_TOKEN_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Sign out the current user.
 * Can optionally sign out from all sessions.
 */
export const SIGN_OUT_MUTATION = gql`
  mutation WorkspaceSignOut($input: UserSignOutInput!) {
    authMutation {
      signOut(input: $input) {
        success
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Refresh access token using refresh token.
 * Returns new tokens.
 */
export const TOKEN_REFRESH_MUTATION = gql`
  mutation WorkspaceTokenRefresh($input: UserTokenRefreshInput!) {
    authMutation {
      tokenRefresh(input: $input) {
        token {
          ...AuthTokenFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${AUTH_TOKEN_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

// ============================================
// User Mutations
// ============================================

/**
 * Update the current user's profile.
 * Can update firstName, lastName, and locale.
 */
export const UPDATE_PROFILE_MUTATION = gql`
  mutation WorkspaceUpdateProfile($input: UserUpdateProfileInput!) {
    userMutation {
      userUpdate(operations: { profile: $input }) {
        user {
          ...UserFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Update the current user's email address.
 */
export const UPDATE_EMAIL_MUTATION = gql`
  mutation WorkspaceUpdateEmail($input: UserUpdateEmailInput!) {
    userMutation {
      userUpdate(operations: { email: $input }) {
        user {
          ...UserFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Update the current user's password.
 * Requires current password for verification.
 */
export const UPDATE_PASSWORD_MUTATION = gql`
  mutation WorkspaceUpdatePassword($input: UserUpdatePasswordInput!) {
    userMutation {
      userUpdate(operations: { password: $input }) {
        operationResults {
          applied
          errors {
            ...UserErrorFields
          }
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

// ============================================
// Organization Mutations
// ============================================

/**
 * Create a new organization.
 * Current user becomes the owner automatically.
 */
export const CREATE_ORGANIZATION_MUTATION = gql`
  mutation CreateOrganization($input: OrganizationCreateInput!) {
    organizationMutation {
      organizationCreate(input: $input) {
        organization {
          ...OrganizationFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${ORGANIZATION_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Update an existing organization.
 * Requires admin or owner permission.
 */
export const UPDATE_ORGANIZATION_MUTATION = gql`
  mutation UpdateOrganization($organizationId: ID!, $operations: OrganizationUpdateInput!) {
    organizationMutation {
      organizationUpdate(organizationId: $organizationId, operations: $operations) {
        organization {
          ...OrganizationFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${ORGANIZATION_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Delete an organization.
 * Only the owner can delete the organization.
 */
export const DELETE_ORGANIZATION_MUTATION = gql`
  mutation DeleteOrganization($organizationId: ID!) {
    organizationMutation {
      organizationDelete(organizationId: $organizationId) {
        deletedOrganizationId
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Transfer organization ownership to another admin.
 * Only the current owner can transfer ownership.
 */
export const TRANSFER_OWNERSHIP_MUTATION = gql`
  mutation TransferOwnership($organizationId: ID!, $input: OrganizationOwnershipOperationInput!) {
    organizationMutation {
      organizationUpdate(organizationId: $organizationId, operations: { ownership: $input }) {
        operationResults {
          applied
          errors {
            ...UserErrorFields
          }
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

// ============================================
// Member Mutations
// ============================================

/**
 * Invite a new member to the organization.
 * Sends an invitation email to the specified address.
 */
export const INVITE_MEMBER_MUTATION = gql`
  mutation InviteMember($organizationId: ID!, $input: MemberInviteInput!) {
    organizationMutation {
      organizationUpdate(
        organizationId: $organizationId
        operations: { members: [{ action: INVITE, invite: $input }] }
      ) {
        operationResults {
          applied
          entityId
          errors {
            ...UserErrorFields
          }
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Remove a member from the organization.
 * Cannot remove the owner.
 */
export const REMOVE_MEMBER_MUTATION = gql`
  mutation RemoveMember($organizationId: ID!, $input: MemberRemoveInput!) {
    organizationMutation {
      organizationUpdate(
        organizationId: $organizationId
        operations: { members: [{ action: REMOVE, remove: $input }] }
      ) {
        operationResults {
          applied
          entityId
          errors {
            ...UserErrorFields
          }
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Change a member's role in a specific domain.
 * Owner's role cannot be changed.
 */
export const CHANGE_MEMBER_ROLE_MUTATION = gql`
  mutation ChangeMemberRole($organizationId: ID!, $input: MemberRoleChangeInput!) {
    organizationMutation {
      organizationUpdate(
        organizationId: $organizationId
        operations: { members: [{ action: CHANGE_ROLE, changeRole: $input }] }
      ) {
        operationResults {
          applied
          entityId
          errors {
            ...UserErrorFields
          }
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Remove member's access from a specific domain.
 */
export const REMOVE_MEMBER_ACCESS_MUTATION = gql`
  mutation RemoveMemberAccess($organizationId: ID!, $input: MemberAccessRemoveInput!) {
    organizationMutation {
      organizationUpdate(
        organizationId: $organizationId
        operations: { members: [{ action: REMOVE_ACCESS, removeAccess: $input }] }
      ) {
        operationResults {
          applied
          errors {
            ...UserErrorFields
          }
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

// ============================================
// Role Mutations
// ============================================

/**
 * Create a new custom role.
 * Requires admin permission.
 */
export const CREATE_ROLE_MUTATION = gql`
  mutation CreateRole($input: RoleCreateInput!) {
    roleMutation {
      roleCreate(input: $input) {
        role {
          ...RoleFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${ROLE_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Update an existing role.
 * System roles cannot be modified.
 */
export const UPDATE_ROLE_MUTATION = gql`
  mutation UpdateRole($organizationId: ID!, $roleId: ID!, $operations: RoleUpdateInput!) {
    roleMutation {
      roleUpdate(organizationId: $organizationId, roleId: $roleId, operations: $operations) {
        role {
          ...RoleFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${ROLE_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Delete a custom role.
 * System roles and roles with assigned users cannot be deleted.
 */
export const DELETE_ROLE_MUTATION = gql`
  mutation DeleteRole($organizationId: ID!, $roleId: ID!) {
    roleMutation {
      roleDelete(organizationId: $organizationId, roleId: $roleId) {
        deletedRoleId
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

// ============================================
// Project Mutations
// ============================================

/**
 * Create a new project within an organization.
 * Requires project:create permission.
 */
export const CREATE_PROJECT_MUTATION = gql`
  mutation CreateProject($input: ProjectCreateInput!) {
    projectMutation {
      projectCreate(input: $input) {
        project {
          ...ProjectBasicFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${PROJECT_BASIC_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Update project settings.
 * Requires project:write permission.
 */
export const UPDATE_PROJECT_MUTATION = gql`
  mutation UpdateProject($projectId: ID!, $operations: ProjectUpdateInput!) {
    projectMutation {
      projectUpdate(projectId: $projectId, operations: $operations) {
        project {
          ...ProjectFields
        }
        operationResults {
          type
          applied
          errors {
            ...UserErrorFields
          }
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${PROJECT_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Delete a project.
 * Requires project:admin permission.
 */
export const DELETE_PROJECT_MUTATION = gql`
  mutation DeleteProject($projectId: ID!) {
    projectMutation {
      projectDelete(projectId: $projectId) {
        deletedProjectId
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;
