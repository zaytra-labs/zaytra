import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkResults,
  evidenceFiles,
  evidenceGaps,
  incompleteReleases,
  RELEASE_JOBS,
} from "./evidence.mjs";

test("keeps the latest result of each check and ignores the release workflow", () => {
  const run = (name, conclusion, started_at) => ({
    name,
    conclusion,
    started_at,
    status: "completed",
    html_url: "https://example.test/1",
  });
  const results = checkResults([
    run("Build and test", "failure", "2026-12-01T10:00:00Z"),
    run("Build and test", "success", "2026-12-01T11:00:00Z"),
    run("Version or publish packages", "failure", "2026-12-01T12:00:00Z"),
  ]);
  assert.deepEqual(
    results.map(({ name, conclusion }) => [name, conclusion]),
    [["Build and test", "success"]],
  );
});

test("SC-rl02 reports missing checks, failed checks and missing provenance", () => {
  const complete = {
    checks: [{ name: "Smoke", conclusion: "success" }],
    packages: [{ name: "zaytra", version: "1.0.0", provenance: "https://registry.npmjs.org/x" }],
  };
  assert.deepEqual(evidenceGaps(complete), []);
  assert.deepEqual(evidenceGaps({ ...complete, checks: [] }), ["no check results for the commit"]);
  const gaps = evidenceGaps({
    checks: [{ name: "Smoke", conclusion: "failure" }],
    packages: [{ name: "zaytra", version: "1.0.0", provenance: null }],
  });
  assert.deepEqual(gaps, ["check Smoke: failure", "zaytra@1.0.0 has no npm provenance"]);
});

test("SC-rl04 completes only tagged releases without evidence", () => {
  const cli = "@zaytra/cli@1.2.0";
  const auth = "@zaytra/auth@1.0.0";
  const platform = "zaytra@1.2.0";
  const { evidence, sbom } = evidenceFiles(platform);
  const commits = { [cli]: "a1", [platform]: "b2" };
  const pending = (assets) =>
    incompleteReleases([cli, auth, platform], {
      commitOf: (tag) => commits[tag] ?? null,
      assetsOf: (tag) => {
        assert.notEqual(tag, auth, "a version without a tag has no release to read");
        return assets[tag] ?? [];
      },
    });
  const complete = { [cli]: Object.values(evidenceFiles(cli)) };
  // The run stopped after the first package, then between the two files of the second one.
  assert.deepEqual(pending(complete), [{ tag: platform, commit: "b2" }]);
  assert.deepEqual(pending({ ...complete, [platform]: [evidence] }), [
    { tag: platform, commit: "b2" },
  ]);
  assert.deepEqual(pending({ ...complete, [platform]: [evidence, sbom] }), []);
});

test("SC-rl04 the release workflow repairs evidence without a new publication", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  for (const job of RELEASE_JOBS) {
    assert.ok(workflow.includes(`name: ${job}\n`), `${job} is a job of the release workflow`);
  }
  const step = workflow.slice(workflow.indexOf("- name: Record release evidence and SBOM"));
  assert.match(step, /^.*\n\s+if: steps\.changesets\.outputs\.hasChangesets == 'false'\n/);
});

test("SC-rl01 the release action supports retained beta notes and New tag output", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  assert.ok(workflow.includes('- ".github/workflows/release.yml"'));
  assert.ok(
    workflow.includes("uses: changesets/action@a45c4d594aa4e2c509dc14a9f2b3b67ba3780d0d"),
    "Review prerelease filtering, tag reporting, inputs and outputs before updating Changesets",
  );
  assert.match(workflow, /^ +version: yarn version:packages$/m);
  assert.match(workflow, /^ +publish: yarn release:publish$/m);
});
