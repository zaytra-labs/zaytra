import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildSubgraphSchema } from "@apollo/subgraph";
import {
  adminRootFields,
  assertRootResolvers,
  composeRootFields,
  loadSubgraphFiles,
  loadSubgraphTypeDefs,
} from "@zaytra/graphql-admin-foundation";
import { Logger } from "@graphql-hive/logger";
import { getComposedSchemaFromConfig, loadGraphQLHTTPSubgraph } from "@graphql-mesh/compose-cli";
import { unitVariables } from "../scaffold/naming.js";
import { renderText, templatePath } from "../scaffold/templates.js";
import { parse, print } from "graphql";

for (const imports of [
  undefined,
  '["@key"]',
  '["@key", "@shareable"]',
  '[{name: "@shareable", as: "@shared"}]',
]) {
  test(`SC-pj8n: shared SDL with federation imports ${imports ?? "absent"}`, () => {
    const directory = mkdtempSync(join(tmpdir(), "zaytra-schema-"));
    try {
      const shared = join(directory, "foundation.graphql");
      const service = join(directory, "service.graphql");
      writeFileSync(shared, "type PageInfo @shareable { hasNextPage: Boolean! }");
      const link = imports
        ? `extend schema @link(url: "https://specs.apollo.dev/federation/v2.7", import: ${imports})`
        : "";
      const entity =
        imports === undefined
          ? 'directive @custom on OBJECT type Item @key(fields: "id") @custom { id: ID! }'
          : "";
      const source = `${link}\n${entity}\ntype Query { pageInfo: PageInfo! }`;
      writeFileSync(service, source);
      for (const docs of [loadSubgraphFiles([shared, service]), loadSubgraphTypeDefs(directory)]) {
        const sdl = docs.map(print).join("\n");
        assert.equal(sdl.match(/"@shareable"/g)?.length, 1);
        if (entity || imports?.includes("@key")) {
          assert.equal(sdl.match(/"@key"/g)?.length, 1);
          assert.doesNotMatch(sdl, /"@custom"/);
        }
        assert.ok(buildSubgraphSchema(docs).getType("PageInfo"));
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}

test("SC-pj8t: two generated service schemas compose into distinct flat status fields", async () => {
  const directory = mkdtempSync(join(tmpdir(), "zaytra-admin-roots-"));
  try {
    const template = readFileSync(
      templatePath(
        "units",
        "service",
        "src",
        "api",
        "graphql-admin",
        "schema",
        "__name__.graphql.tmpl",
      ),
      "utf8",
    );
    const subgraphs = ["billing", "crm-sync"].map((name) => {
      const file = join(directory, name + ".graphql");
      writeFileSync(file, renderText(template, unitVariables(name)));
      return {
        file,
        sourceHandler: loadGraphQLHTTPSubgraph(name, {
          source: file,
          endpoint: "http://localhost/" + name,
        }),
      };
    });
    const docs = loadSubgraphFiles(subgraphs.map(({ file }) => file));
    assert.deepEqual([...adminRootFields(docs).Query].sort(), ["billingStatus", "crmSyncStatus"]);
    const schema = await getComposedSchemaFromConfig(
      { cwd: directory, subgraphs },
      new Logger({ level: "warn" }),
    );
    assert.match(schema, /billingStatus: String!/);
    assert.match(schema, /crmSyncStatus: String!/);
    assert.doesNotMatch(schema, /billingQuery|crmSyncQuery/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("SC-pj8t: root ownership must be unique, complete and match both definitions and extensions", () => {
  const docs = [parse("type Query { status: String } extend type Query { second: Int }")];
  const status = () => "ok";
  const second = () => 1;
  assertRootResolvers(docs, { Query: composeRootFields({ status }, { second }) });
  assert.throws(() => composeRootFields({ status }, { status }), /Duplicate root field owner/);
  assert.throws(
    () => adminRootFields([...docs, parse("extend type Query { status: String }")]),
    /Duplicate SDL field/,
  );
  assert.throws(
    () => adminRootFields([parse("type Query { service: [ProductQuery!]! }")]),
    /namespaces/,
  );
  assert.throws(
    () => adminRootFields([parse("type Mutation { productMutation: Product! }")]),
    /namespaces/,
  );
  assert.throws(() => assertRootResolvers(docs, { Query: { status } }), /Missing Query/);
  assert.throws(
    () => assertRootResolvers(docs, { Query: { status, second, helper: second } }),
    /Unexpected root/,
  );
});

test("SC-op69 IAM Ops composes without project selection or tenant roots", async () => {
  const { discoverOpsSubgraphs, discoverSubgraphs } = await import("./schema.js");
  const { getProject } = await import("../project.js");
  const project = getProject();
  const sources = discoverOpsSubgraphs(project);
  const iam = sources.find((item) => item.unit.name === "iam")!;
  assert.ok(iam);
  const files = await iam.schemaFiles();
  const roots = adminRootFields(loadSubgraphFiles(files));
  const tenant = discoverSubgraphs(project).find((item) => item.unit.name === "iam")!;
  const admin = adminRootFields(loadSubgraphFiles(await tenant.schemaFiles()));
  assert.ok(admin.Query.has("currentUser"));
  assert.ok(roots.Query.has("currentOperator"));
  for (const root of ["Query", "Mutation"] as const) {
    for (const field of roots[root]) {
      assert.ok(!admin[root].has(field));
    }
  }
  const schema = await getComposedSchemaFromConfig(
    {
      cwd: project.root,
      subgraphs: [
        {
          sourceHandler: loadGraphQLHTTPSubgraph(iam.name, {
            source: files[0]!,
            endpoint: "http://iam/internal/ops/graphql",
          }),
        },
      ],
    },
    new Logger({ level: "warn" }),
  );
  assert.match(schema, /currentOperator:\s*Operator!/);
  assert.doesNotMatch(schema, /currentProject|currentUser|organizationCreate/);
});
