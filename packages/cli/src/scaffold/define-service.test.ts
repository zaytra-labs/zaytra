import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";
import { createProject } from "./create.js";
import { scaffoldService } from "./units.js";
import { discoverProjectUnits } from "../project-units.js";
import { generateService, validateGeneratedService } from "../service-generation/generate.js";
import { buildProjectUnit } from "../scripts/build-services.js";
import { createProjectManifest } from "../platform-manifest.js";
import type { Project } from "../project.js";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const packageDir = join(repository, "packages/zaytra");

// Compilation/packaging only: no bootstrap, database, HTTP listener or E2E runner is started.
test(
  "SC-pj8t: scaffolded defineService compiles and builds against the public zaytra package",
  {
    skip:
      !existsSync(join(packageDir, "dist/service.d.ts")) ||
      !existsSync(join(packageDir, "dist/platform.json")),
  },
  async () => {
    const temporary = mkdtempSync(join(tmpdir(), "zaytra-service-template-"));
    const root = join(temporary, "client");
    try {
      await createProject(root, { template: "minimal", install: false, packageManager: "npm" });
      symlinkSync(join(repository, "node_modules"), join(root, "node_modules"), "dir");
      scaffoldService(root, "reports", { services: new Set(), apps: new Set() });
      const project = clientProject(root);
      const units = discoverProjectUnits(project);
      assert.equal(units.length, 1);
      const unit = units[0]!;
      assert.equal(unit.name, "reports");
      const result = await buildProjectUnit(
        unit,
        { quiet: true, detectCircularImports: false },
        project,
      );
      assert.equal(result.success, true, result.error);
      validateGeneratedService(unit, project);
      checkTypes(root);
      const assets = join(project.buildDir, "services/reports");
      const manifest = await createProjectManifest(
        [{ unit, assets, entry: join(assets, "runtime.js") }],
        project.buildDir,
      );
      assert.equal(manifest.services.reports?.entry, "services/reports/runtime.js");
      assert.equal(manifest.services.reports?.migrations?.schema, "reports");
      assert.ok(manifest.services.reports?.subgraph);
      const generated = readFileSync(join(unit.path, "src/generated/service.ts"), "utf8");
      assert.match(generated, /zaytra\/service/);
      // Every base class, workflows included, reads the service configuration.
      assert.match(generated, /class ServiceWorkflow<[^{]+\{ protected get config\(\): Config/);
      assert.doesNotMatch(readFileSync(join(assets, "runtime.js"), "utf8"), /@zaytra\//);
      const analysis = generateService(unit, project)!;
      // Class root fields are bound from SDL without a handwritten Apollo map.
      assert.equal(existsSync(join(unit.path, "src/api/graphql-admin/resolvers.ts")), false);
      assert.deepEqual(
        analysis.components.resolvers.map((item) => item.name),
        ["QueryResolver"],
      );
      assert.match(
        readFileSync(join(unit.path, "src/generated/definition.ts"), "utf8"),
        /Query: ApolloQuery\(component\d+, "reportsStatus"\)/,
      );
      assert.deepEqual(analysis.declaration, {
        service: "reports",
        roles: ["api", "worker", "scheduler"],
        groups: [],
        queues: [],
        workflows: [],
      });
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  },
);

function checkTypes(root: string) {
  const configFile = ts.readConfigFile(join(root, "tsconfig.json"), ts.sys.readFile);
  assert.equal(configFile.error, undefined);
  const config = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
  const program = ts.createProgram(config.fileNames, config.options);
  const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCurrentDirectory: () => root,
      getCanonicalFileName: (file) => file,
      getNewLine: () => "\n",
    }),
  );
}

function clientProject(root: string): Project {
  return {
    root,
    framework: false,
    packageDir,
    buildDir: join(root, ".zaytra/build"),
    platformManifest: join(packageDir, "dist/platform.json"),
    projectManifest: join(root, ".zaytra/build/project.json"),
  };
}

// Compile the actual Markdown example so documentation cannot drift from the public package.
test(
  "SC-pj9j: the service skill builds with class resolvers and workflow-local scenarios",
  {
    skip:
      !existsSync(join(packageDir, "dist/service.d.ts")) ||
      !existsSync(join(packageDir, "dist/platform.json")),
  },
  async () => {
    const temporary = mkdtempSync(join(tmpdir(), "zaytra-skill-"));
    const root = join(temporary, "client");
    try {
      await createProject(root, { template: "minimal", install: false, packageManager: "npm" });
      symlinkSync(join(repository, "node_modules"), join(root, "node_modules"), "dir");
      scaffoldService(root, "monitors", { services: new Set(), apps: new Set() });
      const manifest = join(root, "package.json");
      const pkg = JSON.parse(readFileSync(manifest, "utf8"));
      pkg.dependencies.dataloader = "^2.2.3";
      writeFileSync(manifest, JSON.stringify(pkg));
      const project = clientProject(root);
      const unit = discoverProjectUnits(project)[0]!;
      for (const file of [
        "SKILL.md",
        "references/graphql-reads.md",
        "references/durable-workflows.md",
      ]) {
        const markdown = readFileSync(join(packageDir, "skills/zaytra-service", file), "utf8");
        const blocks =
          /^```(?:ts|graphql)\n(?:\/\/|#) (src\/[\w/-]+\.(?:ts|graphql))\b[^\n]*\n([\s\S]*?)\n```/gm;
        for (const [, path, code] of markdown.matchAll(blocks)) {
          const target = join(unit.path, path!);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, code!);
        }
      }
      const result = await buildProjectUnit(
        unit,
        { quiet: true, detectCircularImports: false },
        project,
      );
      assert.ok(result.success, result.error);
      checkTypes(root);
      const analysis = generateService(unit, project)!;
      assert.ok(analysis.components.resolvers.some(({ name }) => name === "MonitorResolver"));
      assert.deepEqual(
        analysis.components.loaders.map(({ key }) => key),
        ["monitor"],
      );
      const create = analysis.workflows.find(
        ({ workflow }) => workflow === "monitors.monitorCreate",
      );
      assert.equal(
        create?.file,
        join(unit.path, "src/workflows/monitor-create/MonitorCreateWorkflow.ts"),
      );
      const workflow = readFileSync(create!.file, "utf8");
      assert.doesNotMatch(workflow, /this\.repos\b/);
      assert.match(workflow, /this\.useCase\(InsertMonitor,/);
      assert.match(workflow, /@ChildWorkflowStep\(\)/);
      const command = readFileSync(join(unit.path, "src/use-cases/CreateMonitor.ts"), "utf8");
      assert.match(command, /source: "time-window"/);
      assert.match(command, /requestTimestamp: this.ctx.requestTimestamp/);
      assert.match(command, /windowMs: 5_000/);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  },
);
