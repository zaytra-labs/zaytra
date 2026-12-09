import { ApolloQuery } from "@zaytra/graphql-resolver";
import { BaseResolver } from "./BaseResolver.js";

/**
 * Root Query resolver.
 * Decorated with @ApolloQuery to create Apollo-compatible resolver proxy.
 */
@ApolloQuery
export class QueryResolver extends BaseResolver<Record<string, never>> {
  /**
   * Entry point for project-related queries.
   * Returns namespace resolver that handles all project queries.
   */
  projectQuery() {
    return this.resolvers.projectQuery({});
  }
}
