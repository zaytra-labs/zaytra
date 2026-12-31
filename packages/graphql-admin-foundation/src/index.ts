import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  Kind,
  visit,
  type DocumentNode,
  type GraphQLFieldResolver,
  type DirectiveNode,
} from "graphql";
import { gql } from "graphql-tag";
export { apiTimestamp, timestampFields, withTemporalScalars } from "./temporal.js";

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
  return loadSubgraphFiles(
    listSchemaFiles(schemaDirectory).sort((left, right) =>
      sortKey(schemaDirectory, left).localeCompare(sortKey(schemaDirectory, right)),
    ),
  );
}

// Only infer Federation v2.7 directives when the service has no explicit Federation link.
const federationDirectives = [
  "shareable",
  "key",
  "external",
  "requires",
  "provides",
  "extends",
  "tag",
  "inaccessible",
  "override",
  "composeDirective",
  "interfaceObject",
  "authenticated",
  "requiresScopes",
  "policy",
];

/** CLI composition and runtime must import the directive used by the shared PageInfo. */
export function loadSubgraphFiles(files: readonly string[]): DocumentNode[] {
  const documents = files.map((file) => gql(readFileSync(file, "utf8")));
  let federation: DirectiveNode | undefined;
  const used = new Set<string>();
  const declared = new Set<string>();
  for (const document of documents) {
    visit(document, {
      DirectiveDefinition(node) {
        declared.add(node.name.value);
      },
      Directive(node) {
        used.add(node.name.value);
        if (node.name.value !== "link") {
          return;
        }
        const url = node.arguments?.find((arg) => arg.name.value === "url")?.value;
        if (
          url?.kind === Kind.STRING &&
          url.value.startsWith("https://specs.apollo.dev/federation/")
        ) {
          federation = node;
        }
      },
    });
  }
  if (!used.has("shareable")) {
    return documents;
  }
  if (!federation) {
    const imports = federationDirectives
      .filter((name) => used.has(name) && !declared.has(name))
      .map((name) => `@${name}`);
    return [
      gql`
        extend schema @link(url: "https://specs.apollo.dev/federation/v2.7", import: ${JSON.stringify(imports)})
      `,
      ...documents,
    ];
  }
  const args = federation.arguments ?? [];
  const imports = args.find((arg) => arg.name.value === "import")?.value;
  const values =
    imports?.kind === Kind.LIST ? imports.values : [imports].filter((value) => value !== undefined);
  for (const value of values) {
    if (value.kind === Kind.STRING && value.value === "@shareable") {
      return documents;
    }
    if (value.kind !== Kind.OBJECT) {
      continue;
    }
    const name = value.fields.find((field) => field.name.value === "name")?.value;
    if (name?.kind !== Kind.STRING || name.value !== "@shareable") {
      continue;
    }
    const as = value.fields.find((field) => field.name.value === "as")?.value;
    if (as?.kind !== Kind.STRING) {
      return documents;
    }
    const alias = as.value.slice(1);
    return documents.map((document) =>
      visit(document, {
        Directive: (node) =>
          node.name.value === "shareable"
            ? { ...node, name: { ...node.name, value: alias } }
            : undefined,
      }),
    );
  }
  const updated: DirectiveNode = {
    ...federation,
    arguments: [
      ...args.filter((arg) => arg.name.value !== "import"),
      {
        kind: Kind.ARGUMENT,
        name: { kind: Kind.NAME, value: "import" },
        value: { kind: Kind.LIST, values: [...values, { kind: Kind.STRING, value: "@shareable" }] },
      },
    ],
  };
  return documents.map((document) =>
    visit(document, { Directive: (node) => (node === federation ? updated : undefined) }),
  );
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

/** Combine field owners without allowing a later module to overwrite another module. */
export function composeRootFields<TContext>(
  ...modules: Readonly<Record<string, GraphQLFieldResolver<unknown, TContext>>>[]
): Record<string, GraphQLFieldResolver<unknown, TContext>> {
  const fields = Object.create(null);
  for (const owner of modules) {
    for (const [name, resolver] of Object.entries(owner)) {
      if (Object.prototype.hasOwnProperty.call(fields, name)) {
        throw new Error("Duplicate root field owner: " + name);
      }
      fields[name] = resolver;
    }
  }
  return fields;
}

/** The SDL is the allowlist. Include extensions, and reject collisions before composition. */
export function adminRootFields(documents: readonly DocumentNode[]) {
  const fields = { Query: new Set<string>(), Mutation: new Set<string>() };
  for (const { definitions } of documents) {
    for (const node of definitions) {
      if (node.kind !== Kind.OBJECT_TYPE_DEFINITION && node.kind !== Kind.OBJECT_TYPE_EXTENSION) {
        continue;
      }
      const root = node.name.value;
      if (root !== "Query" && root !== "Mutation") {
        continue;
      }
      for (const field of node.fields ?? []) {
        const name = field.name.value;
        let result = field.type;
        while (result.kind !== Kind.NAMED_TYPE) {
          result = result.type;
        }
        if (/(Query|Mutation)$/.test(name) || /(Query|Mutation)$/.test(result.name.value)) {
          throw new Error("Admin root namespaces are not allowed: " + root + "." + name);
        }
        if (fields[root].has(name)) {
          throw new Error("Duplicate SDL field: " + root + "." + name);
        }
        fields[root].add(name);
      }
    }
  }
  return fields;
}

/** Check the complete local SDL before Apollo installs Federation infrastructure fields. */
export function assertRootResolvers(
  documents: readonly DocumentNode[],
  resolvers: Readonly<Record<string, unknown>>,
): void {
  const expected = adminRootFields(documents);
  for (const root of ["Query", "Mutation"] as const) {
    for (const [name, resolver] of Object.entries(resolvers[root] ?? {})) {
      if (!expected[root].delete(name) || typeof resolver !== "function") {
        throw new Error("Unexpected root resolver: " + root + "." + name);
      }
    }
    if (expected[root].size) {
      throw new Error("Missing " + root + " resolvers: " + [...expected[root]].join(", "));
    }
  }
}
