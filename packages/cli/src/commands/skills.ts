import chalk from "chalk";
import { join } from "node:path";
import { getProject, installedPackageManifest } from "../project.js";
import { PACKAGE_SKILLS_DIR, syncSkills } from "../skills/distribution.js";

/** Prints the delivered files that were not written because the project has its own file there. */
export function reportSkillConflicts(conflicts: readonly string[]): void {
  if (conflicts.length === 0) {
    return;
  }
  console.warn(
    chalk.yellow(
      `⚠️  These files of the project were kept, and the delivered versions were not written:\n` +
        conflicts.map((path) => `   ${path}`).join("\n") +
        "\n   Rename or remove them to get the skills of the installed zaytra.\n",
    ),
  );
}

/**
 * `zaytra skills sync`: writes the agent skills of the installed `zaytra` into
 * `.claude/skills/zaytra-*` of the project. In the framework monorepo the skills are the source in
 * `packages/zaytra/skills/` and are never activated, so there is nothing to sync.
 */
export async function skillsSyncCommand(): Promise<void> {
  const project = getProject();
  if (!project.packageDir) {
    console.log(
      chalk.gray(
        "\nThe framework monorepo is the source of the agent skills; there is nothing to sync.\n",
      ),
    );
    return;
  }
  try {
    const result = syncSkills(project.root, join(project.packageDir, PACKAGE_SKILLS_DIR));
    const version = installedPackageManifest(project)?.version ?? "installed";
    console.log(chalk.green(`\n✅ Agent skills synced with zaytra ${version}`));
    console.log(
      chalk.gray(
        `   Written: ${result.written.length}, removed: ${result.removed.length}, unchanged: ${result.unchanged}\n`,
      ),
    );
    reportSkillConflicts(result.conflicts);
  } catch (error) {
    console.error(chalk.red(`\n❌ ${(error as Error).message}\n`));
    process.exitCode = 1;
  }
}
