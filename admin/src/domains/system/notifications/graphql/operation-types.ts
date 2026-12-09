import type {
  ApiGenericUserError,
  ApiNotificationDefinition,
  ApiNotificationDefinitionOperationInput,
  ApiNotificationDefinitionSetting,
  ApiNotificationEffectiveTemplate,
  ApiNotificationPreview,
  ApiNotificationPreviewInput,
  ApiNotificationTemplateUpdateInput,
  ApiStaffNotificationRecipient,
  NotificationChannel,
  LocaleCode,
} from "@/graphql/types";

export interface NotificationSettingsQueryData {
  notificationsQuery: {
    definitions: Array<
      Pick<
        ApiNotificationDefinition,
        | "key"
        | "title"
        | "audience"
        | "optional"
        | "enabled"
        | "allowedChannels"
        | "activeChannels"
        | "variables"
      >
    >;
    staffRecipients: ApiStaffNotificationRecipient[];
  };
}

export interface NotificationDefinitionSetEnabledMutationData {
  notificationsMutation: {
    notificationConfigurationUpdate: {
      operationResults: Array<{
        definitionSetting: ApiNotificationDefinitionSetting | null;
        errors: ApiGenericUserError[];
      }>;
      userErrors: ApiGenericUserError[];
    };
  };
}

export interface NotificationDefinitionSetEnabledMutationVariables {
  input: ApiNotificationDefinitionOperationInput;
}

export interface NotificationTemplateQueryData {
  notificationsQuery: {
    template: ApiNotificationEffectiveTemplate;
  };
}

export interface NotificationTemplateQueryVariables {
  key: string;
  channel: NotificationChannel;
  locale: LocaleCode;
}

export interface NotificationTemplateUpdateMutationData {
  notificationsMutation: {
    notificationConfigurationUpdate: {
      operationResults: Array<{
        template: ApiNotificationEffectiveTemplate | null;
        errors: ApiGenericUserError[];
      }>;
      userErrors: ApiGenericUserError[];
    };
  };
}

export interface NotificationTemplateUpdateMutationVariables {
  input: ApiNotificationTemplateUpdateInput;
}

export interface NotificationTemplatePreviewMutationData {
  notificationsMutation: {
    notificationPreview: {
      preview: ApiNotificationPreview | null;
      userErrors: ApiGenericUserError[];
    };
  };
}

export interface NotificationTemplatePreviewMutationVariables {
  input: ApiNotificationPreviewInput;
}
