import chalk from "chalk";
import { execa } from "execa";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { withUnitResults } from "../testing/unit-results.js";
import { getProject } from "../project.js";
import { discoverProjectUnits } from "../project-units.js";
import { generateService } from "../service-generation/generate.js";
import {
  analyzeCoverage,
  reportPathFor,
  runtimeIdentity,
  sameInputs,
  discoverSurfaceManifest,
  evaluateCoverageCheck,
  formatCoverageMarkdown,
  formatUiCoverage,
  formatCoverageTable,
  formatInventoryTable,
  loadRuntimeCoverageReport,
  loadTestingConfig,
  scaffoldSurfaceTest,
  scanProjectTests,
  SURFACE_KINDS,
  type SurfaceKind,
} from "../testing/index.js";

/** Unit tests only. E2E remains a separate explicit command. */
export async function testCommand(options: { service?: string[] }): Promise<void> {
  const project = getProject();
  const units = discoverProjectUnits(project).filter((unit) => unit.kind === "service");
  for (const name of options.service ?? []) {
    if (!units.some((unit) => unit.name === name)) {
      throw new Error(`Unknown service: ${name}`);
    }
  }
  for (const unit of units.filter(
    (unit) => !options.service || options.service.includes(unit.name),
  )) {
    generateService(unit, project);
    const { generateServiceGraphql } = await import("../scripts/codegen.js");
    await generateServiceGraphql(unit, project);
    const file = join(unit.path, "package.json");
    const manifest = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    if (!manifest.scripts?.test) {
      console.log(`${unit.name}: no test script`);
      continue;
    }
    await execa("yarn", ["test"], { cwd: unit.path, stdio: "inherit" });
  }
}

export interface TestInventoryCommandOptions {
  readonly service?: string;
  readonly kind?: string;
  readonly includeInternal?: boolean;
  readonly json?: boolean;
  readonly output?: string;
}

export async function testInventoryCommand(
  options: TestInventoryCommandOptions = {},
): Promise<void> {
  const project = getProject();
  const manifest = await discoverSurfaceManifest(project.root, { service: options.service });

  if (options.kind && !SURFACE_KINDS.includes(options.kind as SurfaceKind)) {
    throw new Error(`Unknown surface kind '${options.kind}'. Allowed: ${SURFACE_KINDS.join(", ")}`);
  }

  const filteredOperations = manifest.operations.filter((op) => {
    if (!options.includeInternal && op.internal) {
      return false;
    }
    if (options.kind && op.kind !== options.kind) {
      return false;
    }
    return true;
  });

  const filteredManifest = {
    ...manifest,
    operations: filteredOperations,
  };

  const rendered = options.json
    ? `${JSON.stringify(filteredManifest, null, 2)}\n`
    : `${formatInventoryTable(filteredManifest)}\n`;

  if (options.output) {
    const outPath = resolve(project.root, options.output);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, rendered, "utf8");
    console.log(chalk.green(`✅ Surface inventory written to ${relative(project.root, outPath)}`));
    return;
  }

  process.stdout.write(rendered);
}

export interface TestCoverageCommandOptions {
  readonly ui?: boolean;
  readonly service?: string;
  readonly report?: string;
  readonly results?: string;
  readonly topology?: string;
  readonly uncovered?: boolean;
  readonly includeInternal?: boolean;
  readonly json?: boolean;
  readonly markdown?: boolean;
  readonly output?: string;
}

async function computeProjectCoverage(options: {
  readonly static?: boolean;
  readonly ui?: boolean;
  readonly minUi?: number;
  service?: string;
  report?: string;
  results?: string;
  topology?: string;
  includeInternal?: boolean;
}) {
  const project = getProject();
  if ((options.ui || options.minUi !== undefined) && options.service) {
    throw new Error("UI coverage is project-wide. Remove --service.");
  }
  const config = loadTestingConfig(project.root);
  const effectiveConfig =
    options.includeInternal !== undefined
      ? { ...config, includeInternalWorkflows: options.includeInternal }
      : config;
  const manifest = await discoverSurfaceManifest(project.root);
  const knownUnits = {
    services: new Set(manifest.units.filter((u) => u.kind === "service").map((u) => u.name)),
    apps: new Set(manifest.units.filter((u) => u.kind === "app").map((u) => u.name)),
  };
  const testFiles = scanProjectTests(project.root, knownUnits);

  if (options.static && (options.report || options.topology || options.results)) {
    throw new Error("--static cannot be combined with --report, --topology or --results");
  }
  const defaultPath = reportPathFor(options.topology);
  const reportPath = options.report
    ? resolve(project.root, options.report)
    : resolve(project.root, defaultPath);
  if ((options.report || options.topology || options.results) && !existsSync(reportPath)) {
    throw new Error(`Runtime coverage report not found: ${reportPath}`);
  }
  const runtimeReport = options.static ? undefined : loadRuntimeCoverageReport(reportPath);

  if (runtimeReport) {
    if (options.topology && runtimeReport.topology !== options.topology) {
      throw new Error("Report topology does not match --topology");
    }
    if (!sameInputs(runtimeReport, runtimeIdentity(project.root))) {
      throw new Error("Stale coverage report. Re-run Playwright for the current sources.");
    }
  }
  const report = analyzeCoverage({
    service: options.service,
    rootDir: project.root,
    manifest,
    testFiles,
    config: effectiveConfig,
    skipStatusInsights: process.env.CI === "true",
    runtimeReport:
      runtimeReport && options.results
        ? withUnitResults(
            project.root,
            resolve(project.root, options.results),
            runtimeReport,
            testFiles,
          )
        : runtimeReport,
  });

  return { project, config: effectiveConfig, report };
}

export async function testCoverageCommand(options: TestCoverageCommandOptions = {}): Promise<void> {
  const { project, report } = await computeProjectCoverage(options);

  let rendered: string;
  if (options.ui) {
    rendered = options.json
      ? JSON.stringify(
          {
            runtime: report.runtime,
            totals: { ui: report.totals.ui, linkedUi: report.totals.linkedUi },
            ...report.ui,
          },
          null,
          2,
        ) + "\n"
      : formatUiCoverage(report, options);
  } else if (options.json) {
    rendered = `${JSON.stringify(report, null, 2)}\n`;
  } else if (options.markdown) {
    rendered = formatCoverageMarkdown(report, { showUncovered: options.uncovered });
  } else {
    rendered = `${formatCoverageTable(report, { showUncovered: options.uncovered })}\n`;
  }

  if (options.output) {
    const outPath = resolve(project.root, options.output);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, rendered, "utf8");
    console.log(chalk.green(`✅ Coverage report written to ${relative(project.root, outPath)}`));
    return;
  }

  process.stdout.write(rendered);
}

export interface TestCheckCommandOptions {
  readonly static?: boolean;
  readonly ui?: boolean;
  readonly service?: string;
  readonly report?: string;
  readonly results?: string;
  readonly topology?: string;
  readonly base?: string;
  readonly strictLayout?: boolean;
  readonly strictMetadata?: boolean;
  readonly requireComplete?: boolean;
  readonly failOnDangling?: boolean;
  readonly includeInternal?: boolean;
  readonly minUi?: number;
  readonly minScenarios?: number;
  readonly minGraphql?: number;
  readonly minWorkflows?: number;
  readonly minSchedules?: number;
  readonly minHttp?: number;
  readonly minSpecsForSurface?: number;
  readonly json?: boolean;
}

export async function testCheckCommand(options: TestCheckCommandOptions = {}): Promise<void> {
  const { project, config, report } = await computeProjectCoverage(options);

  const result = evaluateCoverageCheck(project.root, report, config, {
    ui: options.ui,
    static: options.static,
    strictLayout: options.strictLayout,
    strictMetadata: options.strictMetadata,
    requireComplete: options.requireComplete,
    failOnDangling: options.failOnDangling,
    base: options.base,
    minUi: options.minUi,
    minScenarios: options.minScenarios,
    minGraphql: options.minGraphql,
    minWorkflows: options.minWorkflows,
    minSchedules: options.minSchedules,
    minHttp: options.minHttp,
    minSpecsForSurface: options.minSpecsForSurface,
  });

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          passed: result.passed,
          runtime: report.runtime,
          totals: options.ui
            ? { ui: report.totals.ui, linkedUi: report.totals.linkedUi }
            : result.report.totals,
          violations: result.violations,
          warnings: result.warnings,
        },
        null,
        2,
      )}\n`,
    );
    if (!result.passed) {
      process.exitCode = 1;
    }
    return;
  }

  for (const warning of result.warnings) {
    console.warn(chalk.yellow(`⚠️  ${warning}`));
  }

  if (result.passed && options.ui) {
    const ratio = report.hasRuntimeReport ? report.totals.ui : report.totals.linkedUi;
    console.log(
      "UI E2E check passed: " +
        ratio.covered +
        "/" +
        ratio.total +
        (report.hasRuntimeReport ? " passed" : " linked (no runtime report)"),
    );
    return;
  }
  if (result.passed && options.static) {
    console.log(
      `Static coverage check passed: ${report.totals.linkedScenarios.percentage}% of scenarios and ${report.totals.linkedOperations.percentage}% of operations linked`,
    );
    return;
  }
  if (result.passed) {
    console.log(
      chalk.green(
        `\n✅ Test coverage check passed (runtime: ${report.runtime?.topology ?? "none"}, scenarios: ${result.report.totals.scenarios.percentage}%, operations: ${result.report.totals.operations.percentage}%)\n`,
      ),
    );
    return;
  }

  console.error(
    chalk.red(`\n❌ Test coverage check failed with ${result.violations.length} violation(s):`),
  );
  for (const violation of result.violations) {
    console.error(chalk.red(`   - [${violation.code}] ${violation.message}`));
  }
  console.error("");
  process.exitCode = 1;
}

export interface TestScaffoldCommandOptions {
  readonly force?: boolean;
  readonly dryRun?: boolean;
  readonly withQuery?: boolean;
}

export async function testScaffoldCommand(
  target: string,
  options: TestScaffoldCommandOptions = {},
): Promise<void> {
  const project = getProject();
  const manifest = await discoverSurfaceManifest(project.root);
  const result = scaffoldSurfaceTest(project.root, manifest, target, options);

  if (options.dryRun) {
    for (const file of result.files) {
      console.log(chalk.cyan(`--- ${file.path} ---`));
      process.stdout.write(file.content);
    }
    return;
  }

  console.log(chalk.green(`\n✅ Scaffolded test for ${result.operation.id}`));
  for (const file of result.files) {
    console.log(chalk.gray(`   ${file.path}`));
  }
  if (result.linkedSpecIds.length > 0) {
    console.log(chalk.gray(`   Linked specs: ${result.linkedSpecIds.join(", ")}`));
  }
  console.log("");
}
