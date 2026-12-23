import { validateGeneratedService } from "../service-generation/generate.js";
import { execa, type ExecaError } from "execa";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { getProject, type Project } from "../project.js";
import { assertAppManifestCode, discoverProjectUnits } from "../project-units.js";
import {
  changedFiles,
  checkSpecChanges,
  describeChanges,
  isGitWorkTree,
  type CheckChangesOptions,
} from "../specs/changes.js";
import { validateProjectSpecs } from "./specs.js";

type CheckStatus = "passed" | "failed" | "skipped";

interface ValidationCheck {
  target: string;
  purpose: string;
  command: string;
  status: CheckStatus;
  result: string;
}

interface ValidationReport {
  status: CheckStatus;
  summary: string;
  checks: ValidationCheck[];
}

function changedUnitNames(paths: string[], directory: "services" | "apps"): string[] {
  return [
    ...new Set(
      paths.flatMap((path) => {
        const [root, unit] = path.split("/");
        return root === directory && unit ? [unit] : [];
      }),
    ),
  ].sort();
}

function findPackageRoot(rootDir: string, path: string): string | undefined {
  let current = join(rootDir, dirname(path));
  const packagesRoot = join(rootDir, "packages");

  while (current.startsWith(`${packagesRoot}/`)) {
    if (existsSync(join(current, "package.json"))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }

  return undefined;
}

function changedPackageRoots(rootDir: string, paths: string[]): string[] {
  return [
    ...new Set(
      paths.flatMap((path) => {
        if (!path.startsWith("packages/")) {
          return [];
        }
        const packageRoot = findPackageRoot(rootDir, path);
        return packageRoot ? [packageRoot] : [];
      }),
    ),
  ].sort();
}

function packageBuildCommand(packageRoot: string): string[] | undefined {
  const packageJson = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as {
    name?: string;
    scripts?: Record<string, string>;
  };
  if (!packageJson.name || !packageJson.scripts?.build) {
    return undefined;
  }
  return ["workspace", packageJson.name, "build"];
}

async function runCheck(
  checks: ValidationCheck[],
  rootDir: string,
  target: string,
  purpose: string,
  command: string[],
): Promise<void> {
  const printableCommand = `yarn ${command.join(" ")}`;

  try {
    await execa("yarn", command, { cwd: rootDir, stdio: "ignore" });
    checks.push({
      target,
      purpose,
      command: printableCommand,
      status: "passed",
      result: "completed",
    });
  } catch (error) {
    const exitCode = (error as ExecaError).exitCode;
    checks.push({
      target,
      purpose,
      command: printableCommand,
      status: "failed",
      result: `failed${typeof exitCode === "number" ? ` with exit code ${exitCode}` : ""}`,
    });
  }
}

function skippedCheck(
  checks: ValidationCheck[],
  target: string,
  purpose: string,
  result: string,
): void {
  checks.push({ target, purpose, command: "", status: "skipped", result });
}

async function runToolCheck(
  checks: ValidationCheck[],
  rootDir: string,
  target: string,
  purpose: string,
  command: string[],
): Promise<void> {
  const printableCommand = command.join(" ");
  try {
    await execa(command[0]!, command.slice(1), {
      cwd: rootDir,
      preferLocal: true,
      stdio: "ignore",
    });
    checks.push({
      target,
      purpose,
      command: printableCommand,
      status: "passed",
      result: "completed",
    });
  } catch (error) {
    const exitCode = (error as ExecaError).exitCode;
    checks.push({
      target,
      purpose,
      command: printableCommand,
      status: "failed",
      result: `failed${typeof exitCode === "number" ? ` with exit code ${exitCode}` : ""}`,
    });
  }
}

/**
 * Spec checks of every project: `zaytra specs validate` and `zaytra specs check-changes` for the
 * selected change (`specs/AGENTS.md`, "Workflow and checks").
 */
function specChecks(project: Project, options: CheckChangesOptions): ValidationCheck[] {
  const checks: ValidationCheck[] = [];
  const structure = {
    target: "specs/",
    purpose: "Validate specifications",
    command: "zaytra specs validate",
  };
  try {
    const summary = validateProjectSpecs(project);
    checks.push({
      ...structure,
      status: "passed",
      result: `${summary.specs} spec(s), ${summary.requirements} requirement(s), ${summary.systemSpecs} platform spec(s)`,
    });
  } catch (error) {
    checks.push({ ...structure, status: "failed", result: (error as Error).message });
  }
  const changes = {
    target: "specs/",
    purpose: "Check that specs change with their implementation",
    command: [
      "zaytra specs check-changes",
      ...(options.base ? [`--base ${options.base}`] : []),
      ...(options.staged ? ["--staged"] : []),
      ...(options.results ? [`--results ${options.results}`] : []),
    ].join(" "),
  };
  if (!isGitWorkTree(project.root)) {
    checks.push({ ...changes, status: "skipped", result: "Not a git work tree" });
    return checks;
  }
  try {
    const result = checkSpecChanges(project.root, {
      ...options,
      structureOnly: process.env.CI === "true",
    });
    const details = [
      ...describeChanges(result),
      ...result.recordedSpecs.map(
        ({ spec, reason }) => `${spec} is recorded as unchanged: ${reason}`,
      ),
    ];
    checks.push({
      ...changes,
      status: result.passed ? "passed" : "failed",
      result:
        details.length === 0 ? `${result.changed.length} changed file(s)` : details.join("; "),
    });
  } catch (error) {
    checks.push({ ...changes, status: "failed", result: (error as Error).message });
  }
  return checks;
}

/**
 * Client project validation: specs, unit structure (names do not clash with the platform, the App code equals
 * its directory), ESLint with `zaytra/eslint` and a single `tsc --noEmit` over the root tsconfig.
 */
async function validateClient(
  project: Project,
  options: CheckChangesOptions,
): Promise<ValidationCheck[]> {
  const checks: ValidationCheck[] = specChecks(project, options);
  const structure = {
    target: "services/, apps/",
    purpose: "Validate project units",
    command: "",
  };
  try {
    const units = discoverProjectUnits(project);
    for (const unit of units.filter((candidate) => candidate.kind === "app")) {
      await assertAppManifestCode(unit);
    }
    checks.push({ ...structure, status: "passed", result: `${units.length} unit(s)` });
  } catch (error) {
    checks.push({ ...structure, status: "failed", result: (error as Error).message });
  }
  await runToolCheck(checks, project.root, "services/, apps/", "Lint project units", [
    "eslint",
    "--no-error-on-unmatched-pattern",
    "services",
    "apps",
  ]);
  await runToolCheck(checks, project.root, "tsconfig.json", "Type-check the project", [
    "tsc",
    "--noEmit",
  ]);
  return checks;
}

function report(checks: ValidationCheck[]): void {
  const failed = checks.some((check) => check.status === "failed");
  const result: ValidationReport = {
    status: failed ? "failed" : "passed",
    summary: failed
      ? "One or more validation checks failed"
      : "All selected validation checks passed",
    checks,
  };
  console.log(JSON.stringify(result, null, 2));
  if (failed) {
    process.exitCode = 1;
  }
}

export async function validateCommand(options: CheckChangesOptions = {}): Promise<void> {
  const project = getProject();
  const generatedChecks: ValidationCheck[] = [];
  for (const unit of discoverProjectUnits(project).filter((unit) => unit.kind === "service")) {
    try {
      validateGeneratedService(unit, project);
    } catch (error) {
      generatedChecks.push({
        target: unit.name,
        purpose: "Validate generated service",
        command: "",
        status: "failed",
        result: (error as Error).message,
      });
    }
  }
  if (generatedChecks.length) {
    report(generatedChecks);
    return;
  }
  if (!project.framework) {
    report(await validateClient(project, options));
    return;
  }
  const rootDir = project.root;
  const checks: ValidationCheck[] = specChecks(project, options);
  const paths = isGitWorkTree(rootDir) ? changedFiles(rootDir, options) : [];
  const packageRoots = changedPackageRoots(rootDir, paths);
  const services = changedUnitNames(paths, "services");
  const apps = changedUnitNames(paths, "apps");

  for (const packageRoot of packageRoots) {
    const command = packageBuildCommand(packageRoot);
    const target = relative(rootDir, packageRoot);
    if (command) {
      await runCheck(checks, rootDir, target, "Build changed package", command);
    } else {
      skippedCheck(checks, target, "Build changed package", "No build script");
    }
  }

  const units = [...new Set([...services, ...apps])].sort();
  if (units.length > 0) {
    await runCheck(
      checks,
      rootDir,
      units.map((unit) => `services/apps/${unit}`).join(", "),
      "Build changed services and apps",
      ["zaytra", "build", "--service", ...units],
    );
  }

  if (paths.some((path) => path.startsWith("admin/"))) {
    await runCheck(checks, rootDir, "admin/", "Build Admin UI", ["--cwd", "admin", "build"]);
  }

  report(checks);
}
