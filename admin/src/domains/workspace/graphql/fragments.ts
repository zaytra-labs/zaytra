import { gql } from "@apollo/client";
import { USER_BASIC_FRAGMENT, FILE_REF_FRAGMENT } from "@/domains/profile/graphql/fragments";
export {
  USER_BASIC_FRAGMENT,
  FILE_REF_FRAGMENT,
  USER_FRAGMENT,
  USER_ERROR_FRAGMENT,
} from "@/domains/profile/graphql/fragments";

// Role permission fragment
export const ROLE_PERMISSION_FRAGMENT = gql`
  fragment RolePermissionFields on RolePermission {
    resource
    actions
  }
`;

// Role fragment - full role information with permissions
export const ROLE_FRAGMENT = gql`
  fragment RoleFields on Role {
    id
    name
    displayName
    description
    domain
    isSystem
    permissions {
      ...RolePermissionFields
    }
    createdAt
    updatedAt
  }
  ${ROLE_PERMISSION_FRAGMENT}
`;

// Role fragment - minimal info for lists
export const ROLE_BASIC_FRAGMENT = gql`
  fragment RoleBasicFields on Role {
    id
    name
    displayName
    domain
    isSystem
  }
`;

// Member fragment - organization member with user and role info
export const MEMBER_FRAGMENT = gql`
  fragment MemberFields on Member {
    id
    role
    isOwner
    grantedAt
    user {
      ...UserBasicFields
    }
    grantedBy {
      ...UserBasicFields
    }
  }
  ${USER_BASIC_FRAGMENT}
`;

// Resource definition fragment - for role editor
export const RESOURCE_DEFINITION_FRAGMENT = gql`
  fragment ResourceDefinitionFields on ResourceDefinition {
    name
    displayName
    description
    actions
  }
`;

// Common domain metadata must be readable without access to the roster.
export const MEMBERSHIP_FRAGMENT = gql`
  fragment MembershipFields on Membership {
    domain
    organizationId
    roles {
      ...RoleFields
    }
    availableResources {
      ...ResourceDefinitionFields
    }
  }
  ${ROLE_FRAGMENT}
  ${RESOURCE_DEFINITION_FRAGMENT}
`;

// Organization fragment - full organization with membership
export const ORGANIZATION_FRAGMENT = gql`
  fragment OrganizationFields on Organization {
    id
    name
    displayName
    logo {
      ...FileRefFields
    }
    createdAt
    updatedAt
    membership {
      ...MembershipFields
    }
  }
  ${MEMBERSHIP_FRAGMENT}
  ${FILE_REF_FRAGMENT}
`;

// Organization fragment - minimal info for lists
export const ORGANIZATION_BASIC_FRAGMENT = gql`
  fragment OrganizationBasicFields on Organization {
    id
    name
    displayName
    logo {
      ...FileRefFields
    }
    createdAt
  }
  ${FILE_REF_FRAGMENT}
`;

export const PROJECT_BASIC_FRAGMENT = gql`
  fragment ProjectBasicFields on Project {
    id
    name
    displayName
    status
    createdAt
  }
`;

// Project fragment - full project with all settings
export const PROJECT_FRAGMENT = gql`
  fragment ProjectFields on Project {
    id
    name
    displayName
    status
    createdAt
    updatedAt
    organization {
      id
      name
      displayName
    }
    membership {
      ...MembershipFields
    }
  }
  ${MEMBERSHIP_FRAGMENT}
`;

// Project fragment for current project context without organization fields
export const CURRENT_PROJECT_FRAGMENT = gql`
  fragment CurrentProjectFields on Project {
    id
    name
    displayName
    status
    createdAt
    updatedAt
  }
`;

export const ORGANIZATION_MEMBER_FRAGMENT = gql`
  fragment OrganizationMemberFields on OrganizationMember {
    id
    isOwner
    user {
      ...UserBasicFields
    }
  }
  ${USER_BASIC_FRAGMENT}
`;
