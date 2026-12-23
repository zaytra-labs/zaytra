import { gql } from "@apollo/client";
import { OPERATIONS_TERM_FIELDS, TENANT_STATE_FIELDS } from "../../shared/graphql";

export const ORGANIZATION_STATE_QUERY = gql`
  ${TENANT_STATE_FIELDS}
  query OrganizationState($organizationId: ID!) {
    organizationStates(organizationId: $organizationId, limit: 1) {
      items {
        ...TenantStateFields
      }
    }
  }
`;

export const ORGANIZATION_PROJECTS_QUERY = gql`
  ${TENANT_STATE_FIELDS}
  query OrganizationProjects($organizationId: ID!, $cursor: ID) {
    projectStates(organizationId: $organizationId, cursor: $cursor, limit: 100) {
      nextCursor
      items {
        ...TenantStateFields
      }
    }
  }
`;

export const ORGANIZATION_ENTITLEMENTS_QUERY = gql`
  ${OPERATIONS_TERM_FIELDS}
  query OrganizationEntitlements($organizationId: ID!) {
    entitlementState(organizationId: $organizationId) {
      catalog {
        key
        scope
        kind
        unit
        modes
        min
        max
        ceiling
        countedAs
        available
        defaultTerm {
          ...OperationsTermFields
        }
      }
      profile {
        code
        version
        active
        activationError
        overrides {
          projectId
          expiresAt
          term {
            ...OperationsTermFields
          }
        }
        scheduled {
          effectiveAt
          profileCode
          version
          overrides {
            projectId
            expiresAt
            term {
              ...OperationsTermFields
            }
          }
        }
      }
      services {
        lag
        unavailableKeys
        error
        updatedAt
        confirmedAt
        desired {
          service
          revision
        }
        installed {
          revision
        }
        observations {
          key
          target
          projectId
          value
          reserved
          observedAt
          stale
          available
        }
      }
    }
  }
`;
