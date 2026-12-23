import type { GraphQLFormattedError } from "graphql";
import depthLimit from "graphql-depth-limit";
import { isDevelopment, type GlobalConfig } from "@zaytra/service-config";

const MAX_QUERY_DEPTH = 8;
const SAFE_ERROR_CODES = new Set([
  "GRAPHQL_PARSE_FAILED",
  "GRAPHQL_VALIDATION_FAILED",
  "BAD_USER_INPUT",
  "BAD_REQUEST",
  "PAGE_SIZE_TOO_LARGE",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "INVALID_ID",
  "NOT_FOUND",
]);

/**
 * Shared depth limit, introspection gating, and error masking for the admin
 * Apollo server.
 */
export function buildQueryProtectionOptions(global: GlobalConfig) {
  return {
    introspection: isDevelopment(global),
    validationRules: [depthLimit(MAX_QUERY_DEPTH)],
    formatError: (formattedError: GraphQLFormattedError): GraphQLFormattedError => {
      if (isDevelopment(global)) {
        return formattedError;
      }
      if (SAFE_ERROR_CODES.has(String(formattedError.extensions?.code))) {
        return { ...formattedError, extensions: { code: formattedError.extensions!.code } };
      }
      return {
        message: "Internal server error",
        extensions: { code: "INTERNAL_SERVER_ERROR" },
      };
    },
  };
}
