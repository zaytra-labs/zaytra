import { ApolloMutation } from "@zaytra/graphql-resolver";
import { IAMType } from "./IAMType.js";

/**
 * Root Mutation resolver.
 * Decorated with @ApolloMutation to create Apollo-compatible resolver proxy.
 */
@ApolloMutation
export class MutationResolver extends IAMType<Record<string, never>> {
  /**
   * Entry point for authentication mutations.
   * Returns namespace resolver that handles signUp, signIn, signOut, tokenRefresh.
   */
  authMutation() {
    return this.resolvers.authMutation({});
  }

  /**
   * Entry point for user mutations.
   * Returns namespace resolver that handles user profile, email, password updates.
   */
  userMutation() {
    return this.resolvers.userMutation({});
  }

  /**
   * Entry point for role mutations.
   * Returns namespace resolver that handles role CRUD operations.
   */
  roleMutation() {
    return this.resolvers.roleMutation({});
  }

  /**
   * Entry point for organization mutations.
   * Returns namespace resolver that handles organization and member operations.
   */
  organizationMutation() {
    return this.resolvers.organizationMutation({});
  }

  /** Entry point for application realm management mutations. */
  applicationMutation() {
    return this.resolvers.applicationMutation({});
  }
}
