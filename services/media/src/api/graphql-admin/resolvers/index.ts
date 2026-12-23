import { ApolloQuery, ApolloMutation, bindResolverRegistry } from "@zaytra/graphql-resolver";
import { composeRootFields } from "@zaytra/graphql-admin-foundation";
import { MediaQueryResolver } from "../../../resolvers/admin/MediaQueryResolver.js";
import { MediaMutationResolver } from "../../../resolvers/admin/MediaMutationResolver.js";
import { MutationResolver } from "../../../resolvers/admin/MutationResolver.js";
import { OrganizationLogoMutationResolver } from "../../../resolvers/admin/OrganizationLogoMutationResolver.js";
import { MediaType } from "../../../resolvers/admin/MediaType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(MediaType, getResolverRegistry);

export const resolvers = {
  Query: ApolloQuery(MediaQueryResolver, "file", "files", "fileUploadFromUrlJob"),
  Mutation: composeRootFields(
    ApolloMutation(
      MediaMutationResolver,
      "fileUploadFromUrl",
      "fileCreate",
      "fileUpdate",
      "fileDelete",
    ),
    ApolloMutation(MutationResolver, "profileAvatarUpload"),
    ApolloMutation(OrganizationLogoMutationResolver, "organizationLogoUpload"),
  ),

  ...typeResolvers,
};
