import { gql } from "@apollo/client";
import { GENERAL_SETTINGS_PROJECT_FRAGMENT } from "./fragments";

export const UPDATE_GENERAL_SETTINGS_MUTATION = gql`
  mutation UpdateGeneralSettings($projectId: ID!, $operations: ProjectUpdateInput!) {
    projectUpdate(projectId: $projectId, operations: $operations) {
      project {
        ...GeneralSettingsProjectFields
      }
      operationResults {
        type
        applied
        errors {
          code
          field
          message
        }
      }
      userErrors {
        code
        field
        message
      }
    }
  }
  ${GENERAL_SETTINGS_PROJECT_FRAGMENT}
`;
