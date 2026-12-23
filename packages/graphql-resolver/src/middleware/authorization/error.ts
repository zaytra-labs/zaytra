import { GraphQLError } from "graphql";

/**
 * Error thrown when authorization fails and onDeny is 'throw'. It reaches the client as
 * `FORBIDDEN`: a denied policy is an expected answer, not a server failure.
 */
export class TypeAuthorizationError extends GraphQLError {
  constructor(
    public readonly resource: string,
    public readonly action: string,
  ) {
    super(`Access denied: ${resource}:${action}`, { extensions: { code: "FORBIDDEN" } });
    this.name = "TypeAuthorizationError";
  }
}

/**
 * Error thrown when @TypePolicy is configured on a resolver that cannot
 * perform authorization.
 */
export class TypeAuthorizationConfigurationError extends Error {
  constructor(public readonly typeName: string) {
    super(
      `@TypePolicy on ${typeName || "anonymous type"} requires an authProvider implementing Authorizer`,
    );
    this.name = "TypeAuthorizationConfigurationError";
  }
}
