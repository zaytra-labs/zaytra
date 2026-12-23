import { gql } from "@apollo/client";

export const INVITE_OWNER_MUTATION = gql`
  mutation InviteOwner(
    $email: String!
    $handle: String!
    $displayName: String!
    $profileCode: String!
    $commandKey: String!
  ) {
    inviteOwner(
      email: $email
      handle: $handle
      displayName: $displayName
      profileCode: $profileCode
      commandKey: $commandKey
    )
  }
`;
