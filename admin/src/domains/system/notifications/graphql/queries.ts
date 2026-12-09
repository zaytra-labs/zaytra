import { gql } from "@apollo/client";

export const NOTIFICATION_SETTINGS_QUERY = gql`
  query NotificationSettings {
    notificationsQuery {
      definitions {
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
      staffRecipients {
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
  }
`;

export const NOTIFICATION_TEMPLATE_QUERY = gql`
  query NotificationTemplate($key: String!, $channel: NotificationChannel!, $locale: LocaleCode!) {
    notificationsQuery {
      template(key: $key, channel: $channel, locale: $locale) {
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
