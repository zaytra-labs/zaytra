import { gql } from "@apollo/client";

export const SMTP_CONNECTION_FIELDS = gql`
  fragment SmtpConnectionFields on SmtpConfiguration {
    id
    displayName
    provider
    status
    host
    port
    security
    username
    hasPassword
    createdAt
    updatedAt
  }
`;
