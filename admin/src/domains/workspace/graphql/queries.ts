import { gql } from "@apollo/client";
import {
  ORGANIZATION_MEMBER_FRAGMENT,
  MEMBER_FRAGMENT,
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
 * Check if user is authorized for a specific action.
 * Used for permission checks before performing operations.
 */
export const AUTHORIZE_QUERY = gql`
  query Authorize($input: AuthorizeInput!) {
    authorizationCheck(input: $input) {
      allowed
      deniedReason
    }
  }
`;

// ============================================
// Organization Queries
// ============================================

/**
 * Get organization by name with full membership details.
 * Includes roles and resources. The roster is queried separately.
 */
export const ORGANIZATION_QUERY = gql`
  query Organization($name: String!) {
    organization(by: { name: $name }) {
      ...OrganizationFields
    }
  }
  ${ORGANIZATION_FRAGMENT}
`;

/**
 * Get organization with minimal info (for lists, selections).
 */
export const ORGANIZATION_BASIC_QUERY = gql`
  query OrganizationBasic($name: String!) {
    organization(by: { name: $name }) {
      id
      name
      displayName
      createdAt
    }
  }
`;

/**
 * List all organizations the current user has access to.
 */
export const ORGANIZATIONS_QUERY = gql`
  query Organizations {
    organizations(first: 100) {
      edges {
        node {
          ...OrganizationBasicFields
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
    projects(organizationId: $organizationId, first: 100) {
      edges {
        node {
          ...ProjectBasicFields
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
    currentProject {
      ...CurrentProjectFields
      membership {
        ...MembershipFields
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
    projects(organizationId: $organizationId, first: 100) {
      edges {
        node {
          ...ProjectFields
        }
      }
    }
  }
  ${PROJECT_FRAGMENT}
`;

export const ORGANIZATION_MEMBERS_QUERY = gql`
  query OrganizationMembers($id: ID!, $after: String) {
    organization(by: { id: $id }) {
      id
      name
      members(first: 50, after: $after) {
        edges {
          node {
            ...OrganizationMemberFields
          }
        }
        pageInfo {
          endCursor
          hasNextPage
        }
        totalCount
      }
      membership {
        domain
        members {
          ...MemberFields
        }
      }
    }
  }
  ${ORGANIZATION_MEMBER_FRAGMENT}
  ${MEMBER_FRAGMENT}
`;
