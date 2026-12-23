import { GraphQLError, Kind } from "graphql";

const PUBLIC_CODES = new Set([
  "GRAPHQL_PARSE_FAILED",
  "GRAPHQL_VALIDATION_FAILED",
  "BAD_USER_INPUT",
  "BAD_REQUEST",
  "PAGE_SIZE_TOO_LARGE",
  "UNAUTHENTICATED",
  "FORBIDDEN",
]);

/** The code is public, but the message of the service can name what the client may not see. */
const FIXED_MESSAGES = new Map([
  ["INVALID_ID", "Invalid ID"],
  ["NOT_FOUND", "Not found"],
]);

/** Transport/subgraph error codes do not make diagnostic messages public. */
export function maskGatewayError(error: unknown): Error {
  if (error instanceof GraphQLError) {
    const code = String(error.extensions.code);
    const message = FIXED_MESSAGES.get(code);
    if (message) {
      return new GraphQLError(message, {
        nodes: error.nodes,
        path: error.path,
        extensions: { code },
      });
    }
  }
  if (error instanceof GraphQLError && PUBLIC_CODES.has(String(error.extensions.code))) {
    return new GraphQLError(error.message, {
      nodes: error.nodes,
      path: error.path,
      extensions: { code: error.extensions.code },
    });
  }
  // The value of a variable is checked before execution, so the message holds only client input.
  if (
    error instanceof GraphQLError &&
    !error.path &&
    error.nodes?.[0]?.kind === Kind.VARIABLE_DEFINITION
  ) {
    return new GraphQLError(error.message, {
      nodes: error.nodes,
      extensions: { code: "BAD_USER_INPUT" },
    });
  }
  return new GraphQLError("Internal server error", {
    ...(error instanceof GraphQLError ? { path: error.path } : {}),
    extensions: { code: "INTERNAL_SERVER_ERROR" },
  });
}
