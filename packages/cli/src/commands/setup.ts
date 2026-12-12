import chalk from "chalk";
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { PACKAGE_SKILLS_DIR, syncSkills } from "../skills/distribution.js";
import { reportSkillConflicts } from "./skills.js";
import { PACKAGE_SPECS_DIR, syncSpecs } from "../specs/distribution.js";

/**
 * True when `root` is the top level of its own git work tree. A project inside another repository
 * must not change that repository's configuration.
 */
export function isGitRoot(root: string): boolean {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return realpathSync(top) === realpathSync(root);
  } catch {
    return false;
  }
}

/** Points `core.hooksPath` of the project's own repository to `.githooks`. */
export function activateGitHooks(root: string): boolean {
  if (!existsSync(join(root, ".githooks")) || !isGitRoot(root)) {
    return false;
  }
  try {
    execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * `zaytra setup`, the `postinstall` script of a customer project: activates the spec hook in the
 * project's own git repository and writes `specs/system/` and the agent skills in
 * `.claude/skills/zaytra-*` from the installed `zaytra`, so a fresh clone passes
 * `zaytra specs validate` after installing and an upgrade brings the skills of the new version. The committed rules and schema are not
 * touched: an edit to them, or a `zaytra` upgrade without `zaytra specs sync`, still fails validation. It never fails the installation: an image build
 * has neither git nor `specs/`, and a problem is reported as a warning.
 */
export async function setupCommand(): Promise<void> {
  const root = process.cwd();
  if (activateGitHooks(root)) {
    console.log(chalk.gray("zaytra setup: git hooks from .githooks are active"));
  }
  if (
    !existsSync(join(root, "specs")) ||
    existsSync(join(root, "packages", "zaytra", "package.json"))
  ) {
    return;
  }
  let packageDir: string;
  try {
    packageDir = dirname(createRequire(join(root, "package.json")).resolve("zaytra/package.json"));
  } catch (error) {
    console.warn(
      chalk.yellow(
        `⚠️  zaytra setup: the zaytra package was not found: ${(error as Error).message}`,
      ),
    );
    return;
  }
  try {
    const result = syncSpecs(root, join(packageDir, PACKAGE_SPECS_DIR), { systemOnly: true });
    console.log(
      chalk.gray(
        `zaytra setup: specs/system synced (written ${result.written.length}, removed ${result.removed.length})`,
      ),
    );
  } catch (error) {
    console.warn(
      chalk.yellow(`⚠️  zaytra setup: specs were not synced: ${(error as Error).message}`),
    );
  }
  try {
    const result = syncSkills(root, join(packageDir, PACKAGE_SKILLS_DIR));
    console.log(
      chalk.gray(
        `zaytra setup: agent skills synced (written ${result.written.length}, removed ${result.removed.length})`,
      ),
    );
    reportSkillConflicts(result.conflicts);
  } catch (error) {
    console.warn(
      chalk.yellow(`⚠️  zaytra setup: agent skills were not synced: ${(error as Error).message}`),
    );
  }
}
