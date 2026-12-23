import { gql } from "@apollo/client";

export const RUNS_QUERY = gql`
  query Runs($id: ID, $cursor: ID, $limit: Int, $operation: String, $status: String) {
    runs(id: $id, cursor: $cursor, limit: $limit, operation: $operation, status: $status) {
      nextCursor
      items {
        id
        operation
        application
        queue
        attempts
        status
        startedAt
        updatedAt
      }
    }
  }
`;

/** Reading a payload is audited with the reason; the result is never cached. */
export const AUDITED_PAYLOAD_QUERY = gql`
  query AuditedPayload($id: ID!, $reason: String!) {
    auditedPayload(id: $id, reason: $reason) {
      id
      input
      output
      failed
    }
  }
`;
