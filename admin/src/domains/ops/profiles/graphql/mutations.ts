import { gql } from "@apollo/client";

export const SAVE_PROFILE_MUTATION = gql`
  mutation SaveProfile($code: String!, $commandKey: String!, $terms: [OperationsTermInput!]!) {
    saveProfile(code: $code, commandKey: $commandKey, terms: $terms)
  }
`;

export const PUBLISH_PROFILE_MUTATION = gql`
  mutation PublishProfile($code: String!, $commandKey: String!) {
    publishProfile(code: $code, commandKey: $commandKey)
  }
`;
