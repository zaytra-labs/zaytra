import { gql } from "@apollo/client";
import { OPERATIONS_TERM_FIELDS } from "../../shared/graphql";

export const ENTITLEMENT_PROFILES_QUERY = gql`
  ${OPERATIONS_TERM_FIELDS}
  query EntitlementProfiles {
    entitlementProfiles {
      id
      code
      published
      draft {
        ...OperationsTermFields
      }
      versions {
        id
        version
        terms {
          ...OperationsTermFields
        }
      }
    }
  }
`;

/** The limit catalog, without an organization. */
export const LIMIT_CATALOG_QUERY = gql`
  ${OPERATIONS_TERM_FIELDS}
  query LimitCatalog {
    entitlementState {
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
    }
  }
`;
