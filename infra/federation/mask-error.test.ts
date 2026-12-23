import assert from "node:assert/strict";
import { it } from "node:test";
import { buildSchema, execute, GraphQLError, parse } from "graphql";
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

it("explains a wrong variable of the client and still masks other errors without a path", () => {
  const schema = buildSchema("type Query { files(first: Int): Int }");
  const document = parse("query Files($first: Int) { files(first: $first) }");
  const { errors } = execute({ schema, document, variableValues: { first: 1.5 } }) as {
    errors: GraphQLError[];
  };
  const error = maskGatewayError(errors[0]) as GraphQLError;
  assert.match(error.message, /\$first.*1\.5/u);
  assert.deepEqual(error.extensions, { code: "BAD_USER_INPUT" });
  assert.equal(maskGatewayError(new GraphQLError("private")).message, "Internal server error");
});

it("SC-gq47 keeps the code of a missing object and hides the message of the service", () => {
  const error = maskGatewayError(
    new GraphQLError("private", { path: ["definitions"], extensions: { code: "NOT_FOUND" } }),
  ) as GraphQLError;
  assert.equal(error.message, "Not found");
  assert.deepEqual(error.path, ["definitions"]);
  assert.deepEqual(error.extensions, { code: "NOT_FOUND" });
});

it("SC-a9f5 keeps the code of an oversized page", () => {
  const error = maskGatewayError(
    new GraphQLError("Too large", { extensions: { code: "PAGE_SIZE_TOO_LARGE" } }),
  ) as GraphQLError;
  assert.deepEqual(error.extensions, { code: "PAGE_SIZE_TOO_LARGE" });
});

it("SC-2vez preserves the aliased path and masks the invalid identifier and diagnostics", () => {
  const error = maskGatewayError(
    new GraphQLError("private input", {
      path: ["access", "decision"],
      extensions: { code: "INVALID_ID", stacktrace: ["private path"] },
    }),
  ) as GraphQLError;
  assert.equal(error.message, "Invalid ID");
  assert.deepEqual(error.path, ["access", "decision"]);
  assert.deepEqual(error.extensions, { code: "INVALID_ID" });
});
