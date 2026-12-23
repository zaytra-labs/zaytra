import { gql } from "@apollo/client";

/**
 * GraphQL fragments for auth domain.
 * These fragments define the fields we need for authentication operations.
 */

/**
 * File reference fragment - minimal fields for avatar/logo
 */
export const FILE_REF_FRAGMENT = gql`
  fragment FileRefFields on File {
    id
    url
  }
`;

/**
 * User fields fragment - the signed-in profile.
 */
export const USER_FRAGMENT = gql`
  fragment UserFields on User {
    id
    email
    firstName
    lastName
    avatar {
      ...FileRefFields
    }
    locale
    emailVerified
    isDeleted
    isForbidden
    isProfileComplete
    createdAt
    updatedAt
  }
  ${FILE_REF_FRAGMENT}
`;

/**
 * Generic user error fields fragment - error handling.
 */
export const USER_ERROR_FRAGMENT = gql`
  fragment UserErrorFields on GenericUserError {
    code
    field
    message
  }
`;
