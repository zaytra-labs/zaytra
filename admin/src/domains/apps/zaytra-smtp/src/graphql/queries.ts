import { gql } from "@apollo/client";
import type { TypedDocumentNodeLike } from "zaytra/admin";
import { SMTP_CONNECTION_FIELDS } from "./fragments";
import type {
  SmtpConnectionQueryData,
  SmtpConnectionQueryVariables,
  SmtpConnectionsQueryData,
  SmtpConnectionsQueryVariables,
} from "./operation-types";

export const SMTP_CONNECTIONS_QUERY = gql`
  query SmtpConnections {
    smtpAppQuery {
      smtpProviderPresets {
        provider
        label
        host
        port
        security
        username
      }
      smtpConfigurations(first: 100) {
        edges {
          node {
            ...SmtpConnectionFields
          }
        }
      }
    }
  }
  ${SMTP_CONNECTION_FIELDS}
` as TypedDocumentNodeLike<SmtpConnectionsQueryData, SmtpConnectionsQueryVariables>;

export const SMTP_CONNECTION_QUERY = gql`
  query SmtpConnection($id: ID!) {
    smtpAppQuery {
      smtpProviderPresets {
        provider
        label
        host
        port
        security
        username
      }
      smtpConfiguration(id: $id) {
        ...SmtpConnectionFields
      }
    }
  }
  ${SMTP_CONNECTION_FIELDS}
` as TypedDocumentNodeLike<SmtpConnectionQueryData, SmtpConnectionQueryVariables>;
