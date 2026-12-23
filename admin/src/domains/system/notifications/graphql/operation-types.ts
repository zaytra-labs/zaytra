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
  notificationDefinitions: Array<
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
  notificationStaffRecipients: ApiStaffNotificationRecipient[];
}

export interface NotificationDefinitionSetEnabledMutationData {
  notificationConfigurationUpdate: {
    operationResults: Array<{
      definitionSetting: ApiNotificationDefinitionSetting | null;
      errors: ApiGenericUserError[];
    }>;
    userErrors: ApiGenericUserError[];
  };
}

export interface NotificationDefinitionSetEnabledMutationVariables {
  input: ApiNotificationDefinitionOperationInput;
}

export interface NotificationTemplateQueryData {
  notificationDefinitions: Array<{
    key: string;
    template: ApiNotificationEffectiveTemplate | null;
  }>;
}

export interface NotificationTemplateQueryVariables {
  key: string;
  channel: NotificationChannel;
  locale: LocaleCode;
}

export interface NotificationTemplateUpdateMutationData {
  notificationConfigurationUpdate: {
    operationResults: Array<{
      template: ApiNotificationEffectiveTemplate | null;
      errors: ApiGenericUserError[];
    }>;
    userErrors: ApiGenericUserError[];
  };
}

export interface NotificationTemplateUpdateMutationVariables {
  input: ApiNotificationTemplateUpdateInput;
}

export interface NotificationTemplatePreviewQueryData {
  notificationPreview: {
    preview: ApiNotificationPreview | null;
    userErrors: ApiGenericUserError[];
  };
}

export interface NotificationTemplatePreviewQueryVariables {
  input: ApiNotificationPreviewInput;
}
