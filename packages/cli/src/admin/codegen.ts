import { join, relative } from "node:path";
import { generate } from "@graphql-codegen/cli";
import { glob } from "glob";
import { ADMIN_GENERATED_GRAPHQL_FILE } from "./conventions.js";
import { discoverAdminModules } from "./discovery.js";

/** Supergraph scalars in operation types; they match the e2e codegen. */
export const ADMIN_CODEGEN_SCALARS = {
  BigInt: "string",
  DateTime: "string",
  Decimal: "string",
  Email: "string",
  JSON: "Record<string, unknown>",
  URL: "string",
} as const;

export interface AdminCodegenContext {
  readonly root: string;
  readonly framework: boolean;
  /** Project admin supergraph (`zaytra schema build`). */
  readonly schema: string;
}

/** Module GraphQL operations: `**\/*.graphql` in the module directory, except `node_modules` and `__generated__`. */
export async function adminModuleDocuments(moduleDir: string): Promise<string[]> {
  return (
    await glob("**/*.graphql", {
      cwd: moduleDir,
      absolute: true,
      ignore: ["**/node_modules/**", "**/__generated__/**"],
    })
  ).sort();
}

/**
 * Operation types and `TypedDocumentNode` for the `*.graphql` of each admin module from the admin supergraph:
 * `<module dir>/__generated__/graphql.ts`. The module imports documents by relative path and
 * passes them to `useAdminGraphql().query/mutate` or to `@apollo/client/react` hooks. A module without
 * `*.graphql` is skipped.
 */
export async function generateAdminDocuments(context: AdminCodegenContext): Promise<string[]> {
  const written: string[] = [];
  for (const source of discoverAdminModules(context)) {
    const documents = await adminModuleDocuments(source.dir);
    if (documents.length === 0) {
      continue;
    }
    const output = join(source.dir, ADMIN_GENERATED_GRAPHQL_FILE);
    await generate(
      {
        cwd: context.root,
        overwrite: true,
        silent: true,
        schema: context.schema,
        documents,
        generates: {
          [output]: {
            plugins: ["typescript", "typescript-operations", "typed-document-node"],
            config: {
              onlyOperationTypes: true,
              useTypeImports: true,
              defaultScalarType: "unknown",
              scalars: ADMIN_CODEGEN_SCALARS,
            },
          },
        },
      },
      true,
    );
    written.push(relative(context.root, output));
  }
  return written;
}
