import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  assertPublishContext,
  candidateArchives,
  checkArchive,
  changelogSection,
  checkRelease,
  distTag,
  prereleaseIsLatest,
  unfinishedReleases,
  waitForPublishedVersion,
} from "./release.js";

let rootDir: string;

function writePackage(
  dir: string,
  name: string,
  version: string,
  dependencies?: Record<string, string>,
): void {
  mkdirSync(join(rootDir, dir), { recursive: true });
  writeFileSync(
    join(rootDir, dir, "package.json"),
    JSON.stringify({ name, version, dependencies }),
  );
}

function writeChangelog(dir: string, contents: string): void {
  writeFileSync(join(rootDir, dir, "CHANGELOG.md"), contents);
}

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), "zaytra-release-"));
  writePackage("packages/zaytra", "zaytra", "0.1.0", { "@zaytra/cli": "0.1.0", pg: "8.22.0" });
  writePackage("packages/cli", "@zaytra/cli", "0.1.0");
  writePackage("packages/auth", "@zaytra/auth", "0.1.0");
  writeChangelog("packages/zaytra", "# zaytra\n\n## 0.1.0\n\n### Patch Changes\n\n- First\n");
  writeChangelog("packages/cli", "# @zaytra/cli\n\n## 0.1.0\n\n### Patch Changes\n\n- First\n");
  writeChangelog("packages/auth", "# @zaytra/auth\n\n## 0.1.0\n\n### Minor Changes\n\n- First\n");
});

afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

describe("release", () => {
  it("reads a changelog section up to the next version", () => {
    const changelog = "# zaytra\n\n## 0.2.0-beta.0\n\n- Second\n\n## 0.1.0\n\n- First\n";
    assert.equal(changelogSection(changelog, "0.2.0-beta.0"), "- Second");
    assert.equal(changelogSection(changelog, "0.1.0"), "- First");
    assert.equal(changelogSection(changelog, "0.1"), undefined);
  });

  it("publishes prereleases under the beta tag", () => {
    assert.equal(distTag("0.2.0-beta.0"), "beta");
    assert.equal(distTag("0.2.0"), "latest");
  });

  it("moves latest to a prerelease only while no stable version is published", () => {
    assert.equal(prereleaseIsLatest("0.1.0-beta.3", ["0.1.0-beta.1", "0.1.0-beta.2"]), true);
    assert.equal(prereleaseIsLatest("0.1.0-beta.3", ["0.1.0-beta.1", "0.1.0-beta.3"]), true);
    assert.equal(prereleaseIsLatest("0.2.0-beta.0", ["0.1.0-beta.2", "0.1.0"]), false);
    assert.equal(prereleaseIsLatest("0.1.0-beta.3", ["0.0.4", "0.1.0-beta.2"]), true);
    assert.equal(prereleaseIsLatest("0.1.0", ["0.1.0-beta.2"]), false);
  });

  it("checks the packages in publishing order with their own versions and tags", () => {
    writePackage("packages/zaytra", "zaytra", "0.2.0-beta.0", { "@zaytra/cli": "0.1.0" });
    writeChangelog("packages/zaytra", "# zaytra\n\n## 0.2.0-beta.0\n\n- Second\n");
    assert.deepEqual(
      checkRelease(rootDir).map(({ name, version, tag }) => [name, version, tag]),
      [
        ["@zaytra/cli", "0.1.0", "latest"],
        ["@zaytra/auth", "0.1.0", "latest"],
        ["zaytra", "0.2.0-beta.0", "beta"],
      ],
    );
  });

  it("SC-pj8h: rejects a zaytra package that depends on another @zaytra/cli version", () => {
    writePackage("packages/zaytra", "zaytra", "0.1.0", { "@zaytra/cli": "^0.1.0" });
    assert.throws(() => checkRelease(rootDir), /depend on @zaytra\/cli@0.1.0, found \^0.1.0/);
    writePackage("packages/zaytra", "zaytra", "0.1.0", { "@zaytra/cli": "0.1.0" });
    writePackage("packages/cli", "@zaytra/cli", "0.1.1");
    assert.throws(() => checkRelease(rootDir), /depend on @zaytra\/cli@0.1.1, found 0.1.0/);
  });

  it("rejects a version without entries in the changelog of its package", () => {
    writePackage("packages/cli", "@zaytra/cli", "0.2.0");
    writePackage("packages/zaytra", "zaytra", "0.1.0", { "@zaytra/cli": "0.2.0" });
    writeChangelog("packages/cli", "# @zaytra/cli\n\n## 0.2.0\n\n## 0.1.0\n\n- First\n");
    assert.throws(
      () => checkRelease(rootDir),
      /packages\/cli\/CHANGELOG.md has no entries for 0.2.0/,
    );
  });

  it("SC-rl06 checks a new platform with the candidate CLI only until that CLI is published", () => {
    const archives = candidateArchives(rootDir, checkRelease(rootDir));
    assert.deepEqual(
      archives.map(({ archive }) => archive),
      [
        join(rootDir, "zaytra-cli.tgz"),
        join(rootDir, "zaytra-auth.tgz"),
        join(rootDir, "zaytra.tgz"),
      ],
    );
    assert.deepEqual(
      archives.map(({ dependencies }) => dependencies),
      [[], [], [archives[0]!.archive]],
    );
    const [platform] = candidateArchives(rootDir, checkRelease(rootDir, ["zaytra"]));
    assert.deepEqual(platform!.dependencies, []);
  });

  it("SC-rl06 checks the actual tarball identity, binaries, export targets and platform assets", () => {
    const manifest = {
      name: "zaytra",
      version: "0.1.0",
      bin: { zaytra: "./dist/bin/zaytra.js" },
      exports: { "./api": { types: "./dist/api.d.ts", import: "./dist/api.js" } },
    };
    const files = [
      "dist/bin/zaytra.js",
      "dist/api.d.ts",
      "dist/api.js",
      "dist/platform.json",
      "dist/admin-shell/server.js",
    ].map((path) => ({ path }));
    const report = { name: manifest.name, version: manifest.version, files };
    checkArchive(manifest, report);
    assert.throws(() => checkArchive(manifest, { ...report, version: "0.0.1" }), /Expected zaytra/);
    for (const file of files) {
      assert.throws(
        () => checkArchive(manifest, { ...report, files: files.filter((item) => item !== file) }),
        /archive is missing/,
      );
    }
  });

  it("checks only the packages being published", () => {
    writePackage("packages/cli", "@zaytra/cli", "0.2.0");
    writePackage("packages/zaytra", "zaytra", "0.1.1", { "@zaytra/cli": "0.2.0" });
    writeChangelog("packages/zaytra", "# zaytra\n\n## 0.1.1\n\n- Updated dependencies\n");
    assert.deepEqual(
      checkRelease(rootDir, ["zaytra"]).map(({ name }) => name),
      ["zaytra"],
    );
  });
  it("finishes released versions without a tag or a GitHub release", () => {
    writePackage("packages/cli", "@zaytra/cli", "0.2.0");
    writePackage("packages/zaytra", "zaytra", "0.1.0", { "@zaytra/cli": "0.2.0" });
    writeChangelog("packages/cli", "# @zaytra/cli\n\n## 0.2.0\n\n- Second\n");
    const none = () => false;
    assert.deepEqual(unfinishedReleases(rootDir, { tag: none, release: none }), [
      { tag: "@zaytra/cli@0.2.0", create: true },
      { tag: "@zaytra/auth@0.1.0", create: true },
      { tag: "zaytra@0.1.0", create: true },
    ]);
    assert.deepEqual(
      unfinishedReleases(rootDir, {
        tag: () => true,
        release: (tag) => tag !== "@zaytra/cli@0.2.0",
      }),
      [{ tag: "@zaytra/cli@0.2.0", create: false }],
    );
    assert.deepEqual(unfinishedReleases(rootDir, { tag: () => true, release: () => true }), []);
  });

  it("does not tag versions released before the package changelog", () => {
    writeChangelog("packages/zaytra", "# zaytra\n");
    const none = () => false;
    assert.deepEqual(
      unfinishedReleases(rootDir, { tag: none, release: none }).map(({ tag }) => tag),
      ["@zaytra/cli@0.1.0", "@zaytra/auth@0.1.0"],
    );
  });
  it("rechecks visibility without repeating publication", async () => {
    let count = 0;
    const delays: number[] = [];
    const wait = async (ms: number) => {
      delays.push(ms);
    };
    await waitForPublishedVersion("test", () => ++count === 3, wait);
    assert.deepEqual(delays, [2000, 4000]);
    await assert.rejects(
      waitForPublishedVersion("test", () => false, wait),
      /Missing npm version/,
    );
  });

  it("allows only the public main release job to publish", () => {
    const env = {
      GITHUB_ACTIONS: "true",
      GITHUB_REPOSITORY: "zaytra-labs/zaytra",
      GITHUB_REF: "refs/heads/main",
      GITHUB_WORKFLOW_REF: "zaytra-labs/zaytra/.github/workflows/release.yml@refs/heads/main",
      GITHUB_EVENT_NAME: "push",
    };
    assertPublishContext(env);
    assertPublishContext({ ...env, GITHUB_EVENT_NAME: "workflow_dispatch" });
    for (const override of [
      { GITHUB_REPOSITORY: "zaytra-labs/example" },
      { GITHUB_REF: "refs/heads/topic" },
      { GITHUB_EVENT_NAME: "pull_request_target" },
      { GITHUB_WORKFLOW_REF: "other" },
      { GITHUB_ACTIONS: "false" },
    ]) {
      assert.throws(() => assertPublishContext({ ...env, ...override }), /public release workflow/);
    }
  });
});
