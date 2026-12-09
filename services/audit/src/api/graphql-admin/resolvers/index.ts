import { bindResolverRegistry } from "@zaytra/graphql-resolver";
import { AuditType } from "../../../resolvers/admin/AuditType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { QueryResolver } from "../../../resolvers/admin/QueryResolver.js";
import { MutationResolver } from "../../../resolvers/admin/MutationResolver.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(AuditType, getResolverRegistry);

export const resolvers = {
  Query: QueryResolver,
  Mutation: MutationResolver,
  ...typeResolvers,
};
