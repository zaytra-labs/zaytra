import { ApolloQuery } from "@zaytra/graphql-resolver";
import type {
  NotificationsQueryChannelSettingsArgs,
  NotificationsQueryTemplateArgs,
} from "../../api/graphql-admin/generated/types.js";
import { toDefinitionKey, toDomainChannel } from "./mappers.js";
import { NotificationsType } from "./NotificationsType.js";

@ApolloQuery
export class QueryResolver extends NotificationsType<Record<string, never>> {
  notificationsQuery() {
    return this.resolvers.notificationsQuery({});
  }
}

export class NotificationsQueryResolver extends NotificationsType<Record<string, never>> {
  async definitions() {
    const definitions = this.$ctx.kernel.definitions.list();
    const [settings, channels] = await Promise.all([
      this.$ctx.kernel.repository.settings.listDefinitionSettings(),
      this.$ctx.kernel.repository.settings.listChannelSettings(),
    ]);
    const settingByKey = new Map(settings.map((setting) => [setting.definitionKey, setting]));
    for (const setting of settings) {
      this.$ctx.loaders.definitionSetting.prime(toDefinitionKey(setting.definitionKey), setting);
    }
    for (const channel of channels) {
      this.$ctx.loaders.channelSetting.prime(
        {
          key: toDefinitionKey(channel.definitionKey),
          channel: channel.channel,
        },
        channel,
      );
    }
    const channelsByKey = new Map(
      definitions.map((definition) => [
        definition.key,
        channels.filter((channel) => channel.definitionKey === definition.key),
      ]),
    );

    return Promise.all(
      definitions.map((definition) =>
        this.resolvers.notificationDefinition({
          definition,
          setting: settingByKey.get(definition.key) ?? null,
          channels: channelsByKey.get(definition.key) ?? [],
        }),
      ),
    );
  }

  async channelSettings(args: NotificationsQueryChannelSettingsArgs) {
    const key = toDefinitionKey(args.key);
    const definition = this.$ctx.kernel.definitions.get(key);
    return Promise.all(
      definition.allowedChannels.map((channel) =>
        this.resolvers.notificationChannelSetting({ key, channel }),
      ),
    );
  }

  async template(args: NotificationsQueryTemplateArgs) {
    return this.resolvers.notificationEffectiveTemplate({
      key: toDefinitionKey(args.key),
      channel: toDomainChannel(args.channel),
      locale: args.locale,
    });
  }

  async staffRecipients() {
    const recipients = await this.$ctx.kernel.repository.staff.list();
    return Promise.all(recipients.map((recipient) => this.resolvers.staffRecipient(recipient)));
  }
}
