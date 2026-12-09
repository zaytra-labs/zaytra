import { gql } from "@apollo/client";
import { USER_FRAGMENT, USER_ERROR_FRAGMENT } from "./fragments";

/**
 * Update the current user's profile.
 * Can update firstName, lastName, and locale.
 */
export const UPDATE_PROFILE_MUTATION = gql`
  mutation UpdateProfile($input: UserUpdateProfileInput!) {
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
  mutation UpdateEmail($input: UserUpdateEmailInput!) {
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
  mutation UpdatePassword($input: UserUpdatePasswordInput!) {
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

/**
 * Revoke a specific session by ID.
 */
export const REVOKE_SESSION_MUTATION = gql`
  mutation RevokeSession($sessionId: ID!) {
    userMutation {
      userUpdate(operations: { sessions: [{ action: REVOKE, sessionId: $sessionId }] }) {
        operationResults {
          applied
          revokedSessionCount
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
 * Revoke all sessions except the current one.
 */
export const REVOKE_ALL_SESSIONS_MUTATION = gql`
  mutation RevokeAllSessions {
    userMutation {
      userUpdate(operations: { sessions: [{ action: REVOKE_ALL }] }) {
        operationResults {
          applied
          revokedSessionCount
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
