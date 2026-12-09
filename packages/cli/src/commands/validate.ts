import { validateGeneratedService } from "../service-generation/generate.js";
import { execa, type ExecaError } from "execa";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { getProject, type Project } from "../project.js";
import { assertAppManifestCode, discoverProjectUnits } from "../project-units.js";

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

function lines(output: string): string[] {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

async function changedPaths(rootDir: string): Promise<string[]> {
  const [unstaged, staged, untracked] = await Promise.all([
    execa("git", ["diff", "--name-only"], { cwd: rootDir }),
    execa("git", ["diff", "--cached", "--name-only"], { cwd: rootDir }),
    execa("git", ["ls-files", "--others", "--exclude-standard"], { cwd: rootDir }),
  ]);

  return [
    ...new Set([...lines(unstaged.stdout), ...lines(staged.stdout), ...lines(untracked.stdout)]),
  ].sort();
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
 * Client project validation: unit structure (names do not clash with the platform, the App code equals
 * its directory), ESLint with `zaytra/eslint` and a single `tsc --noEmit` over the root tsconfig.
 */
async function validateClient(project: Project): Promise<ValidationCheck[]> {
  const checks: ValidationCheck[] = [];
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

export async function validateCommand(): Promise<void> {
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
    report(await validateClient(project));
    return;
  }
  const rootDir = project.root;
  const paths = await changedPaths(rootDir);

  if (paths.length === 0) {
    const report: ValidationReport = {
      status: "skipped",
      summary: "No changed files",
      checks: [],
    };
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const checks: ValidationCheck[] = [];
  const packageRoots = changedPackageRoots(rootDir, paths);
  const services = changedUnitNames(paths, "services");
  const apps = changedUnitNames(paths, "apps");

  if (paths.some((path) => path.startsWith("specs/"))) {
    await runCheck(checks, rootDir, "specs/", "Validate changed specifications", [
      "zaytra",
      "specs",
      "validate",
    ]);
  }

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

  if (checks.length === 0) {
    skippedCheck(
      checks,
      "repository",
      "Validate changed files",
      "No validation rule applies to the changed paths",
    );
  }

  report(checks);
}
