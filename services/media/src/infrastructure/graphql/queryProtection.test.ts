import { describe, it, expect, jest } from "@jest/globals";
import { fileURLToPath } from "node:url";
import { ApolloServer } from "@apollo/server";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { loadSubgraphFiles } from "@zaytra/graphql-admin-foundation";
import { GraphQLError } from "graphql";
import { buildQueryProtectionOptions } from "./queryProtection.js";
import { ServiceContext } from "../../context/types.js";
import type { GlobalConfig } from "@zaytra/service-config";

const production = buildQueryProtectionOptions({ environment: "production" } as GlobalConfig);

describe("production GraphQL errors", () => {
  it.each(["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "INVALID_ID", "BAD_USER_INPUT"])(
    "keeps the public code %s without its details",
    (code) => {
      const error = { message: "Refused", extensions: { code, stacktrace: ["secret"] } };
      expect(production.formatError(error)).toEqual({ message: "Refused", extensions: { code } });
    },
  );
  it("SC-x2c9 a context without a project or a session has a public code", () => {
    const context = new ServiceContext({
      requestId: "request",
      kernel: {} as ServiceContext["kernel"],
      loaders: {} as ServiceContext["loaders"],
    });
    const unauthenticated = expect.objectContaining({ extensions: { code: "UNAUTHENTICATED" } });
    expect(() => context.project).toThrow(unauthenticated);
    expect(() => context.user).toThrow(unauthenticated);
  });
  it("masks Apollo exceptions with an automatically added INTERNAL_SERVER_ERROR", async () => {
    const server = new ApolloServer({
      typeDefs: "type Query { internal: String, forbidden: String }",
      resolvers: {
        Query: {
          internal: () => {
            throw new Error("secret database detail");
          },
          forbidden: () => {
            throw new GraphQLError("Access denied", { extensions: { code: "FORBIDDEN" } });
          },
        },
      },
      ...production,
      includeStacktraceInErrorResponses: true,
    });
    try {
      const response = await server.executeOperation({ query: "{ internal forbidden }" });
      expect(response.body.kind).toBe("single");
      if (response.body.kind !== "single") {
        throw new Error("Expected single response");
      }
      expect(response.body.singleResult.errors).toEqual([
        { message: "Internal server error", extensions: { code: "INTERNAL_SERVER_ERROR" } },
        expect.objectContaining({ message: "Access denied", extensions: { code: "FORBIDDEN" } }),
      ]);
    } finally {
      await server.stop();
    }
  });
});

describe("public file filters", () => {
  const documents = loadSubgraphFiles(
    [
      "../../../../../packages/graphql-admin-foundation/graphql/foundation.graphql",
      "../../api/graphql-admin/schema/base.graphql",
      "../../api/graphql-admin/schema/file.graphql",
      "../../api/graphql-admin/schema/relay.graphql",
      "../../api/graphql-admin/schema/url-upload.graphql",
      "../../api/graphql-admin/schema/__generated__/filters.graphql",
    ].map((path) => fileURLToPath(new URL(path, import.meta.url))),
  );

  it("SC-b8n5 the schema rejects internal fields in filters and sorting before the read", async () => {
    const files = jest.fn(() => ({ totalCount: 0 }));
    const server = new ApolloServer({
      schema: buildSubgraphSchema(
        documents.map((typeDefs) => ({ typeDefs, resolvers: { Query: { files } } })),
      ),
    });
    const read = async (args: string) => {
      const { body } = await server.executeOperation({
        query: `{ files(first: 1, ${args}) { totalCount } }`,
      });
      return body.kind === "single" ? body.singleResult.errors : undefined;
    };
    try {
      expect(await read(`where: { originalName: { _eq: "a" } }`)).toBeUndefined();
      expect(await read(`orderBy: [{ field: originalName, direction: asc }]`)).toBeUndefined();
      expect(files).toHaveBeenCalledTimes(2);
      for (const field of [
        "assetGroupId",
        "url",
        "previewFileId",
        "thumbhash",
        "processingError",
        "sourceUrl",
        "idempotencyKey",
        "meta",
      ]) {
        for (const args of [
          `where: { ${field}: { _eq: "a" } }`,
          `orderBy: [{ field: ${field}, direction: asc }]`,
        ]) {
          expect(await read(args)).toEqual([
            expect.objectContaining({
              message: expect.stringContaining(`"${field}"`),
              extensions: expect.objectContaining({ code: "GRAPHQL_VALIDATION_FAILED" }),
            }),
          ]);
        }
      }
      expect(files).toHaveBeenCalledTimes(2);
    } finally {
      await server.stop();
    }
  });
});
