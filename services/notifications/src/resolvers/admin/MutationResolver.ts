import { ApolloMutation, ZodResolver } from "@zaytra/graphql-resolver";
import {
  NotificationChannelSetEnabledScript,
  NotificationDefinitionSetEnabledScript,
  NotificationPreviewScript,
  NotificationSendTestScript,
  NotificationTemplateUpdateScript,
  StaffRecipientDeleteScript,
  StaffRecipientUpsertScript,
} from "../../scripts/index.js";
import {
  NotificationPreviewInputSchema,
  NotificationTestMessageInputSchema,
} from "../../api/graphql-admin/generated/schemas.js";
import type {
  NotificationChannelSettingInput,
  NotificationDefinitionOperationInput,
  NotificationTemplateUpdateInput,
  StaffNotificationRecipientInput,
  NotificationsMutationNotificationConfigurationUpdateArgs,
  NotificationsMutationNotificationPreviewArgs,
  NotificationsMutationNotificationSendTestArgs,
} from "../../api/graphql-admin/generated/types.js";
import { optional, toDefinitionKey, toDomainChannel } from "./mappers.js";
import { NotificationsType } from "./NotificationsType.js";

@ApolloMutation
export class MutationResolver extends NotificationsType<Record<string, never>> {
  notificationsMutation() {
    return this.resolvers.notificationsMutation({});
  }
}

export class NotificationsMutationResolver extends NotificationsType<Record<string, never>> {
  async notificationConfigurationUpdate(
    args: NotificationsMutationNotificationConfigurationUpdateArgs,
  ) {
    const operationResults = [];

    for (const [index, input] of (args.operations.definitions ?? []).entries()) {
      const result = await this.setDefinitionEnabled({ input });
      const errors = prefixErrors(result.userErrors, ["operations", "definitions", String(index)]);
      operationResults.push({
        type: "DEFINITION",
        applied: errors.length === 0,
        entityId: null,
        definitionSetting: result.setting,
        errors,
      });
    }

    for (const [index, operation] of (args.operations.channels ?? []).entries()) {
      const result = await this.setChannelEnabled({ input: operation.values });
      const errors = prefixErrors(result.userErrors, [
        "operations",
        "channels",
        String(index),
        "values",
      ]);
      operationResults.push({
        type: "CHANNEL",
        applied: errors.length === 0,
        entityId: null,
        channelSetting: result.setting,
        errors,
      });
    }

    for (const [index, operation] of (args.operations.templates ?? []).entries()) {
      const result = await this.updateTemplate({ input: operation.values });
      const errors = prefixErrors(result.userErrors, [
        "operations",
        "templates",
        String(index),
        "values",
      ]);
      operationResults.push({
        type: "TEMPLATE",
        applied: errors.length === 0,
        entityId: result.template?.revisionId ?? null,
        template: result.template,
        errors,
      });
    }

    for (const [index, operation] of (args.operations.staffRecipients ?? []).entries()) {
      const path = ["operations", "staffRecipients", String(index)];
      if (operation.action === "DELETE") {
        if (!operation.recipientId) {
          operationResults.push(invalidOperation("STAFF_RECIPIENT", path, "recipientId"));
          continue;
        }
        const result = await this.deleteStaffRecipient({ input: { id: operation.recipientId } });
        const errors = prefixErrors(result.userErrors, path);
        operationResults.push({
          type: "STAFF_RECIPIENT",
          applied: errors.length === 0,
          entityId: result.deletedStaffRecipientId,
          staffRecipient: null,
          errors,
        });
        continue;
      }
      if (!operation.values || (operation.action === "UPDATE" && !operation.recipientId)) {
        operationResults.push(
          invalidOperation("STAFF_RECIPIENT", path, operation.values ? "recipientId" : "values"),
        );
        continue;
      }
      const result = await this.upsertStaffRecipient({
        input: { ...operation.values, id: operation.recipientId ?? undefined },
      });
      const errors = prefixErrors(result.userErrors, path);
      operationResults.push({
        type: "STAFF_RECIPIENT",
        applied: errors.length === 0,
        entityId: result.recipient?.id ?? null,
        staffRecipient: result.recipient,
        errors,
      });
    }

    return {
      operationResults,
      userErrors: operationResults.flatMap((result) => result.errors),
    };
  }

  async setDefinitionEnabled(args: { input: NotificationDefinitionOperationInput }) {
    const result = await this.$ctx.kernel.runScript(NotificationDefinitionSetEnabledScript, {
      key: toDefinitionKey(args.input.key),
      enabled: args.input.enabled,
    });
    if (result.setting) {
      const key = toDefinitionKey(result.setting.definitionKey);
      this.$ctx.loaders.definitionSetting.clear(key).prime(key, result.setting);
    }
    return {
      setting: result.setting
        ? await this.resolvers.notificationDefinitionSetting(
            toDefinitionKey(result.setting.definitionKey),
          )
        : null,
      userErrors: result.userErrors,
    };
  }

  async setChannelEnabled(args: { input: NotificationChannelSettingInput }) {
    const result = await this.$ctx.kernel.runScript(NotificationChannelSetEnabledScript, {
      key: toDefinitionKey(args.input.key),
      channel: toDomainChannel(args.input.channel),
      enabled: args.input.enabled,

      senderName: optional(args.input.senderName),
      senderEmail: optional(args.input.senderEmail),
      replyTo: optional(args.input.replyTo),
    });
    if (result.setting) {
      const key = {
        key: toDefinitionKey(result.setting.definitionKey),
        channel: result.setting.channel,
      };
      this.$ctx.loaders.channelSetting.clear(key).prime(key, result.setting);
    }
    return {
      setting: result.setting
        ? await this.resolvers.notificationChannelSetting({
            key: toDefinitionKey(result.setting.definitionKey),
            channel: result.setting.channel,
          })
        : null,
      userErrors: result.userErrors,
    };
  }

  async updateTemplate(args: { input: NotificationTemplateUpdateInput }) {
    const result = await this.$ctx.kernel.runScript(NotificationTemplateUpdateScript, {
      key: toDefinitionKey(args.input.key),
      channel: toDomainChannel(args.input.channel),
      locale: args.input.locale,
      subjectTemplate: optional(args.input.subjectTemplate),
      bodyTemplate: args.input.bodyTemplate,
      plainTextTemplate: optional(args.input.plainTextTemplate),
    });
    if (result.template) {
      const key = {
        key: result.template.key,
        channel: result.template.channel,
        locale: result.template.locale,
      };
      this.$ctx.loaders.effectiveTemplate.clear(key).prime(key, result.template);
    }
    return {
      template: result.template
        ? await this.resolvers.notificationEffectiveTemplate({
            key: result.template.key,
            channel: result.template.channel,
            locale: result.template.locale,
          })
        : null,
      userErrors: result.userErrors,
    };
  }

  @ZodResolver(NotificationPreviewInputSchema())
  async notificationPreview(args: NotificationsMutationNotificationPreviewArgs) {
    const result = await this.$ctx.kernel.runScript(NotificationPreviewScript, {
      key: toDefinitionKey(args.input.key),
      channel: toDomainChannel(args.input.channel),
      locale: optional(args.input.locale),
      subjectTemplate: optional(args.input.subjectTemplate),
      bodyTemplate: optional(args.input.bodyTemplate),
      plainTextTemplate: optional(args.input.plainTextTemplate),
    });
    return {
      preview: result.preview ?? null,
      userErrors: result.userErrors,
    };
  }

  async upsertStaffRecipient(args: { input: StaffNotificationRecipientInput & { id?: string } }) {
    const result = await this.$ctx.kernel.runScript(StaffRecipientUpsertScript, {
      id: optional(args.input.id),
      userId: optional(args.input.userId),
      name: args.input.name,
      email: args.input.email,
      locale: args.input.locale,
      timezone: args.input.timezone,
      enabled: args.input.enabled,
      eventKeys: args.input.eventKeys.map(toDefinitionKey),
    });
    return {
      recipient: result.recipient ? await this.resolvers.staffRecipient(result.recipient) : null,
      userErrors: result.userErrors,
    };
  }

  async deleteStaffRecipient(args: { input: { id: string } }) {
    const result = await this.$ctx.kernel.runScript(StaffRecipientDeleteScript, {
      id: args.input.id,
    });
    return {
      deletedStaffRecipientId: result.deletedStaffRecipientId ?? null,
      userErrors: result.userErrors,
    };
  }

  @ZodResolver(NotificationTestMessageInputSchema())
  async notificationSendTest(args: NotificationsMutationNotificationSendTestArgs) {
    const result = await this.$ctx.kernel.runScript(NotificationSendTestScript, {
      channel: toDomainChannel(args.input.channel),
      key: toDefinitionKey(args.input.key),
      recipient: {
        recipientId: optional(args.input.recipientId),
        userId: optional(args.input.userId),
        email: optional(args.input.email),
        phone: optional(args.input.phone),
        name: optional(args.input.name),
        locale: optional(args.input.locale),
      },
      locale: optional(args.input.locale),
      idempotencyKey: this.$ctx.requestId,
    });
    return {
      workflow: result.workflow ?? null,
      userErrors: result.userErrors,
    };
  }
}

function prefixErrors(
  errors: readonly { message: string; field?: readonly string[]; code?: string }[],
  path: readonly string[],
) {
  return errors.map((error) => ({
    ...error,
    field: [...path, ...(error.field ?? [])],
  }));
}

function invalidOperation(type: "STAFF_RECIPIENT", path: readonly string[], field: string) {
  return {
    type,
    applied: false,
    entityId: null,
    errors: [
      {
        message: `The ${field} field is required for this operation`,
        field: [...path, field],
        code: "INVALID_INPUT",
      },
    ],
  };
}
