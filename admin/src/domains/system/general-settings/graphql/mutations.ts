import { gql } from "@apollo/client";
import { GENERAL_SETTINGS_PROJECT_FRAGMENT } from "./fragments";

export const UPDATE_GENERAL_SETTINGS_MUTATION = gql`
  mutation UpdateGeneralSettings($projectId: ID!, $operations: ProjectUpdateInput!) {
    projectMutation {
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
  }
  ${GENERAL_SETTINGS_PROJECT_FRAGMENT}
`;

export const CREATE_PROJECT_LANGUAGE_MUTATION = gql`
  mutation CreateProjectLanguage($projectId: ID!, $operations: ProjectUpdateInput!) {
    projectMutation {
      projectUpdate(projectId: $projectId, operations: $operations) {
        project {
          ...GeneralSettingsProjectFields
        }
        operationResults {
          applied
          entityId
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
  }
  ${GENERAL_SETTINGS_PROJECT_FRAGMENT}
`;

export const DELETE_PROJECT_LANGUAGE_MUTATION = gql`
  mutation DeleteProjectLanguage($projectId: ID!, $operations: ProjectUpdateInput!) {
    projectMutation {
      projectUpdate(projectId: $projectId, operations: $operations) {
        operationResults {
          applied
          entityId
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
  }
`;

export const SET_DEFAULT_PROJECT_LANGUAGE_MUTATION = gql`
  mutation SetDefaultProjectLanguage($projectId: ID!, $operations: ProjectUpdateInput!) {
    projectMutation {
      projectUpdate(projectId: $projectId, operations: $operations) {
        operationResults {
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
  }
`;

export const SET_PROJECT_LANGUAGE_ACTIVE_MUTATION = gql`
  mutation SetProjectLanguageActive($projectId: ID!, $operations: ProjectUpdateInput!) {
    projectMutation {
      projectUpdate(projectId: $projectId, operations: $operations) {
        operationResults {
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
  }
`;
