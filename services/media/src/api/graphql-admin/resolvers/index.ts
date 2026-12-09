import { fileUploadFromUrlJobActivitySubscription } from "../../../resolvers/admin/FileUploadFromUrlJobSubscriptionResolver.js";
import { bindResolverRegistry } from "@zaytra/graphql-resolver";
import { MediaType } from "../../../resolvers/admin/MediaType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { QueryResolver } from "../../../resolvers/admin/QueryResolver.js";
import { MutationResolver } from "../../../resolvers/admin/MutationResolver.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(MediaType, getResolverRegistry);

export const resolvers = {
  // Root resolvers - decorated with @ApolloQuery/@ApolloMutation
  // They return Proxy objects that handle Apollo resolver signature
  Query: QueryResolver,
  Mutation: MutationResolver,
  Subscription: { fileUploadFromUrlJobActivity: fileUploadFromUrlJobActivitySubscription },

  // Type resolvers for scalars, interfaces, and federation references
  ...typeResolvers,
};
