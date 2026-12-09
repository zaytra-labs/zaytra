import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { DocumentNode } from "graphql";
import { gql } from "graphql-tag";

/**
 * Directory of the shared SDL inside a unit's built schema. The build copies `foundation.graphql`
 * and the SDL of `@zaytra/reference-data` here, so a subgraph does not declare scalars, `Node` and
 * reference enums itself.
 */
export const SHARED_SCHEMA_DIRECTORY = "__shared__";

/**
 * All SDL modules of a built subgraph: the shared SDL and the unit's `*.graphql`, including
 * generated filters. The order is stable so that the schema does not depend on the file system.
 */
export function loadSubgraphTypeDefs(schemaDirectory: string): DocumentNode[] {
  return listSchemaFiles(schemaDirectory)
    .sort((left, right) =>
      sortKey(schemaDirectory, left).localeCompare(sortKey(schemaDirectory, right)),
    )
    .map((file) => gql(readFileSync(file, "utf8")));
}

function listSchemaFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return listSchemaFiles(path);
    }
    return entry.isFile() && entry.name.endsWith(".graphql") ? [path] : [];
  });
}

/** Shared SDL comes first: definition conflict messages then point to the unit's file. */
function sortKey(schemaDirectory: string, file: string): string {
  const path = relative(schemaDirectory, file);
  return `${path.startsWith(`${SHARED_SCHEMA_DIRECTORY}/`) ? 0 : 1}:${path}`;
}
