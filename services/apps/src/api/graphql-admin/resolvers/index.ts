import { MutationResolver } from "../../../resolvers/admin/MutationResolver.js";
import { bindResolverRegistry } from "@zaytra/graphql-resolver";
import { AppsType } from "../../../resolvers/admin/AppsType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { QueryResolver } from "../../../resolvers/admin/QueryResolver.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(AppsType, getResolverRegistry);

export const resolvers = {
  Query: QueryResolver,
  Mutation: MutationResolver,
  ...typeResolvers,
};
