import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { loadSubgraphFiles, withTemporalScalars } from "@zaytra/graphql-admin-foundation";
import { resolvers } from "../../api/graphql-admin/resolvers/index.js";

const directory = new URL("../../api/graphql-admin/schema/", import.meta.url);
const packages = new URL("../../../../../packages/", import.meta.url);

/** The Admin subgraph exactly as IAM serves it, without an HTTP server. */
export function adminSchema() {
  const documents = loadSubgraphFiles([
    fileURLToPath(new URL("graphql-admin-foundation/graphql/foundation.graphql", packages)),
    fileURLToPath(new URL("reference-data/graphql/shared-locale.graphql", packages)),
    ...readdirSync(directory)
      .filter((name) => name.endsWith(".graphql"))
      .sort()
      .map((name) => fileURLToPath(new URL(name, directory))),
  ]);
  const modules = documents.map((typeDefs) => ({
    typeDefs,
    resolvers: withTemporalScalars(documents, resolvers),
  }));
  return buildSubgraphSchema(modules as Parameters<typeof buildSubgraphSchema>[0]);
}
