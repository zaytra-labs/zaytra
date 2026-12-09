import { ApolloQuery } from "@zaytra/graphql-resolver";
import { IAMType } from "./IAMType.js";

/**
 * Root Query resolver.
 * Decorated with @ApolloQuery to create Apollo-compatible resolver proxy.
 */
@ApolloQuery
export class QueryResolver extends IAMType<Record<string, never>> {
  /**
   * Entry point for user-related queries.
   * Returns namespace resolver that handles all user queries.
   */
  userQuery() {
    return this.resolvers.userQuery({});
  }

  /**
   * Entry point for organization-related queries.
   * Returns namespace resolver that handles all organization queries.
   */
  organizationQuery() {
    return this.resolvers.organizationQuery({});
  }

  /** Entry point for application realm management queries. */
  applicationQuery() {
    return this.resolvers.applicationQuery({});
  }
}
