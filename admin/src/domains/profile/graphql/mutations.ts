import { gql } from "@apollo/client";
import { USER_FRAGMENT, USER_ERROR_FRAGMENT } from "./fragments";

/**
 * Update the current user's profile.
 * Can update firstName, lastName, and locale.
 */
export const UPDATE_PROFILE_MUTATION = gql`
  mutation UpdateProfile($input: UserUpdateProfileInput!) {
    userUpdate(operations: { profile: $input }) {
      user {
        ...UserFields
      }
      userErrors {
        ...UserErrorFields
      }
    }
  }
  ${USER_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;
