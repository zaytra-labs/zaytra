import { gql } from "@apollo/client";

export const NOTIFICATION_SETTINGS_QUERY = gql`
  query NotificationSettings {
    notificationDefinitions {
      key
      title
      audience
      optional
      enabled
      allowedChannels
      activeChannels
      variables {
        path
        type
        required
        description
        children {
          path
          type
          required
          description
        }
      }
    }
    notificationStaffRecipients {
      id
      userId
      name
      email
      locale
      timezone
      enabled
      eventKeys
      createdAt
      updatedAt
    }
  }
`;

export const NOTIFICATION_TEMPLATE_QUERY = gql`
  query NotificationTemplate($key: String!, $channel: NotificationChannel!, $locale: LocaleCode!) {
    notificationDefinitions(key: $key) {
      key
      template(channel: $channel, locale: $locale) {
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
    }
  }
`;

export const NOTIFICATION_TEMPLATE_PREVIEW_QUERY = gql`
  query NotificationTemplatePreview($input: NotificationPreviewInput!) {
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
`;
