import { gql } from "@apollo/client";
import {
  USER_FRAGMENT,
  ORGANIZATION_FRAGMENT,
  ORGANIZATION_BASIC_FRAGMENT,
  MEMBERSHIP_FRAGMENT,
  CURRENT_PROJECT_FRAGMENT,
  PROJECT_FRAGMENT,
  PROJECT_BASIC_FRAGMENT,
} from "./fragments";

/**
 * GraphQL queries for workspace domain.
 * Covers user, organization, and authorization queries.
 */

// ============================================
// User Queries
// ============================================

/**
 * Get the current authenticated user.
 * Returns null if not authenticated.
 */
export const CURRENT_USER_QUERY = gql`
  query WorkspaceCurrentUser {
    userQuery {
      current {
        ...UserFields
      }
    }
  }
  ${USER_FRAGMENT}
`;

/**
 * Check if user is authorized for a specific action.
 * Used for permission checks before performing operations.
 */
export const AUTHORIZE_QUERY = gql`
  query Authorize($input: AuthorizeInput!) {
    userQuery {
      authorize(input: $input) {
        allowed
        deniedReason
      }
    }
  }
`;

// ============================================
// Organization Queries
// ============================================

/**
 * Get organization by name with full membership details.
 * Includes all members, roles, and available resources.
 */
export const ORGANIZATION_QUERY = gql`
  query Organization($name: String!) {
    organizationQuery {
      organizations(first: 1, where: { name: { _eq: $name } }) {
        edges {
          node {
            ...OrganizationFields
          }
        }
      }
    }
  }
  ${ORGANIZATION_FRAGMENT}
`;

/**
 * Get organization with minimal info (for lists, selections).
 */
export const ORGANIZATION_BASIC_QUERY = gql`
  query OrganizationBasic($name: String!) {
    organizationQuery {
      organizations(first: 1, where: { name: { _eq: $name } }) {
        edges {
          node {
            id
            name
            displayName
            createdAt
          }
        }
      }
    }
  }
`;

/**
 * List all organizations the current user has access to.
 */
export const ORGANIZATIONS_QUERY = gql`
  query Organizations {
    organizationQuery {
      organizations(first: 100) {
        edges {
          node {
            ...OrganizationBasicFields
          }
        }
      }
    }
  }
  ${ORGANIZATION_BASIC_FRAGMENT}
`;

// ============================================
// Project Queries
// ============================================

/**
 * List all projects in an organization that the user has access to.
 */
export const PROJECTS_QUERY = gql`
  query Projects($organizationId: ID!) {
    projectQuery {
      projects(organizationId: $organizationId, first: 100) {
        edges {
          node {
            ...ProjectBasicFields
          }
        }
      }
    }
  }
  ${PROJECT_BASIC_FRAGMENT}
`;

/**
 * Get the current project from context (set via headers).
 * Returns full project details including membership.
 */
export const CURRENT_PROJECT_QUERY = gql`
  query CurrentProject {
    projectQuery {
      currentProject {
        ...CurrentProjectFields
        membership {
          ...MembershipFields
        }
      }
    }
  }
  ${CURRENT_PROJECT_FRAGMENT}
  ${MEMBERSHIP_FRAGMENT}
`;

/**
 * Get a single project by ID with full details.
 */
export const PROJECT_QUERY = gql`
  query Project($organizationId: ID!) {
    projectQuery {
      projects(organizationId: $organizationId, first: 100) {
        edges {
          node {
            ...ProjectFields
          }
        }
      }
    }
  }
  ${PROJECT_FRAGMENT}
`;
