import { gql } from "@apollo/client";
import {
  MEMBER_FRAGMENT,
  USER_ERROR_FRAGMENT,
  ORGANIZATION_BASIC_FRAGMENT,
  ORGANIZATION_FRAGMENT,
  ROLE_FRAGMENT,
  PROJECT_FRAGMENT,
  PROJECT_BASIC_FRAGMENT,
} from "./fragments";

// Organization Mutations
// ============================================

/**
 * Create a new organization.
 * Current user becomes the owner automatically.
 * `membership` is not selected: this request has no access context of the new organization yet.
 */
export const CREATE_ORGANIZATION_MUTATION = gql`
  mutation CreateOrganization($input: OrganizationCreateInput!) {
    organizationCreate(input: $input) {
      organization {
        ...OrganizationBasicFields
      }
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${ORGANIZATION_BASIC_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Update an existing organization.
 * Requires admin or owner permission.
 */
export const UPDATE_ORGANIZATION_MUTATION = gql`
  mutation UpdateOrganization($organizationId: ID!, $operations: OrganizationUpdateInput!) {
    organizationUpdate(organizationId: $organizationId, operations: $operations) {
      operationResults {
        applied
        entityId
        errors {
          ...UserErrorFields
        }
      }
      organization {
        ...OrganizationFields
      }
      userErrors {
        ...UserErrorFields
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
  mutation DeleteOrganization($organizationId: ID!, $handle: String!, $commandKey: String!) {
    organizationDelete(organizationId: $organizationId, handle: $handle, commandKey: $commandKey) {
      organizationId
      state
      requestId
      cutoffAt
      purgeDeadlineAt
      lifecycleGeneration
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

export const TRANSFER_OWNERSHIP_MUTATION = gql`
  mutation ProposeOwnership($organizationId: ID!, $recipientId: ID!, $commandKey: String!) {
    proposeOwnership(
      organizationId: $organizationId
      recipientId: $recipientId
      commandKey: $commandKey
    ) {
      proposalId
      userErrors {
        code
        message
        field
      }
    }
  }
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
    organizationUpdate(
      organizationId: $organizationId
      operations: { members: [{ action: INVITE, invite: $input }] }
    ) {
      operationResults {
        applied
        entityId
        member {
          ...MemberFields
        }
        errors {
          ...UserErrorFields
        }
      }
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${MEMBER_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Remove a member from the organization.
 * Cannot remove the owner.
 */
export const REMOVE_MEMBER_MUTATION = gql`
  mutation RemoveMember($organizationId: ID!, $input: MemberRemoveInput!) {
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
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Change a member's role in a specific domain.
 * Owner's role cannot be changed.
 */
export const CHANGE_MEMBER_ROLE_MUTATION = gql`
  mutation ChangeMemberRole($organizationId: ID!, $input: MemberRoleChangeInput!) {
    organizationUpdate(
      organizationId: $organizationId
      operations: { members: [{ action: CHANGE_ROLE, changeRole: $input }] }
    ) {
      operationResults {
        applied
        entityId
        member {
          ...MemberFields
        }
        errors {
          ...UserErrorFields
        }
      }
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${MEMBER_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Remove member's access from a specific domain.
 */
export const REMOVE_MEMBER_ACCESS_MUTATION = gql`
  mutation RemoveMemberAccess($organizationId: ID!, $input: MemberAccessRemoveInput!) {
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
  mutation CreateRole($organizationId: ID!, $input: RoleCreateInput!) {
    organizationUpdate(
      organizationId: $organizationId
      operations: { roles: [{ action: CREATE, create: $input }] }
    ) {
      operationResults {
        position
        type
        applied
        entityId
        role {
          ...RoleFields
        }
        errors {
          ...UserErrorFields
        }
      }
      userErrors {
        ...UserErrorFields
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
    organizationUpdate(
      organizationId: $organizationId
      operations: {
        roles: [{ action: UPDATE, update: { roleId: $roleId, operations: $operations } }]
      }
    ) {
      operationResults {
        position
        type
        applied
        entityId
        role {
          ...RoleFields
        }
        errors {
          ...UserErrorFields
        }
      }
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${ROLE_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Delete a custom role.
 * Deleting a custom role also removes its assignments in this organization.
 */
export const DELETE_ROLE_MUTATION = gql`
  mutation DeleteRole($organizationId: ID!, $roleId: ID!) {
    organizationUpdate(
      organizationId: $organizationId
      operations: { roles: [{ action: DELETE, delete: { roleId: $roleId } }] }
    ) {
      operationResults {
        position
        type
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
    projectCreate(input: $input) {
      project {
        ...ProjectBasicFields
      }
      userErrors {
        ...UserErrorFields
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
  ${PROJECT_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Delete a project.
 * Requires project:admin permission.
 */
export const DELETE_PROJECT_MUTATION = gql`
  mutation DeleteProject($projectId: ID!, $commandKey: String!) {
    projectDelete(projectId: $projectId, commandKey: $commandKey) {
      projectId
      state
      requestId
      cutoffAt
      purgeDeadlineAt
      lifecycleGeneration
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

export const GRANT_MEMBER_ACCESS_MUTATION = gql`
  mutation GrantMemberAccess($organizationId: ID!, $input: MemberAccessGrantInput!) {
    organizationUpdate(
      organizationId: $organizationId
      operations: { members: [{ action: GRANT_ACCESS, grantAccess: $input }] }
    ) {
      operationResults {
        applied
        entityId
        member {
          ...MemberFields
        }
        errors {
          ...UserErrorFields
        }
      }
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${MEMBER_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;
