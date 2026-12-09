import { gql } from "@apollo/client";

export const NOTIFICATION_DEFINITION_SET_ENABLED_MUTATION = gql`
  mutation NotificationDefinitionSetEnabled($input: NotificationDefinitionOperationInput!) {
    notificationsMutation {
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
  }
`;

export const NOTIFICATION_TEMPLATE_UPDATE_MUTATION = gql`
  mutation NotificationTemplateUpdate($input: NotificationTemplateUpdateInput!) {
    notificationsMutation {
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
  }
`;

export const NOTIFICATION_TEMPLATE_PREVIEW_MUTATION = gql`
  mutation NotificationTemplatePreview($input: NotificationPreviewInput!) {
    notificationsMutation {
      notificationPreview(input: $input) {
        preview {
          subject
          html
          text
          locale
          warnings
          sms {
            encoding
            segmentCount
            length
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
