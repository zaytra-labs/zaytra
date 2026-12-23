import { ApolloQuery, ApolloMutation, bindResolverRegistry } from "@zaytra/graphql-resolver";
import { NotificationsQueryResolver } from "../../../resolvers/admin/QueryResolver.js";
import { NotificationsMutationResolver } from "../../../resolvers/admin/MutationResolver.js";
import { NotificationsType } from "../../../resolvers/admin/NotificationsType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(NotificationsType, getResolverRegistry);

export const resolvers = {
  Query: ApolloQuery(
    NotificationsQueryResolver,
    "notificationDefinitions",
    "notificationStaffRecipients",
    "notificationPreview",
  ),
  Mutation: ApolloMutation(
    NotificationsMutationResolver,
    "notificationConfigurationUpdate",
    "notificationSendTest",
  ),

  ...typeResolvers,
};
