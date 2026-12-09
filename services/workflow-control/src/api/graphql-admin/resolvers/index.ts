import { bindResolverRegistry } from "@zaytra/graphql-resolver";
import { MutationResolver } from "../../../resolvers/admin/MutationResolver.js";
import { QueryResolver } from "../../../resolvers/admin/QueryResolver.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { WorkflowControlType } from "../../../resolvers/admin/WorkflowControlType.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(WorkflowControlType, getResolverRegistry);

export const resolvers = {
  Query: QueryResolver,
  Mutation: MutationResolver,
  ...typeResolvers,
};
