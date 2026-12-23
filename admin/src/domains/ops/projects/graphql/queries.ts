import { gql } from "@apollo/client";
import { TENANT_STATE_FIELDS } from "../../shared/graphql";

export const PROJECT_STATES_QUERY = gql`
  ${TENANT_STATE_FIELDS}
  query ProjectStates($cursor: ID, $limit: Int) {
    projectStates(cursor: $cursor, limit: $limit) {
      nextCursor
      items {
        ...TenantStateFields
      }
    }
  }
`;
