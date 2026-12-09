import assert from "node:assert/strict";
import { it } from "node:test";
import { GraphQLError } from "graphql";
import { maskGatewayError } from "./mask-error.js";
it("does not disclose a subgraph error even without originalError", () => {
  const error = maskGatewayError(
    new GraphQLError("private SQL", {
      extensions: { code: "INTERNAL_SERVER_ERROR", stacktrace: ["private path"] },
      path: ["query"],
    }),
  ) as GraphQLError;
  assert.equal(error.message, "Internal server error");
  assert.deepEqual(error.extensions, { code: "INTERNAL_SERVER_ERROR" });
  assert.deepEqual(error.path, ["query"]);
});
it("keeps the public code while removing diagnostic extensions", () => {
  const error = maskGatewayError(
    new GraphQLError("Access denied", {
      extensions: { code: "FORBIDDEN", stacktrace: ["private path"] },
    }),
  ) as GraphQLError;
  assert.equal(error.message, "Access denied");
  assert.deepEqual(error.extensions, { code: "FORBIDDEN" });
});
