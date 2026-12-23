import { gql } from "@apollo/client";
import { FILE_REF_FRAGMENT } from "@/domains/auth/graphql";
export { FILE_REF_FRAGMENT, USER_FRAGMENT, USER_ERROR_FRAGMENT } from "@/domains/auth/graphql";

export const USER_BASIC_FRAGMENT = gql`
  fragment UserBasicFields on User {
    id
    email
    firstName
    lastName
    avatar {
      ...FileRefFields
    }
  }
  ${FILE_REF_FRAGMENT}
`;
