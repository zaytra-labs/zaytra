import { gql } from "@apollo/client";

export const NOTIFICATION_DEFINITION_SET_ENABLED_MUTATION = gql`
  mutation NotificationDefinitionSetEnabled($input: NotificationDefinitionOperationInput!) {
    notificationConfigurationUpdate(operations: { definitions: [$input] }) {
      operationResults {
        definitionSetting {
          definitionKey
          enabled
          updatedAt
        }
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
`;

export const NOTIFICATION_TEMPLATE_UPDATE_MUTATION = gql`
  mutation NotificationTemplateUpdate($input: NotificationTemplateUpdateInput!) {
    notificationConfigurationUpdate(operations: { templates: [{ values: $input }] }) {
      operationResults {
        template {
          key
          channel
          locale
          source
          subjectTemplate
          bodyTemplate
          plainTextTemplate
          revisionId
          revision
          sourceVersion
        }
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
`;
