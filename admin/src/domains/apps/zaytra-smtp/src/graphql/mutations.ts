import { gql } from "@apollo/client";
import type { TypedDocumentNodeLike } from "zaytra/admin";
import { SMTP_CONNECTION_FIELDS } from "./fragments";
import type {
  SmtpConnectionActionMutationData,
  SmtpConnectionActionMutationVariables,
  SmtpConnectionCreateMutationData,
  SmtpConnectionCreateMutationVariables,
  SmtpConnectionUpdateMutationData,
  SmtpConnectionUpdateMutationVariables,
} from "./operation-types";

export const SMTP_CONNECTION_CREATE_MUTATION = gql`
  mutation SmtpConnectionCreate($input: SmtpConfigurationCreateInput!) {
    smtpAppMutation {
      smtpConfigurationCreate(input: $input) {
        smtpConfiguration {
          ...SmtpConnectionFields
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
  ${SMTP_CONNECTION_FIELDS}
` as TypedDocumentNodeLike<SmtpConnectionCreateMutationData, SmtpConnectionCreateMutationVariables>;

export const SMTP_CONNECTION_UPDATE_MUTATION = gql`
  mutation SmtpConnectionUpdate(
    $smtpConfigurationId: ID!
    $operations: SmtpConfigurationUpdateInput!
  ) {
    smtpAppMutation {
      smtpConfigurationUpdate(smtpConfigurationId: $smtpConfigurationId, operations: $operations) {
        smtpConfiguration {
          ...SmtpConnectionFields
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
  ${SMTP_CONNECTION_FIELDS}
` as TypedDocumentNodeLike<SmtpConnectionUpdateMutationData, SmtpConnectionUpdateMutationVariables>;

export const SMTP_CONNECTION_ACTIVATE_MUTATION = gql`
  mutation SmtpConnectionActivate(
    $smtpConfigurationId: ID!
    $operations: SmtpConfigurationUpdateInput!
  ) {
    smtpAppMutation {
      smtpConfigurationUpdate(smtpConfigurationId: $smtpConfigurationId, operations: $operations) {
        smtpConfiguration {
          ...SmtpConnectionFields
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
  ${SMTP_CONNECTION_FIELDS}
` as TypedDocumentNodeLike<SmtpConnectionActionMutationData, SmtpConnectionActionMutationVariables>;

export const SMTP_CONNECTION_DISCONNECT_MUTATION = gql`
  mutation SmtpConnectionDisconnect($smtpConfigurationId: ID!) {
    smtpAppMutation {
      smtpConfigurationDelete(smtpConfigurationId: $smtpConfigurationId) {
        deletedSmtpConfigurationId
        userErrors {
          code
          field
          message
        }
      }
    }
  }
` as TypedDocumentNodeLike<SmtpConnectionActionMutationData, SmtpConnectionActionMutationVariables>;
