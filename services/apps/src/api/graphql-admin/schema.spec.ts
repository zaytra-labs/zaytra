import { describe, expect, it } from "@jest/globals";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { SHARED_SCHEMA_DIRECTORY, loadSubgraphTypeDefs } from "@zaytra/graphql-admin-foundation";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const directory = dirname(fileURLToPath(import.meta.url));
const packagesDirectory = join(directory, "../../../../../packages");

describe("Apps Admin runtime schema", () => {
  it("builds the Admin API runtime SDL together with the shared SDL", () => {
    const target = mkdtempSync(join(tmpdir(), "apps-admin-schema-"));
    try {
      cpSync(join(directory, "schema"), target, { recursive: true });
      cpSync(
        join(packagesDirectory, "graphql-admin-foundation/graphql"),
        join(target, SHARED_SCHEMA_DIRECTORY),
        { recursive: true },
      );
      cpSync(
        join(packagesDirectory, "reference-data/graphql"),
        join(target, SHARED_SCHEMA_DIRECTORY),
        { recursive: true },
      );
      const schema = buildSubgraphSchema(
        loadSubgraphTypeDefs(target).map((typeDefs) => ({ typeDefs })),
      );
      expect(schema.getType("AppsQuery")?.toString()).toBe("AppsQuery");
      expect(schema.getType("DateTime")?.toString()).toBe("DateTime");
      expect(schema.getQueryType()?.getFields().adminExtensions?.type.toString()).toBe(
        "[AdminExtension!]!",
      );
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });
});
