import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkResults,
  evidenceFiles,
  evidenceGaps,
  incompleteReleases,
  internalPullRequests,
  RELEASE_JOBS,
} from "./evidence.mjs";

test("collects internal reviews from commit trailers", () => {
  const messages = ["Change\n\nInternal-PR: 130\n", "Fix\n\nInternal-PR: #128\nInternal-PR: 130"];
  assert.deepEqual(internalPullRequests(messages), [128, 130]);
  assert.deepEqual(internalPullRequests(["See Internal-PR: 5 for details"]), []);
});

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

test("SC-rl02 reports missing reviews, check results, failed checks and missing provenance", () => {
  const complete = {
    internalPullRequests: [130],
    checks: [{ name: "Smoke", conclusion: "success" }],
    packages: [{ name: "zaytra", version: "1.0.0", provenance: "https://registry.npmjs.org/x" }],
  };
  assert.deepEqual(evidenceGaps(complete), []);
  assert.deepEqual(evidenceGaps({ ...complete, checks: [] }), ["no check results for the commit"]);
  const gaps = evidenceGaps({
    internalPullRequests: [],
    checks: [{ name: "Smoke", conclusion: "failure" }],
    packages: [{ name: "zaytra", version: "1.0.0", provenance: null }],
  });
  assert.deepEqual(gaps, [
    "no Internal-PR trailer since the previous release",
    "check Smoke: failure",
    "zaytra@1.0.0 has no npm provenance",
  ]);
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
