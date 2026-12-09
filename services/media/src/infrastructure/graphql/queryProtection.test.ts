import { describe, it, expect } from "@jest/globals";
import { ApolloServer } from "@apollo/server";
import { GraphQLError } from "graphql";
import { buildQueryProtectionOptions } from "./queryProtection.js";
import type { GlobalConfig } from "@zaytra/service-config";

describe("production GraphQL errors", () => {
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
      ...buildQueryProtectionOptions({ environment: "production" } as GlobalConfig),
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
