import { gql } from "@apollo/client";

export const OPERATORS_QUERY = gql`
  query Operators($after: ID) {
    operators(after: $after) {
      userId
      role
      purpose
      approvedBy
      assignedAt
      expiresAt
      expired
    }
  }
`;
