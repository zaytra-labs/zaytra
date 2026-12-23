import { gql } from "@apollo/client";
import { TENANT_STATE_FIELDS } from "../../shared/graphql";

export const ORGANIZATION_DIRECTORY_QUERY = gql`
  query OrganizationDirectory($search: String) {
    organizationDirectory(search: $search) {
      id
      handle
      displayName
      state
      owner
    }
  }
`;

export const ORGANIZATION_STATES_QUERY = gql`
  ${TENANT_STATE_FIELDS}
  query OrganizationStates($cursor: ID, $limit: Int) {
    organizationStates(cursor: $cursor, limit: $limit) {
      nextCursor
      items {
        ...TenantStateFields
      }
    }
  }
`;
