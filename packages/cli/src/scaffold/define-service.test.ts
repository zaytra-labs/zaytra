import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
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
  "scaffolded defineService compiles and builds against the public zaytra package",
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
      scaffoldService(root, "billing", { services: new Set(), apps: new Set() });
      const project: Project = {
        root,
        framework: false,
        packageDir,
        buildDir: join(root, ".zaytra/build"),
        platformManifest: join(packageDir, "dist/platform.json"),
        projectManifest: join(root, ".zaytra/build/project.json"),
      };
      const units = discoverProjectUnits(project);
      assert.equal(units.length, 1);
      const unit = units[0]!;
      assert.equal(unit.name, "billing");
      const result = await buildProjectUnit(
        unit,
        { quiet: true, detectCircularImports: false },
        project,
      );
      assert.equal(result.success, true, result.error);
      validateGeneratedService(unit, project);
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
      const assets = join(project.buildDir, "services/billing");
      const manifest = await createProjectManifest(
        [{ unit, assets, entry: join(assets, "runtime.js") }],
        project.buildDir,
      );
      assert.equal(manifest.services.billing?.entry, "services/billing/runtime.js");
      assert.equal(manifest.services.billing?.migrations?.schema, "billing");
      assert.ok(manifest.services.billing?.subgraph);
      const generated = readFileSync(join(unit.path, "src/generated/service.ts"), "utf8");
      assert.match(generated, /zaytra\/service/);
      // Every base class, workflows included, reads the service configuration.
      assert.match(generated, /class ServiceWorkflow<[^{]+\{ protected get config\(\): Config/);
      assert.doesNotMatch(readFileSync(join(assets, "runtime.js"), "utf8"), /@zaytra\//);
      assert.deepEqual(generateService(unit, project)?.declaration, {
        service: "billing",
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
