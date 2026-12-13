import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import { globSync } from "glob";
import { parse as parseYaml } from "yaml";

/**
 * Delivery of the agent skills to customer projects (`specs/docs/adrs/framework-distribution.md`,
 * section "Agent skills").
 *
 * The skills are written in `packages/zaytra/skills/<name>/` of the monorepo, outside any `.claude/`
 * folder, so they are never active there. The build copies them to `dist/skills/` of the `zaytra`
 * package after checking them, and `zaytra skills sync` writes them into a customer project as
 * `.claude/skills/<name>/`, where Claude Code and other agents find them.
 */

/** Directory of the delivered skills inside the `zaytra` package. */
export const PACKAGE_SKILLS_DIR = join("dist", "skills");

/** Directory of the skills in a customer project. */
export const PROJECT_SKILLS_DIR = ".claude/skills";

/** Every delivered skill is named `zaytra-<topic>`. */
export const SKILL_PREFIX = "zaytra-";

/** The heading every skill starts its scope check with. */
export const SKILL_SCOPE_HEADING = "## Scope: customer projects only";

/** The sentence every skill description ends with. */
export const SKILL_DESCRIPTION_SCOPE =
  "Only for customer projects, not for the Zaytra framework repository.";

/** Upper bounds of a skill, after the Claude Code skill authoring guidance. */
export const SKILL_DESCRIPTION_MAX_LENGTH = 1024;
export const SKILL_MAX_LINES = 500;

const SKILL_NAME = /^zaytra-[a-z0-9]+(?:-[a-z0-9]+)*$/;

function files(root: string, pattern = "**/*"): string[] {
  return existsSync(root)
    ? globSync(pattern, { cwd: root, nodir: true, dot: false, posix: true }).sort()
    : [];
}

function skillNames(root: string): string[] {
  return existsSync(root)
    ? readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];
}

/**
 * Problems of the skills in `skillsDir`: a folder name that is not `zaytra-<topic>`, a missing
 * `SKILL.md`, frontmatter whose `name` differs from the folder or whose `description` is empty, too
 * long or does not end with the scope sentence, a `SKILL.md` without the scope section or longer
 * than the limit, and a `references/` file or a skill named in backticks that does not exist.
 */
export function skillProblems(skillsDir: string): string[] {
  const problems: string[] = [];
  const names = skillNames(skillsDir);
  for (const name of names) {
    const where = `${name}/SKILL.md`;
    if (!SKILL_NAME.test(name)) {
      problems.push(`${name}: a skill folder must be named ${SKILL_PREFIX}<topic> in kebab-case`);
    }
    const skillFile = join(skillsDir, name, "SKILL.md");
    if (!existsSync(skillFile)) {
      problems.push(`${where} is missing`);
      continue;
    }
    const content = readFileSync(skillFile, "utf8");
    const match = content.match(/^---\n([\s\S]*?)\n---\n/);
    let frontmatter: { name?: unknown; description?: unknown } = {};
    try {
      frontmatter = (match ? parseYaml(match[1]!) : undefined) ?? {};
    } catch (error) {
      problems.push(`${where}: the frontmatter is not valid YAML: ${(error as Error).message}`);
    }
    if (!match) {
      problems.push(`${where} has no frontmatter`);
    }
    if (frontmatter.name !== name) {
      problems.push(`${where}: name must be "${name}"`);
    }
    const description = frontmatter.description;
    if (typeof description !== "string" || description.trim() === "") {
      problems.push(`${where}: description is required`);
    } else {
      if (description.length > SKILL_DESCRIPTION_MAX_LENGTH) {
        problems.push(
          `${where}: description is longer than ${SKILL_DESCRIPTION_MAX_LENGTH} characters`,
        );
      }
      if (!description.endsWith(SKILL_DESCRIPTION_SCOPE)) {
        problems.push(`${where}: description must end with "${SKILL_DESCRIPTION_SCOPE}"`);
      }
    }
    if (!content.split("\n").includes(SKILL_SCOPE_HEADING)) {
      problems.push(`${where} has no "${SKILL_SCOPE_HEADING}" section`);
    }
    const lines = content.split("\n").length;
    if (lines > SKILL_MAX_LINES) {
      problems.push(`${where} has ${lines} lines; the limit is ${SKILL_MAX_LINES}`);
    }
  }
  // Links between skills and to their references are written as code spans.
  for (const name of names) {
    for (const path of files(join(skillsDir, name), "**/*.md")) {
      const content = readFileSync(join(skillsDir, name, path), "utf8");
      for (const [, skill, reference] of content.matchAll(
        /`(?:(zaytra-[a-z0-9-]+)\/)?(references\/[\w.-]+\.md)`/g,
      )) {
        const owner = skill ?? name;
        if (!existsSync(join(skillsDir, owner, reference!))) {
          problems.push(`${name}/${path}: ${owner}/${reference} does not exist`);
        }
      }
    }
  }
  return problems;
}

/**
 * Writes `dist/skills/` of the `zaytra` package from `packages/zaytra/skills/`. Fails on any
 * problem from `skillProblems`. Returns the written files relative to `outDir`.
 */
export function packagePlatformSkills(sourceDir: string, outDir: string): string[] {
  const problems = skillProblems(sourceDir);
  if (problems.length > 0) {
    throw new Error(`The agent skills are not valid:\n  ${problems.join("\n  ")}`);
  }
  rmSync(outDir, { recursive: true, force: true });
  const paths = files(sourceDir);
  for (const path of paths) {
    const target = join(outDir, path);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(sourceDir, path), target);
  }
  return paths;
}

/**
 * The record of what `zaytra skills sync` wrote, inside the project skills folder. Only files listed
 * here are ever replaced or removed; a skill folder of the project with the same prefix is not.
 */
export const SKILLS_MANIFEST_FILE = ".zaytra-skills.json";

interface SkillsManifest {
  /** Files written by the last sync, relative to the project skills folder. */
  readonly files: readonly string[];
}

function readManifest(projectDir: string): Set<string> {
  const path = join(projectDir, SKILLS_MANIFEST_FILE);
  if (!existsSync(path)) {
    return new Set();
  }
  try {
    const manifest = JSON.parse(readFileSync(path, "utf8")) as Partial<SkillsManifest>;
    const listed = Array.isArray(manifest.files) ? manifest.files.map(String) : [];
    // Only paths inside a delivered skill folder; anything else in the record is ignored.
    return new Set(
      listed.filter(
        (path) =>
          path.startsWith(SKILL_PREFIX) && path.includes("/") && !path.split("/").includes(".."),
      ),
    );
  } catch {
    return new Set();
  }
}

export interface SkillsSyncResult {
  readonly written: readonly string[];
  readonly removed: readonly string[];
  readonly unchanged: number;
  /** Files the package delivers that already exist in the project and were not written by sync. */
  readonly conflicts: readonly string[];
}

function removeEmptyDirectories(directory: string, stop: string): void {
  let current = directory;
  while (
    current.startsWith(`${stop}${sep}`) &&
    existsSync(current) &&
    readdirSync(current).length === 0
  ) {
    rmSync(current, { recursive: true, force: true });
    current = dirname(current);
  }
}

/**
 * `zaytra skills sync`: makes the delivered skills in `.claude/skills/` equal to the skills of the
 * installed `zaytra`. The files written are recorded in `.claude/skills/.zaytra-skills.json`. A file
 * listed there is replaced with the delivered version or, when the package no longer delivers it,
 * removed. A file that is not listed is never changed: when the package delivers a file with the
 * same path and different content, the project file is kept and reported as a conflict.
 */
export function syncSkills(rootDir: string, packageSkillsDir: string): SkillsSyncResult {
  if (!existsSync(packageSkillsDir)) {
    throw new Error(
      `The installed zaytra has no ${PACKAGE_SKILLS_DIR}/; install a zaytra version that delivers skills`,
    );
  }
  const projectDir = join(rootDir, PROJECT_SKILLS_DIR);
  const owned = readManifest(projectDir);
  const planned = new Map<string, string>();
  for (const name of skillNames(packageSkillsDir).filter((name) => name.startsWith(SKILL_PREFIX))) {
    for (const path of files(join(packageSkillsDir, name))) {
      planned.set(`${name}/${path}`, join(packageSkillsDir, name, path));
    }
  }
  const removed: string[] = [];
  for (const path of [...owned].sort()) {
    if (planned.has(path)) {
      continue;
    }
    const target = join(projectDir, path);
    if (existsSync(target)) {
      rmSync(target, { force: true });
      removed.push(`${PROJECT_SKILLS_DIR}/${path}`);
      removeEmptyDirectories(dirname(target), projectDir);
    }
  }
  const written: string[] = [];
  const conflicts: string[] = [];
  const recorded: string[] = [];
  let unchanged = 0;
  for (const [path, source] of planned) {
    const target = join(projectDir, path);
    const content = readFileSync(source);
    if (existsSync(target)) {
      if (readFileSync(target).equals(content)) {
        unchanged += 1;
        recorded.push(path);
        continue;
      }
      if (!owned.has(path)) {
        conflicts.push(`${PROJECT_SKILLS_DIR}/${path}`);
        continue;
      }
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    written.push(`${PROJECT_SKILLS_DIR}/${path}`);
    recorded.push(path);
  }
  if (recorded.length > 0 || owned.size > 0) {
    mkdirSync(projectDir, { recursive: true });
    const manifest: SkillsManifest = { files: recorded.sort() };
    writeFileSync(join(projectDir, SKILLS_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return { written, removed, unchanged, conflicts };
}
