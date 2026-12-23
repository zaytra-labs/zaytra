import type { NotificationDefinition } from "../../infrastructure/templates/TemplateDefinitionRegistry.js";
import type { NotificationDefinitionTemplateArgs } from "../../api/graphql-admin/generated/types.js";
import { NotificationsType } from "./NotificationsType.js";
import {
  toGraphQLAudience,
  toGraphQLChannel,
  toGraphQLTemplateVariable,
  toDomainChannel,
} from "./mappers.js";

/** Only accessible through the authorized definitions query. Load selected relations in batches. */
export class NotificationDefinitionResolver extends NotificationsType<NotificationDefinition> {
  key() {
    return this.$props.key;
  }
  title() {
    return this.$props.title;
  }
  audience() {
    return toGraphQLAudience(this.$props.audience);
  }
  optional() {
    return this.$props.optional;
  }
  allowedChannels() {
    return this.$props.allowedChannels.map(toGraphQLChannel);
  }
  defaultChannels() {
    return this.$props.defaultChannels.map(toGraphQLChannel);
  }
  variables() {
    return this.$props.variables.map(toGraphQLTemplateVariable);
  }

  async enabled() {
    if (!this.$props.optional) {
      return true;
    }
    const setting = await this.$ctx.loaders.definitionSetting.load(this.$props.key);
    return setting?.enabled ?? false;
  }

  async activeChannels() {
    const { key, allowedChannels, defaultChannels } = this.$props;
    const settings = await Promise.all(
      allowedChannels.map((channel) => this.$ctx.loaders.channelSetting.load({ key, channel })),
    );
    return allowedChannels
      .filter((channel, i) => settings[i]?.enabled ?? defaultChannels.includes(channel))
      .map(toGraphQLChannel);
  }

  channelSettings() {
    const { key, allowedChannels } = this.$props;
    return allowedChannels.map((channel) =>
      this.resolvers.notificationChannelSetting({ key, channel }),
    );
  }

  template({ channel, locale }: NotificationDefinitionTemplateArgs) {
    return this.resolvers.notificationEffectiveTemplate({
      key: this.$props.key,
      channel: toDomainChannel(channel),
      locale,
    });
  }
}
