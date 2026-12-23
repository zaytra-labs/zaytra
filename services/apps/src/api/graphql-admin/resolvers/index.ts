import { ApolloQuery, ApolloMutation, bindResolverRegistry } from "@zaytra/graphql-resolver";
import { composeRootFields } from "@zaytra/graphql-admin-foundation";
import { QueryResolver } from "../../../resolvers/admin/QueryResolver.js";
import { AppsQueryResolver } from "../../../resolvers/admin/QueryResolver.js";
import { AppInstallationMutationResolver } from "../../../resolvers/admin/mutations/AppInstallationMutationResolver.js";
import { AppsType } from "../../../resolvers/admin/AppsType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(AppsType, getResolverRegistry);

export const resolvers = {
  Query: composeRootFields(
    ApolloQuery(QueryResolver, "adminExtensions"),
    ApolloQuery(AppsQueryResolver, "apps", "appInstallation"),
  ),
  Mutation: ApolloMutation(
    AppInstallationMutationResolver,
    "appInstallationCheckReadiness",
    "appInstallationCreate",
    "appInstallationUpdate",
    "appInstallationDelete",
  ),

  ...typeResolvers,
};
