import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import {
  SKILL_DESCRIPTION_SCOPE,
  SKILL_SCOPE_HEADING,
  packagePlatformSkills,
  skillProblems,
  syncSkills,
} from "./distribution.js";

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const directories: string[] = [];

function temporary(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

after(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function skill(name: string, body = "", description = `Does a thing. ${SKILL_DESCRIPTION_SCOPE}`) {
  return `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n# Title\n\n${SKILL_SCOPE_HEADING}\n\nCheck the root.\n${body}`;
}

describe("agent skills of the zaytra package", () => {
  it("the skills in packages/zaytra/skills are valid", () => {
    const problems = skillProblems(join(repositoryRoot, "packages/zaytra/skills"));
    assert.deepEqual(problems, []);
  });

  it("SC-pj9g: reports a skill that does not limit itself to customer projects", () => {
    const source = temporary("zaytra-skills-");
    write(source, "zaytra-good/SKILL.md", skill("zaytra-good", "See `references/notes.md`.\n"));
    write(source, "zaytra-good/references/notes.md", "# Notes\n");
    write(
      source,
      "zaytra-no-scope/SKILL.md",
      `---\nname: zaytra-no-scope\ndescription: Does a thing.\n---\n\n# Title\n`,
    );
    write(source, "zaytra-renamed/SKILL.md", skill("zaytra-other"));
    write(
      source,
      "zaytra-broken-link/SKILL.md",
      skill("zaytra-broken-link", "See `zaytra-good/references/missing.md`.\n"),
    );
    write(
      source,
      "zaytra-unquoted/SKILL.md",
      "---\nname: zaytra-unquoted\ndescription: a: b\n---\n",
    );
    write(source, "other-skill/SKILL.md", skill("other-skill"));
    mkdirSync(join(source, "zaytra-empty"));

    const problems = skillProblems(source);
    assert.ok(problems.some((problem) => problem.startsWith("other-skill: a skill folder")));
    assert.ok(problems.includes("zaytra-empty/SKILL.md is missing"));
    assert.ok(
      problems.some((problem) =>
        problem.startsWith("zaytra-no-scope/SKILL.md: description must end with"),
      ),
    );
    assert.ok(problems.some((problem) => problem.startsWith("zaytra-no-scope/SKILL.md has no")));
    assert.ok(problems.includes('zaytra-renamed/SKILL.md: name must be "zaytra-renamed"'));
    assert.ok(
      problems.includes(
        "zaytra-broken-link/SKILL.md: zaytra-good/references/missing.md does not exist",
      ),
    );
    assert.ok(
      problems.some((problem) =>
        problem.startsWith("zaytra-unquoted/SKILL.md: the frontmatter is not valid YAML"),
      ),
    );
    assert.ok(!problems.some((problem) => problem.startsWith("zaytra-good")));
    assert.throws(
      () => packagePlatformSkills(source, join(temporary("zaytra-dist-"), "skills")),
      /The agent skills are not valid/,
    );
  });

  it("packages valid skills unchanged", () => {
    const source = temporary("zaytra-skills-");
    write(source, "zaytra-one/SKILL.md", skill("zaytra-one", "See `references/a.md`.\n"));
    write(source, "zaytra-one/references/a.md", "# A\n");
    const out = join(temporary("zaytra-dist-"), "skills");
    write(out, "zaytra-stale/SKILL.md", "stale");

    assert.deepEqual(packagePlatformSkills(source, out), [
      "zaytra-one/SKILL.md",
      "zaytra-one/references/a.md",
    ]);
    assert.equal(
      readFileSync(join(out, "zaytra-one/SKILL.md"), "utf8"),
      readFileSync(join(source, "zaytra-one/SKILL.md"), "utf8"),
    );
    assert.equal(existsSync(join(out, "zaytra-stale")), false);
  });
});

describe("zaytra skills sync", () => {
  it("SC-pj9f: brings the skills of the installed version and keeps the project's own skills", () => {
    const v1 = temporary("zaytra-package-skills-");
    write(v1, "zaytra-service/SKILL.md", "service v1\n");
    write(v1, "zaytra-service/references/schedules.md", "schedules v1\n");
    write(v1, "zaytra-retired/SKILL.md", "retired v1\n");
    const root = temporary("zaytra-project-");
    write(root, ".claude/skills/billing-notes/SKILL.md", "own skill\n");
    write(root, ".claude/skills/zaytra-local/SKILL.md", "own skill with the prefix\n");
    syncSkills(root, v1);

    const v2 = temporary("zaytra-package-skills-");
    write(v2, "zaytra-service/SKILL.md", "service v2\n");
    write(v2, "zaytra-billing/SKILL.md", "billing v2\n");
    const result = syncSkills(root, v2);

    assert.deepEqual([...result.written].sort(), [
      ".claude/skills/zaytra-billing/SKILL.md",
      ".claude/skills/zaytra-service/SKILL.md",
    ]);
    assert.deepEqual([...result.removed].sort(), [
      ".claude/skills/zaytra-retired/SKILL.md",
      ".claude/skills/zaytra-service/references/schedules.md",
    ]);
    assert.deepEqual(result.conflicts, []);
    const read = (path: string) => readFileSync(join(root, ".claude/skills", path), "utf8");
    assert.equal(read("zaytra-service/SKILL.md"), "service v2\n");
    assert.equal(existsSync(join(root, ".claude/skills/zaytra-retired")), false);
    assert.equal(existsSync(join(root, ".claude/skills/zaytra-service/references")), false);
    assert.equal(read("billing-notes/SKILL.md"), "own skill\n");
    assert.equal(read("zaytra-local/SKILL.md"), "own skill with the prefix\n");

    assert.deepEqual(syncSkills(root, v2), {
      written: [],
      removed: [],
      unchanged: 2,
      conflicts: [],
    });
  });

  it("SC-pj9h: keeps a project skill that has the name of a delivered one", () => {
    const packageSkills = temporary("zaytra-package-skills-");
    write(packageSkills, "zaytra-service/SKILL.md", "delivered\n");
    write(packageSkills, "zaytra-billing/SKILL.md", "billing\n");
    const root = temporary("zaytra-project-");
    write(root, ".claude/skills/zaytra-service/SKILL.md", "written by the team\n");
    write(root, ".claude/skills/zaytra-local/SKILL.md", "own skill\n");

    const first = syncSkills(root, packageSkills);
    assert.deepEqual(first.conflicts, [".claude/skills/zaytra-service/SKILL.md"]);
    assert.deepEqual(first.written, [".claude/skills/zaytra-billing/SKILL.md"]);
    assert.deepEqual(first.removed, []);
    const read = (path: string) => readFileSync(join(root, ".claude/skills", path), "utf8");
    assert.equal(read("zaytra-service/SKILL.md"), "written by the team\n");
    assert.equal(read("zaytra-local/SKILL.md"), "own skill\n");

    // The kept file is still not the package's after another run.
    const empty = temporary("zaytra-package-skills-");
    const second = syncSkills(root, empty);
    assert.deepEqual(second.removed, [".claude/skills/zaytra-billing/SKILL.md"]);
    assert.equal(read("zaytra-service/SKILL.md"), "written by the team\n");
  });

  it("ignores manifest entries outside the delivered skill folders", () => {
    const packageSkills = temporary("zaytra-package-skills-");
    const root = temporary("zaytra-project-");
    write(root, "keep.md", "project file\n");
    write(root, ".claude/skills/own/SKILL.md", "own skill\n");
    write(
      root,
      ".claude/skills/.zaytra-skills.json",
      JSON.stringify({ files: ["../../keep.md", "own/SKILL.md"] }),
    );
    assert.deepEqual(syncSkills(root, packageSkills).removed, []);
    assert.equal(existsSync(join(root, "keep.md")), true);
    assert.equal(existsSync(join(root, ".claude/skills/own/SKILL.md")), true);
  });

  it("fails when the installed zaytra delivers no skills", () => {
    const root = temporary("zaytra-project-");
    assert.throws(
      () => syncSkills(root, join(root, "node_modules/zaytra/dist/skills")),
      /install a zaytra version that delivers skills/,
    );
  });
});
