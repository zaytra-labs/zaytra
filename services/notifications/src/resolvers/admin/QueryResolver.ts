import { ZodResolver } from "@zaytra/graphql-resolver";
import { GraphQLError } from "graphql";
import { notificationsAccessErrors } from "../../scripts/shared/notificationsAccess.js";
import { NotificationPreviewScript } from "../../scripts/index.js";
import { NotificationPreviewInputSchema } from "../../api/graphql-admin/generated/schemas.js";
import type {
  QueryNotificationDefinitionsArgs,
  QueryNotificationPreviewArgs,
} from "../../api/graphql-admin/generated/types.js";
import { optional, toDefinitionKey, toDomainChannel } from "./mappers.js";
import { NotificationsType } from "./NotificationsType.js";

export class NotificationsQueryResolver extends NotificationsType<Record<string, never>> {
  private async requireRead() {
    const denied = await notificationsAccessErrors(this.authProvider, this.$ctx, "read");
    if (denied) {
      const [error] = denied;
      throw new GraphQLError(error.message, { extensions: { code: error.code } });
    }
  }

  async notificationDefinitions({ key }: QueryNotificationDefinitionsArgs = {}) {
    await this.requireRead();
    const registry = this.$ctx.kernel.definitions;
    if (key != null && !registry.has(key)) {
      throw new GraphQLError("Unknown notification definition", {
        extensions: { code: "NOT_FOUND" },
      });
    }
    const selected = key == null ? registry.list() : [registry.get(toDefinitionKey(key))];
    return selected.map((definition) => this.resolvers.notificationDefinition(definition));
  }

  async notificationStaffRecipients() {
    await this.requireRead();
    const recipients = await this.$ctx.kernel.repository.staff.list();
    return recipients.map((recipient) => this.resolvers.staffRecipient(recipient));
  }

  @ZodResolver(NotificationPreviewInputSchema())
  async notificationPreview(args: QueryNotificationPreviewArgs) {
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
}
