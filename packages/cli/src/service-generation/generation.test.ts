import { createPlatformManifest, writeUnitsManifest } from "../platform-manifest.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import { analyzeService } from "./analyze.js";
import {
  declarationDirectory,
  generateService,
  generateProjectServices,
  generatedEntry,
  validateGeneratedService,
} from "./generate.js";
import { readGeneratedServiceDeclaration } from "@zaytra/service-config";
import type { Project } from "../project.js";
import type { ProjectUnit } from "../project-units.js";
const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
function fixture(name = "example") {
  const root = mkdtempSync(join(tmpdir(), "zaytra-generation-"));
  const unit: ProjectUnit = { kind: "service", name, path: join(root, "services", name) };
  const project: Project = {
    root,
    framework: true,
    buildDir: join(root, ".zaytra/build"),
    platformManifest: "",
    projectManifest: "",
  };
  const write = (file: string, source: string) => {
    const target = join(unit.path, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source);
  };
  write("src/service.ts", "export default {};");
  return { unit, project, write, close: () => rmSync(root, { recursive: true, force: true }) };
}
for (const name of ["audit", "events"]) {
  test(`${name}: generated declaration matches committed characterization snapshot`, () => {
    const f = fixture(name);
    try {
      cpSync(
        join(repository, "packages/cli/test-fixtures/service-generation", name, "src"),
        join(f.unit.path, "src"),
        { recursive: true },
      );
      generateService(f.unit, f.project);
      const snapshots = JSON.parse(
        readFileSync(join(repository, "e2e/snapshots/declarations.json"), "utf8"),
        // Only a handwritten declaration can set it: @Workflow has no such option.
        (field, value) => (field === "commandRecovery" ? undefined : value),
      );
      const actual = JSON.parse(
        readFileSync(join(declarationDirectory(f.unit, f.project), "declaration.json"), "utf8"),
      );
      // Array order in the characterization snapshot is canonical, not discovery order.
      const canonical = (value: any): any => {
        if (Array.isArray(value)) {
          return value
            .map(canonical)
            .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        }
        if (value && typeof value === "object") {
          return Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, canonical(value[k])]),
          );
        }
        return value;
      };
      assert.deepEqual(
        canonical(actual),
        canonical(snapshots.find((s: any) => s.service === name)),
      );
      validateGeneratedService(f.unit, f.project);
    } finally {
      f.close();
    }
  });
}
test("AST discovers aliases, namespaces, multiple classes and path policies without importing code", () => {
  const f = fixture();
  try {
    f.write(
      "src/workflows/not-a-class-name.ts",
      `import { Workflow as Durable, Policy } from "@zaytra/service-runtime";
import * as runtime from "@zaytra/service-runtime";
throw new Error("must never execute");
export class First { @Durable("one", {queue: "background_operations", partition: "project", configName: "configured"}) @Policy({resource:"project.file", action:"read", projectPath:"projectId"}) async run() {} }
export class Second { @runtime.Workflow("two", {execution:"direct", authorization:"account", waitsFor:["example.one"]}) async run() {} }
`,
    );
    const result = generateService(f.unit, f.project)!;
    assert.equal(result.workflows.length, 2);
    assert.equal(result.declaration.workflows[1]!.authorization, "account");
    assert.equal(result.declaration.workflows[0]!.className, "First");
    assert.equal(result.declaration.workflows[0]!.configName, "configured");
    assert.deepEqual(result.declaration.workflows[0]!.policies, [
      { resource: "project.file", action: "read", projectPath: "projectId" },
    ]);
    assert.match(readFileSync(generatedEntry(f.unit), "utf8"), /loadServiceDefinition/);
    assert.doesNotMatch(readFileSync(generatedEntry(f.unit), "utf8"), /not-a-class-name/);
  } finally {
    f.close();
  }
});
for (const [label, body] of [
  [
    "closure",
    '@Workflow("one") @Policy({resource:"x", action:"read", projectPath: (input) => input.id})',
  ],
  ["reference", "@Workflow(NAME)"],
  ["spread", '@Workflow("one", {...options})'],
  ["queue", '@Workflow("one", {execution:"queued", queue:"missing"})'],
  ["direct partition", '@Workflow("one", {execution:"direct", partition:"project"})'],
  ["unlisted service caller", '@Workflow("one", {serviceAccess:{callers:[],scope:"instance"}})'],
  [
    "project scope for account",
    '@Workflow("one", {authorization:"account", serviceAccess:{callers:["example"],scope:"project"}})',
  ],
  [
    "instance scope for tenant",
    '@Workflow("one", {authorization:"tenant", serviceAccess:{callers:["example"],scope:"instance"}})',
  ],
  [
    "event scope on an unrelated service",
    '@Workflow("one", {serviceAccess:{callers:["example"],scope:"event"}})',
  ],
  ["operator authorization", '@Workflow("one", {authorization:"operator"})'],
  ["unknown field", '@Workflow("one", {queu:"oops"})'],
]) {
  test(`rejects ${label} with diagnostic`, () => {
    const f = fixture();
    try {
      f.write(
        "src/workflows/W.ts",
        `import {Workflow, Policy} from "@zaytra/service-runtime"; export class W { ${body} run() {} }`,
      );
      assert.throws(() => analyzeService(f.unit));
    } finally {
      f.close();
    }
  });
}
test("SC-q7v8 event delivery requires a scope-bound ordering key", () => {
  const f = fixture("events");
  try {
    const fixtureRoot = join(
      repository,
      "packages/cli/test-fixtures/service-generation/events/src",
    );
    f.write("src/service.ts", readFileSync(join(fixtureRoot, "service.ts"), "utf8"));
    const source = readFileSync(join(fixtureRoot, "workflows/Events.ts"), "utf8");
    f.write("src/workflows/Events.ts", source);
    const declaration = analyzeService(f.unit).declaration;
    assert.equal(
      declaration.workflows.find((w) => w.name === "events.deliver")?.partition,
      "event",
    );
    for (const invalid of [
      source.replace('"orderingKey"', '"other"'),
      source.replaceAll('scope: "event"', 'scope: "organization"'),
    ]) {
      f.write("src/workflows/Events.ts", invalid);
      assert.throws(() => analyzeService(f.unit), /Missing scope-bound event ordering key/);
    }
  } finally {
    f.close();
  }
});

test("rejects dependency cycles and infra-to-domain edges", () => {
  const f = fixture();
  try {
    f.write(
      "src/service.ts",
      'export default {services: {a: service({dependsOn:["b"],create:()=>1}), b:service({dependsOn:["a"],create:()=>2})}};',
    );
    assert.throws(() => analyzeService(f.unit), /cycle/);
    f.write(
      "src/service.ts",
      'export default {services: {a: service({phase:"infra",dependsOn:["b"],create:()=>1}), b:service({create:()=>2})}};',
    );
    assert.throws(() => analyzeService(f.unit), /Infra/);
  } finally {
    f.close();
  }
});
test("rejects workflow decorators the AST cannot read into the declaration", () => {
  const cases = [
    `import {Workflow, Policy} from "@zaytra/service-runtime"; const Guard = Policy({resource:"x", action:"read"}); export class W { @Workflow("one") @Guard run() {} }`,
    `import {Workflow} from "@zaytra/service-runtime"; import {Policy} from "../policies.js"; export class W { @Workflow("one") @Policy({resource:"x", action:"read"}) run() {} }`,
    `import {Workflow} from "../decorators.js"; import {ServiceWorkflow} from "#service"; export class W extends ServiceWorkflow { @Workflow("one") run() {} }`,
  ];
  for (const source of cases) {
    const f = fixture();
    try {
      f.write("src/workflows/W.ts", source);
      assert.throws(() => analyzeService(f.unit), /zaytra\/runtime/);
    } finally {
      f.close();
    }
  }
});
test("rejects a factory dependency that is not created in every role of the dependent", () => {
  const f = fixture();
  try {
    f.write(
      "src/service.ts",
      'export default {services: {a: service({roles:["api"],create:()=>1}), b: service({dependsOn:["a"],create:()=>2})}};',
    );
    assert.throws(() => analyzeService(f.unit), /roles where its dependency a/);
    f.write(
      "src/service.ts",
      'export default {services: {a: service({create:()=>1}), b: service({roles:["api"],dependsOn:["a"],create:()=>2})}};',
    );
    assert.doesNotThrow(() => analyzeService(f.unit));
  } finally {
    f.close();
  }
});
test("reads only declaration fields of service.ts and accepts ordinary code elsewhere", () => {
  const f = fixture();
  try {
    f.write(
      "src/service.ts",
      `const config = schema; const env = {};
export default defineServiceOptions({
  config, env,
  lifecycle: { onStart: { async run() {} } },
  services: { bus: service({ phase: "infra", async create() { return 1; }, close(bus) {} }) },
  graphql: { admin: { requireProject: false, formatError(error) { return error; } } },
});`,
    );
    assert.doesNotThrow(() => analyzeService(f.unit));
    f.write(
      "src/service.ts",
      "const queues = []; export default defineServiceOptions({ queues });",
    );
    assert.throws(() => analyzeService(f.unit), /queues is read by zaytra codegen/);
    f.write("src/service.ts", "export default defineServiceOptions({ ...base });");
    assert.throws(() => analyzeService(f.unit), /Spread/);
  } finally {
    f.close();
  }
});
test("refuses an admin schema without resolvers", () => {
  const f = fixture();
  try {
    f.write("src/api/graphql-admin/schema/example.graphql", "type Query { ok: Boolean }");
    assert.throws(() => generateService(f.unit, f.project), /has a schema but no resolvers/);
  } finally {
    f.close();
  }
});
test("class roots expose declared fields from local and external SDL only", () => {
  const f = fixture();
  try {
    f.write("external.gql", "extend type Query { available: Boolean! }");
    f.write(
      "src/service.ts",
      'export default { graphql: { admin: { externalSdl: ["../external.gql"] } } };',
    );
    f.write("src/api/graphql-admin/schema/query.graphql", "type Query { exampleStatus: String! }");
    f.write(
      "src/api/graphql-admin/resolvers/QueryResolver.ts",
      'export class QueryResolver { exampleStatus() { return "ok"; } available() { return true; } helper() {} }',
    );
    generateService(f.unit, f.project);
    const definition = readFileSync(join(f.unit.path, "src/generated/definition.ts"), "utf8");
    assert.match(definition, /ApolloQuery\(component\d+, "available", "exampleStatus"\)/);
    assert.doesNotMatch(definition, /helper/);
    f.write("src/api/graphql-admin/schema/commands.graphql", "type Mutation { save: Boolean }");
    assert.throws(() => generateService(f.unit, f.project), /MutationResolver/);
    f.write("src/api/graphql-admin/resolvers.ts", "export default {};");
    assert.throws(() => generateService(f.unit, f.project), /either a resolver map or class roots/);
  } finally {
    f.close();
  }
});

test("SC-pj8q: freshness covers additions, deletions, external SDL, corruption and missing outputs", () => {
  const f = fixture();
  try {
    f.write("schema.graphql", "scalar Test");
    f.write(
      "src/service.ts",
      'export default {graphql:{admin:{externalSdl:["../schema.graphql"]}}};',
    );
    const initial = generateService(f.unit, f.project)!;
    const directory = declarationDirectory(f.unit, f.project);
    validateGeneratedService(f.unit, f.project);
    f.write("src/new.ts", "export const added = true;");
    assert.throws(
      () => readGeneratedServiceDeclaration(directory, initial.hash, join(f.unit.path, "src")),
      /stale.*npx zaytra build/,
    );
    const rebuilt = generateService(f.unit, f.project)!;
    assert.deepEqual(
      readGeneratedServiceDeclaration(directory, rebuilt.hash, join(f.unit.path, "src")),
      rebuilt.declaration,
    );
    rmSync(join(f.unit.path, "src/new.ts"));
    assert.throws(() => validateGeneratedService(f.unit, f.project), /stale/);
    generateService(f.unit, f.project);
    f.write("schema.graphql", "scalar Changed");
    assert.throws(() => validateGeneratedService(f.unit, f.project), /stale/);
    const current = generateService(f.unit, f.project)!;
    writeFileSync(join(directory, "declaration.json"), "{}");
    assert.throws(() => readGeneratedServiceDeclaration(directory, current.hash), /stale/);
    generateService(f.unit, f.project);
    rmSync(join(directory, "declaration.json"));
    assert.throws(() => validateGeneratedService(f.unit, f.project), /missing/);
  } finally {
    f.close();
  }
});
test("generated entry bundles independently of service initialization and keeps workflow imports lazy", async () => {
  const f = fixture();
  try {
    f.write(
      "src/service.ts",
      'throw new Error("do not execute during declaration load"); export default {};',
    );
    f.write(
      "src/workflows/W.ts",
      'import {Workflow} from "@zaytra/service-runtime"; throw new Error("worker only"); export class W { @Workflow("work") async run() {} }',
    );
    generateService(f.unit, f.project);
    const output = await build({
      entryPoints: [generatedEntry(f.unit)],
      bundle: true,
      write: false,
      platform: "node",
      format: "esm",
      packages: "external",
      splitting: true,
      outdir: join(f.unit.path, "dist"),
      external: ["../service.js", "../workflows/W.js"],
    });
    const runtime = output.outputFiles.find((file) => file.path.endsWith("runtime.js"))!.text;
    assert.doesNotMatch(runtime, /worker only|do not execute/);
    assert.match(runtime, /readGeneratedServiceDeclaration/);
    assert.ok(existsSync(join(f.unit.path, "src/generated/service.ts")));
  } finally {
    f.close();
  }
});
test(
  "generated #service facade type-checks against the real framework and rejects unknown members",
  { skip: !existsSync(join(repository, "packages/service-framework/dist/index.d.ts")) },
  async () => {
    const ts = (await import("typescript")).default;
    const localRoot = join(repository, ".tmp");
    mkdirSync(localRoot, { recursive: true });
    const root = mkdtempSync(join(localRoot, "typed-service-"));
    const unit: ProjectUnit = {
      kind: "service",
      name: "typed",
      path: join(root, "services/typed"),
    };
    const project: Project = {
      root,
      framework: true,
      buildDir: join(root, ".zaytra/build"),
      platformManifest: "",
      projectManifest: "",
    };
    const write = (file: string, contents: string) => {
      const target = join(unit.path, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, contents);
    };
    try {
      write(
        "src/service.ts",
        `import {defineServiceOptions, service} from "@zaytra/service-framework";
export default defineServiceOptions({database:false, services:{counter:service({create:()=>({count:1})})}, context:{graphql:()=>({locale:"en"})}});`,
      );
      write(
        "src/repositories/CounterRepository.ts",
        `import {ServiceRepository} from "#service"; export class CounterRepository extends ServiceRepository { count():number { return this.services.counter.count; } }`,
      );
      write(
        "src/use-cases/Read.ts",
        `import {UseCase} from "#service"; export class Read extends UseCase<void,number> { async execute():Promise<number> {
// @ts-expect-error unknown service is rejected
this.services.missing;
// @ts-expect-error unknown repository is rejected
this.repos.missing;
const locale:string|undefined = this.ctx.locale;
return this.repos.counter.count() + this.services.counter.count + (locale ? 1:0);
} }`,
      );
      generateService(unit, project);
      const sources = [
        "src/generated/definition.ts",
        "src/generated/service.ts",
        "src/use-cases/Read.ts",
      ].map((file) => join(unit.path, file));
      const program = ts.createProgram(sources, {
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        experimentalDecorators: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        esModuleInterop: true,
      });
      const errors = ts.getPreEmitDiagnostics(program);
      assert.equal(
        errors.length,
        0,
        ts.formatDiagnosticsWithColorAndContext(errors, {
          getCurrentDirectory: () => root,
          getCanonicalFileName: (f) => f,
          getNewLine: () => "\n",
        }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
test("build prepares generated services and copies declaration and external SDL assets", async () => {
  const { buildProjectUnit } = await import("../scripts/build-services.js");
  const f = fixture();
  try {
    f.write("external.graphql", "scalar Extra");
    // No subgraph directory: exercise external asset copying without starting a GraphQL server.
    f.write(
      "src/service.ts",
      'export default {graphql:{admin:{externalSdl:["../external.graphql"]}}};',
    );
    const result = await buildProjectUnit(
      f.unit,
      { quiet: true, detectCircularImports: false },
      { ...f.project, root: repository },
    );
    assert.equal(result.success, true, result.error);
    const artifact = join(f.unit.path, "dist");
    assert.ok(existsSync(join(artifact, "runtime.js")));
    assert.doesNotMatch(
      readFileSync(join(artifact, "runtime.js"), "utf8"),
      /defineService|externalSdl/,
    );
    assert.equal(
      readFileSync(join(artifact, "schema/__external__/0-external.graphql"), "utf8"),
      "scalar Extra",
    );
    const analysis = analyzeService(f.unit);
    assert.deepEqual(
      readGeneratedServiceDeclaration(artifact, analysis.hash),
      analysis.declaration,
    );
    f.write("src/service.ts", 'export default {roles:["worker"]};');
    assert.throws(
      () => readGeneratedServiceDeclaration(artifact, analysis.hash, join(f.unit.path, "src")),
      /stale/,
    );
  } finally {
    f.close();
  }
});
test("codegen includes external SDL and uses the generated context", async () => {
  const { codegenConfig, generateServiceGraphql } = await import("../scripts/codegen.js");
  const f = fixture();
  try {
    f.write("external.graphql", "scalar External");
    f.write(
      "src/service.ts",
      'export default {graphql:{admin:{externalSdl:["../external.graphql"]}}};',
    );
    f.write("src/api/graphql-admin/schema/query.graphql", "type Query { external: External }");
    f.write("src/api/graphql-admin/resolvers.ts", "export default {};");
    generateService(f.unit, f.project);
    await generateServiceGraphql(f.unit, { ...f.project, root: repository });
    const generated = readFileSync(
      join(f.unit.path, "src/api/graphql-admin/generated/types.ts"),
      "utf8",
    );
    assert.match(generated, /from ['"]#service['"]/);
    assert.match(generated, /External/);
    const config = codegenConfig(f.unit);
    assert.ok((config.schema as string[]).includes(join(f.unit.path, "external.graphql")));
    const types = config.generates[
      join(f.unit.path, "src/api/graphql-admin/generated/types.ts")
    ] as { config: { contextType: string } };
    assert.equal(types.config.contextType, "../../../generated/service.js#ServiceContext");
  } finally {
    f.close();
  }
});
test("SC-pj8u: codegen, export and runtime include external SDL exactly once", async () => {
  const { buildSubgraphSchema } = await import("@apollo/subgraph");
  const { loadSubgraphFiles, loadSubgraphTypeDefs } =
    await import("@zaytra/graphql-admin-foundation");
  const { discoverSubgraphs } = await import("../scripts/schema.js");
  const { codegenConfig } = await import("../scripts/codegen.js");
  const { copyUnitAssets } = await import("../scripts/build-services.js");
  const f = fixture();
  try {
    const project = { ...f.project, packageDir: f.unit.path };
    f.write(
      "dist/graphql/foundation.graphql",
      "type PageInfo @shareable { hasNextPage: Boolean! }",
    );
    f.write("external.graphql", "scalar External");
    f.write("external.gql", "extend type Query { shortExtension: External }");
    f.write(
      "src/service.ts",
      `export default { graphql: { admin: { externalSdl: [
        "../external.graphql",
        "../external.graphql",
        "../external.gql",
        "../dist/graphql/foundation.graphql",
        "api/graphql-admin/schema/query.graphql"
      ] } } };`,
    );
    f.write("src/api/graphql-admin/schema/query.graphql", "type Query { external: External }");
    const [source] = discoverSubgraphs(project);
    assert.ok(source);
    const files = await source.schemaFiles();
    const dependencies = [
      join(f.unit.path, "dist/graphql/foundation.graphql"),
      join(f.unit.path, "external.graphql"),
      join(f.unit.path, "external.gql"),
    ];
    const local = join(f.unit.path, "src/api/graphql-admin/schema");
    assert.deepEqual(files, [...dependencies, join(local, "query.graphql")]);
    assert.deepEqual(codegenConfig(f.unit, project).schema, [
      ...dependencies,
      join(local, "**/*.graphql"),
    ]);
    const assets = join(f.project.buildDir, "assets");
    await copyUnitAssets(f.unit, assets, true, project);
    for (const docs of [loadSubgraphFiles(files), loadSubgraphTypeDefs(join(assets, "schema"))]) {
      const schema = buildSubgraphSchema(docs);
      assert.ok(schema.getType("External"));
      assert.equal(schema.getQueryType()?.getFields().external?.type, schema.getType("External"));
      assert.equal(
        schema.getQueryType()?.getFields().shortExtension?.type,
        schema.getType("External"),
      );
      assert.ok(schema.getType("PageInfo"));
    }
  } finally {
    f.close();
  }
});
test("client builds retain declarations when output and generation directories coincide", async () => {
  const { buildProjectUnit } = await import("../scripts/build-services.js");
  const f = fixture();
  try {
    writeFileSync(
      join(f.project.root, "package.json"),
      JSON.stringify({ private: true, type: "module", dependencies: { zaytra: "0.0.3" } }),
    );
    const client: Project = {
      ...f.project,
      framework: false,
      packageDir: join(repository, "packages/zaytra"),
    };
    const result = await buildProjectUnit(
      f.unit,
      { quiet: true, detectCircularImports: false },
      client,
    );
    assert.equal(result.success, true, result.error);
    validateGeneratedService(f.unit, client);
    assert.ok(existsSync(join(declarationDirectory(f.unit, client), "runtime.js")));
    assert.match(
      readFileSync(join(f.unit.path, "src/generated/service.ts"), "utf8"),
      /zaytra\/service/,
    );
  } finally {
    f.close();
  }
});
test("SC-pj7m: a service under a symbolic link resolves #service as its own source", async (t) => {
  const { buildProjectUnit } = await import("../scripts/build-services.js");
  const f = fixture();
  const link = join(realpathSync(tmpdir()), `zaytra-link-${process.pid}`);
  try {
    writeFileSync(
      join(f.project.root, "package.json"),
      JSON.stringify({ private: true, type: "module", dependencies: { zaytra: "0.0.3" } }),
    );
    f.write(
      "package.json",
      '{"type":"module","imports":{"#service":"./src/generated/service.ts"}}',
    );
    f.write(
      "src/use-cases/Read.ts",
      'import { UseCase } from "#service"; export class Read extends UseCase<void, number> { async execute() { return 1; } }',
    );
    symlinkSync(realpathSync(f.project.root), link, "dir");
    t.after(() => unlinkSync(link));
    const project: Project = {
      ...f.project,
      root: link,
      buildDir: join(link, ".zaytra/build"),
      framework: false,
      packageDir: join(repository, "packages/zaytra"),
    };
    const unit: ProjectUnit = { ...f.unit, path: join(link, "services/example") };
    const result = await buildProjectUnit(
      unit,
      { quiet: true, detectCircularImports: false },
      project,
    );
    assert.equal(result.success, true, result.error);
    validateGeneratedService(unit, project);
    const artifacts = declarationDirectory(unit, project);
    for (const file of readdirSync(artifacts).filter((name) => name.endsWith(".js"))) {
      assert.doesNotMatch(readFileSync(join(artifacts, file), "utf8"), /["']#service["']/);
    }
  } finally {
    f.close();
  }
});

test("SC-wc81: the build rejects an explicit partition with the workflow file and enqueue hint", () => {
  const f = fixture();
  try {
    f.write(
      "src/workflows/delete.ts",
      `import { Workflow } from "zaytra/runtime";
      export class DeleteWorkflow {
        @Workflow("remove", { queue: "aggregate_mutations", partition: "project" }) async run() {}
      }`,
    );
    assert.throws(
      () => generateProjectServices(f.project),
      /delete.ts:.*example.remove.*partition.*aggregate_mutations.*enqueueOptions.queuePartitionKey/,
    );
  } finally {
    f.close();
  }
});

test("SC-wc81: generation enforces discriminator and scope requirements at the decorator", () => {
  const f = fixture();
  try {
    for (const [options, message] of [
      [
        { queue: "aggregate_mutations", partitionDiscriminatorPath: "id" },
        /partition discriminator is unsupported by queue aggregate_mutations/,
      ],
      [{ queue: "background_operations" }, /requires a partition scope/],
      [
        { queue: "background_operations", partition: "project", partitionDiscriminatorPath: " " },
        /empty partition discriminator path/,
      ],
    ] as const) {
      f.write(
        "src/workflows/export.ts",
        `import { Workflow } from "zaytra/runtime";
        export class ExportWorkflow {
          @Workflow("export", ${JSON.stringify(options)}) async run() {}
        }`,
      );
      assert.throws(
        () => analyzeService(f.unit),
        (error: Error) => {
          assert.match(error.message, /export.ts:3:\d+: example.export/);
          assert.match(error.message, message);
          return true;
        },
      );
    }
  } finally {
    f.close();
  }
});

test("SC-wc82: the platform manifest and project source identify both owners of a workflow class", async () => {
  const f = fixture();
  try {
    const platform = await createPlatformManifest(
      [
        {
          unit: { name: "iam", kind: "service", path: join(repository, "services/iam") },
          entry: join(f.project.root, "iam.js"),
          assets: join(f.project.root, "iam"),
        },
      ],
      f.project.root,
      join(f.project.root, "graphql"),
    );
    const project = {
      ...f.project,
      framework: false,
      platformManifest: join(f.project.root, "platform.json"),
    };
    writeFileSync(project.platformManifest, JSON.stringify(platform));
    const workflow = (name: string) => `import { Workflow } from "zaytra/runtime";
      export class ${name} { @Workflow("remove") async run() {} }`;
    f.write("src/workflows/delete.ts", workflow("ProjectDeleteWorkflow"));
    assert.throws(
      () => generateProjectServices(project),
      /example.remove.*services\/example\/src\/workflows\/delete.ts.*ProjectDeleteWorkflow.*platform service iam/,
    );
    f.write("src/workflows/delete.ts", workflow("ExampleDeleteWorkflow"));
    generateProjectServices(project);
    f.write("../second/src/workflows/delete.ts", workflow("ExampleDeleteWorkflow"));
    assert.throws(
      () => generateProjectServices(project, ["second"]),
      /second.remove.*ExampleDeleteWorkflow.*example.remove/,
    );
  } finally {
    f.close();
  }
});

test("SC-wc82: dev checks handwritten and installed owners before replacing the manifest", async () => {
  const f = fixture();
  try {
    const project = {
      ...f.project,
      framework: false,
      platformManifest: join(f.project.root, "platform.json"),
      projectManifest: join(f.project.buildDir, "project.json"),
    };
    writeFileSync(
      project.platformManifest,
      JSON.stringify({
        services: { iam: { workflowClasses: ["ProjectDeleteWorkflow"] } },
        apps: {},
      }),
    );
    f.write(
      "../orders/src/runtime.ts",
      'export { runtimeDeclaration } from "./runtime-declaration.js";',
    );
    f.write("../orders/package.json", '{"type":"module"}');
    const changeOrderClass = (name: string) =>
      f.write(
        "../orders/src/runtime-declaration.ts",
        `export const runtimeDeclaration = {
        service: "orders", workflows: [{ name: "orders.remove", className: "${name}" }]
      };`,
      );
    changeOrderClass("OrderDeleteWorkflow");
    for (const service of ["example", "orders"]) {
      f.write(`../../.zaytra/build/services/${service}/runtime.js`, "export {};");
    }
    const changeClass = (name: string) =>
      f.write(
        "src/workflows/remove.ts",
        `import { Workflow } from "zaytra/runtime";
      export class ${name} { @Workflow("remove") async run() {} }`,
      );
    changeClass("ExampleDeleteWorkflow");
    const previous = readFileSync(await writeUnitsManifest(project), "utf8");
    changeClass("OrderDeleteWorkflow");
    await assert.rejects(
      writeUnitsManifest(project),
      /orders.remove.*orders\/src\/runtime-declaration.ts.*OrderDeleteWorkflow.*example.remove.*example\/src\/workflows\/remove.ts/,
    );
    changeClass("ProjectDeleteWorkflow");
    await assert.rejects(
      writeUnitsManifest(project),
      /example.remove.*ProjectDeleteWorkflow.*platform service iam/,
    );
    assert.equal(readFileSync(project.projectManifest, "utf8"), previous);
    changeClass("OrderDeleteWorkflow");
    changeOrderClass("RenamedWorkflow");
    await writeUnitsManifest(project);
    const { services } = JSON.parse(readFileSync(project.projectManifest, "utf8"));
    assert.deepEqual(services.orders.workflowClasses, ["RenamedWorkflow"]);
    assert.deepEqual(services.example.workflowClasses, ["OrderDeleteWorkflow"]);
  } finally {
    f.close();
  }
});
