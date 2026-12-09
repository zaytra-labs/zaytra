import { readFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "glob";
import { parse } from "graphql";

const definitionKinds = new Set([
  "ScalarTypeDefinition",
  "ObjectTypeDefinition",
  "InterfaceTypeDefinition",
  "UnionTypeDefinition",
  "EnumTypeDefinition",
  "InputObjectTypeDefinition",
]);

const extensionKinds = new Set([
  "ScalarTypeExtension",
  "ObjectTypeExtension",
  "InterfaceTypeExtension",
  "UnionTypeExtension",
  "EnumTypeExtension",
  "InputObjectTypeExtension",
]);

const ADMIN_SCHEMA_DIR = "src/api/graphql-admin/schema";
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
// Shared SDL is included in every subgraph, so its definitions take part in the duplicate check.
const sharedSchemaFiles = [
  join(repositoryRoot, "packages/graphql-admin-foundation/graphql/foundation.graphql"),
  ...globSync("packages/reference-data/graphql/*.graphql", {
    absolute: true,
    cwd: repositoryRoot,
    nodir: true,
  }),
].map((file) => resolve(file));

const subgraphsByUnit = new Map();

function findUnitRoot(filename) {
  const marker = `${sep}${ADMIN_SCHEMA_DIR.split("/").join(sep)}${sep}`;
  const index = filename.indexOf(marker);
  return index === -1 ? null : filename.slice(0, index);
}

function loadSubgraph(unitRoot) {
  const cached = subgraphsByUnit.get(unitRoot);
  if (cached) {
    return cached;
  }

  const files = new Set(
    globSync(`${ADMIN_SCHEMA_DIR}/**/*.graphql`, {
      absolute: true,
      cwd: unitRoot,
      nodir: true,
    }).map((file) => resolve(file)),
  );
  const definitions = new Map();

  for (const file of [...sharedSchemaFiles, ...files]) {
    const document = parse(readFileSync(file, "utf8"));
    for (const definition of document.definitions) {
      if (!definitionKinds.has(definition.kind) || !definition.name) {
        continue;
      }

      const occurrences = definitions.get(definition.name.value) ?? [];
      occurrences.push(file);
      definitions.set(definition.name.value, occurrences);
    }
  }

  const subgraph = { definitions, files, name: basename(unitRoot) };
  subgraphsByUnit.set(unitRoot, subgraph);
  return subgraph;
}

export const noDuplicateTypesInSubgraph = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallows repeated definitions and local type extensions in a subgraph.",
    },
    schema: [],
  },
  create(context) {
    const filename = resolve(context.getFilename());
    const unitRoot = findUnitRoot(filename);
    const subgraphs = unitRoot
      ? [loadSubgraph(unitRoot)].filter((subgraph) => subgraph.files.has(filename))
      : [];

    function check(node) {
      const name = node.name.value;

      for (const subgraph of subgraphs) {
        const definitions = subgraph.definitions.get(name) ?? [];
        const isDuplicateDefinition = definitionKinds.has(node.type) && definitions.length > 1;
        const isLocalExtension = extensionKinds.has(node.type) && definitions.length > 0;

        if (isDuplicateDefinition || isLocalExtension) {
          context.report({
            node,
            message: `Type \`${name}\` is declared more than once in subgraph \`${subgraph.name}\`.`,
          });
          return;
        }
      }
    }

    return Object.fromEntries([...definitionKinds, ...extensionKinds].map((kind) => [kind, check]));
  },
};
