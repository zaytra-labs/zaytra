import { ApolloMutation } from "@zaytra/graphql-resolver";
import { BaseResolver } from "./BaseResolver.js";

/**
 * Root Mutation resolver.
 * Decorated with @ApolloMutation to create Apollo-compatible resolver proxy.
 */
@ApolloMutation
export class MutationResolver extends BaseResolver<Record<string, never>> {
  /**
   * Entry point for project-related mutations.
   * Returns namespace resolver that handles all project mutations.
   */
  projectMutation() {
    return this.resolvers.projectMutation({});
  }
}
