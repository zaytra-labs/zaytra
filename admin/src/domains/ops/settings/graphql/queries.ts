import { gql } from "@apollo/client";
import { OPERATIONS_TERM_FIELDS } from "../../shared/graphql";

export const INSTANCE_SETTINGS_QUERY = gql`
  query InstanceSettings {
    instanceSettings {
      confirmedAt
      error
      desired {
        name
        defaultLocale
        passwordSignIn
        requireMfa
        emailOtpSignIn
        socialSignIn
        sessionTtlSeconds
        refreshTtlSeconds
        registration
        revision
        maintenance
        banner
      }
      installed {
        requireMfa
        revision
      }
    }
  }
`;

export const INSTANCE_NOTICES_QUERY = gql`
  query InstanceNotices {
    instanceNotices {
      id
      subject
      text
      sendAt
      acceptedAt
      recipients
      error
    }
  }
`;

/** Instance limits and the values the services were last given. */
export const INSTANCE_LIMITS_QUERY = gql`
  ${OPERATIONS_TERM_FIELDS}
  query InstanceLimits {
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
        defaultTerm {
          ...OperationsTermFields
        }
      }
      services {
        desired {
          service
          limits {
            ...OperationsTermFields
          }
        }
      }
    }
  }
`;
