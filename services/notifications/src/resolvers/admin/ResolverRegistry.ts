import { NotificationsMutationResolver } from "./MutationResolver.js";
import { NotificationChannelSettingResolver } from "./NotificationChannelSettingResolver.js";
import { NotificationDefinitionResolver } from "./NotificationDefinitionResolver.js";
import { NotificationDefinitionSettingResolver } from "./NotificationDefinitionSettingResolver.js";
import { NotificationEffectiveTemplateResolver } from "./NotificationEffectiveTemplateResolver.js";
import { NotificationsQueryResolver } from "./QueryResolver.js";
import { StaffRecipientResolver } from "./StaffRecipientResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  notificationDefinition: NotificationDefinitionResolver,
  notificationDefinitionSetting: NotificationDefinitionSettingResolver,
  notificationChannelSetting: NotificationChannelSettingResolver,
  notificationEffectiveTemplate: NotificationEffectiveTemplateResolver,
  staffRecipient: StaffRecipientResolver,
  notificationsMutation: NotificationsMutationResolver,
  notificationsQuery: NotificationsQueryResolver,
});

export type ResolverRegistry = ReturnType<typeof getResolverRegistry>;
