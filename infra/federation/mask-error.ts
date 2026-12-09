import { GraphQLError } from "graphql";

const PUBLIC_CODES = new Set([
  "GRAPHQL_PARSE_FAILED",
  "GRAPHQL_VALIDATION_FAILED",
  "BAD_USER_INPUT",
  "BAD_REQUEST",
  "UNAUTHENTICATED",
  "FORBIDDEN",
]);

/** Transport/subgraph error codes do not make diagnostic messages public. */
export function maskGatewayError(error: unknown): Error {
  if (error instanceof GraphQLError && PUBLIC_CODES.has(String(error.extensions.code))) {
    return new GraphQLError(error.message, {
      nodes: error.nodes,
      path: error.path,
      extensions: { code: error.extensions.code },
    });
  }
  return new GraphQLError("Internal server error", {
    ...(error instanceof GraphQLError ? { path: error.path } : {}),
    extensions: { code: "INTERNAL_SERVER_ERROR" },
  });
}
