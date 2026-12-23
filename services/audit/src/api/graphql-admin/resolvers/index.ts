import { ApolloQuery, ApolloMutation, bindResolverRegistry } from "@zaytra/graphql-resolver";
import { composeRootFields } from "@zaytra/graphql-admin-foundation";
import {
  AuditQueryResolver,
  OrganizationAuditQueryResolver,
} from "../../../resolvers/admin/QueryResolver.js";
import { AuditMutationResolver } from "../../../resolvers/admin/MutationResolver.js";
import { AuditType } from "../../../resolvers/admin/AuditType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(AuditType, getResolverRegistry);

export const resolvers = {
  Query: composeRootFields(
    ApolloQuery(AuditQueryResolver, "auditEntries", "auditActivityLog"),
    ApolloQuery(OrganizationAuditQueryResolver, "organizationAuditEntries"),
  ),
  Mutation: ApolloMutation(AuditMutationResolver, "auditCommentCreate"),

  ...typeResolvers,
};
