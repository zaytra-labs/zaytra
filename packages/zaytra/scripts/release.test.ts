import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { changelogSection, checkRelease, distTag, setReleaseVersion } from "./release.js";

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

function manifest(dir: string) {
  return JSON.parse(readFileSync(join(rootDir, dir, "package.json"), "utf8"));
}

function version(dir: string): string {
  return manifest(dir).version;
}

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), "zaytra-release-"));
  writePackage("packages/zaytra", "zaytra", "0.1.0", { "@zaytra/cli": "0.1.0", pg: "8.22.0" });
  writePackage("packages/cli", "@zaytra/cli", "0.1.0");
  writeFileSync(
    join(rootDir, "CHANGELOG.md"),
    "# Changelog\n\n## Unreleased\n\n- New API\n\n## 0.1.0 — 2026-01-01\n\n- First\n",
  );
});

afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

describe("release", () => {
  it("reads a changelog section up to the next version", () => {
    const changelog = readFileSync(join(rootDir, "CHANGELOG.md"), "utf8");
    assert.equal(changelogSection(changelog, "0.1.0"), "- First");
    assert.equal(changelogSection(changelog, "0.1"), undefined);
  });

  it("publishes prereleases under the beta tag", () => {
    assert.equal(distTag("0.2.0-beta.0"), "beta");
    assert.equal(distTag("0.2.0"), "latest");
  });

  it("accepts one version with a changelog section", () => {
    assert.deepEqual(checkRelease(rootDir), { version: "0.1.0", tag: "latest" });
  });

  it("rejects different versions of zaytra and @zaytra/cli", () => {
    writePackage("packages/cli", "@zaytra/cli", "0.1.1");
    assert.throws(
      () => checkRelease(rootDir),
      /share one version: zaytra@0.1.0, @zaytra\/cli@0.1.1/,
    );
  });

  it("rejects a zaytra package that depends on another @zaytra/cli version", () => {
    writePackage("packages/zaytra", "zaytra", "0.1.0", { "@zaytra/cli": "^0.1.0" });
    assert.throws(() => checkRelease(rootDir), /depend on @zaytra\/cli@0.1.0, found \^0.1.0/);
  });

  it("rejects a version without changelog entries", () => {
    writePackage("packages/zaytra", "zaytra", "0.2.0", { "@zaytra/cli": "0.2.0" });
    writePackage("packages/cli", "@zaytra/cli", "0.2.0");
    assert.throws(() => checkRelease(rootDir), /no entries for 0.2.0/);
  });

  it("moves Unreleased entries under the new version of both packages", () => {
    setReleaseVersion(rootDir, "0.2.0-beta.0", "2026-10-20");
    assert.equal(version("packages/zaytra"), "0.2.0-beta.0");
    assert.equal(version("packages/cli"), "0.2.0-beta.0");
    assert.deepEqual(manifest("packages/zaytra").dependencies, {
      "@zaytra/cli": "0.2.0-beta.0",
      pg: "8.22.0",
    });
    const changelog = readFileSync(join(rootDir, "CHANGELOG.md"), "utf8");
    assert.equal(changelogSection(changelog, "0.2.0-beta.0"), "- New API");
    assert.match(changelog, /## Unreleased\n\n## 0\.2\.0-beta\.0 — 2026-10-20\n/);
    assert.deepEqual(checkRelease(rootDir), { version: "0.2.0-beta.0", tag: "beta" });
  });

  it("refuses a release without Unreleased entries", () => {
    setReleaseVersion(rootDir, "0.2.0", "2026-10-20");
    assert.throws(() => setReleaseVersion(rootDir, "0.3.0", "2026-10-21"), /under "## Unreleased"/);
    assert.throws(() => setReleaseVersion(rootDir, "0.2.0", "2026-10-21"), /already has a section/);
  });
});
