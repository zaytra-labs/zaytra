import chalk from "chalk";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { getProject, installedPackageManifest, type Project } from "../project.js";
import {
  composeSpec,
  loadCanonicalSpecs,
  validateSpecs,
  type SpecsSummary,
} from "../specs/canonical.js";
import {
  checkSpecChanges,
  describeChanges,
  suggestedTrailers,
  type CheckChangesOptions,
} from "../specs/changes.js";
import { PACKAGE_SPECS_DIR, assertManagedSpecs, syncSpecs } from "../specs/distribution.js";
import { recordResults } from "../specs/statuses.js";

interface SpecsComposeOptions {
  output?: string;
}

/** `dist/specs/` of the installed `zaytra`; undefined in the framework monorepo. */
export function packageSpecsDir(project: Project): string | undefined {
  return project.packageDir ? join(project.packageDir, PACKAGE_SPECS_DIR) : undefined;
}

/**
 * Validates the specs of a project. In a customer project the managed files and `specs/system/` are
 * compared with the installed `zaytra`; in the monorepo they are the source.
 */
export function validateProjectSpecs(
  project: Project = getProject(),
  structureOnly = false,
): SpecsSummary {
  const source = packageSpecsDir(project);
  return validateSpecs(project.root, {
    framework: project.framework,
    structureOnly: structureOnly || process.env.CI === "true",
    ...(source
      ? {
          checkManaged: () =>
            assertManagedSpecs(
              project.root,
              source,
              installedPackageManifest(project)?.version ?? "installed",
            ),
        }
      : {}),
  });
}

function report(error: unknown): void {
  console.error(chalk.red(`\n❌ ${(error as Error).message}\n`));
  process.exitCode = 1;
}

export async function specsComposeCommand(
  requested: string,
  options: SpecsComposeOptions,
): Promise<void> {
  const project = getProject();
  const rootDir = project.root;
  try {
    validateProjectSpecs(project);
    const output = composeSpec(rootDir, requested, loadCanonicalSpecs(rootDir));
    if (!options.output) {
      process.stdout.write(output);
      return;
    }
    const outputPath = resolve(rootDir, options.output);
    if (existsSync(outputPath)) {
      throw new Error(`output already exists: ${outputPath}`);
    }
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, output, "utf8");
    console.log(chalk.green(`\n✅ Composed: ${requested}`));
    console.log(chalk.gray(`   Written to ${relative(rootDir, outputPath)}\n`));
  } catch (error) {
    report(error);
  }
}

export async function specsValidateCommand(
  options: { structureOnly?: boolean } = {},
): Promise<void> {
  try {
    const summary = validateProjectSpecs(getProject(), options.structureOnly);
    console.log(chalk.green("\n✅ Specifications are valid"));
    console.log(
      chalk.gray(
        `   Canonical: ${summary.specs}, requirements: ${summary.requirements}, scenarios: ${summary.scenarios}` +
          (summary.systemSpecs ? `, platform specs: ${summary.systemSpecs}` : "") +
          "\n",
      ),
    );
  } catch (error) {
    report(error);
  }
}

export async function specsSyncCommand(options: { systemOnly?: boolean } = {}): Promise<void> {
  const project = getProject();
  const source = packageSpecsDir(project);
  if (!source) {
    console.log(
      chalk.gray(
        "\nThe framework monorepo is the source of the platform specs; there is nothing to sync.\n",
      ),
    );
    return;
  }
  try {
    const result = syncSpecs(project.root, source, options);
    const version = installedPackageManifest(project)?.version ?? "installed";
    console.log(chalk.green(`\n✅ Specs synced with zaytra ${version}`));
    console.log(
      chalk.gray(
        `   Written: ${result.written.length}, removed: ${result.removed.length}, unchanged: ${result.unchanged}\n`,
      ),
    );
  } catch (error) {
    report(error);
  }
}

export async function specsCheckChangesCommand(options: CheckChangesOptions): Promise<void> {
  const project = getProject();
  try {
    const result = checkSpecChanges(project.root, {
      ...options,
      structureOnly: options.structureOnly || process.env.CI === "true",
      ...(options.message ? { message: resolve(options.message) } : {}),
      ...(options.results ? { results: resolve(options.results) } : {}),
    });
    for (const { spec, reason } of result.recordedSpecs) {
      console.log(chalk.gray(`   ${spec} is recorded as unchanged: ${reason}`));
    }
    if (result.passed) {
      console.log(
        chalk.green(
          `\n✅ Spec changes are consistent (${result.changed.length} changed file(s))\n`,
        ),
      );
      return;
    }
    console.error(chalk.red("\n❌ Spec changes are incomplete:"));
    for (const line of describeChanges(result)) {
      console.error(chalk.red(`   - ${line}`));
    }
    const trailers = suggestedTrailers(result);
    console.error(
      chalk.gray(
        "\n   Update the specs together with the behaviour (specs/AGENTS.md)." +
          (trailers.length > 0
            ? " If the behaviour is the same,\n   record it in the last paragraph of the commit message:\n\n" +
              trailers.map((trailer) => `   ${trailer}\n`).join("")
            : "\n"),
      ),
    );
    process.exitCode = 1;
  } catch (error) {
    report(error);
  }
}

export async function specsRecordResultsCommand(directory: string): Promise<void> {
  const project = getProject();
  try {
    const recorded = recordResults(project.root, resolve(directory));
    for (const { spec, from, to } of recorded) {
      console.log(`${spec}: ${from ?? "no status"} -> ${to}`);
    }
    validateProjectSpecs(project);
    console.log(chalk.green(`\n✅ Statuses changed: ${recorded.length}\n`));
  } catch (error) {
    report(error);
  }
}
