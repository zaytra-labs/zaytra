import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parse, print, visit } from "graphql";

const source = await readFile(
  process.env.ZAYTRA_SUPERGRAPH_FILE ?? ".zaytra/build/supergraph-admin.graphql",
  "utf8",
);
// The address depends on the topology; the rest of the AST, including external SDL and
// directives, is kept.
const document = visit(parse(source), {
  Directive(node) {
    if (node.name.value !== "join__graph") {
      return;
    }
    return {
      ...node,
      arguments: node.arguments?.map((argument) =>
        argument.name.value === "url"
          ? {
              ...argument,
              value: { kind: "StringValue", value: "http://subgraph.invalid/graphql" },
            }
          : argument,
      ),
    };
  },
});
// The GraphQL printer indents blank lines inside block descriptions.
const actual = print(document).replace(/^ +$/gm, "") + "\n";
const path = new URL("../snapshots/admin-schema.graphql", import.meta.url);
if (process.argv.includes("--update")) {
  await writeFile(path, actual);
} else {
  assert.equal(actual, await readFile(path, "utf8"), "Supergraph changed");
}
