import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { reports } from "../spec-results.mjs";
import { checksOf } from "./evidence.mjs";
import { mergedRuns } from "./pr-runs.mjs";

const repository = "example/platform";
const merged = "a".repeat(40);
const tested = "b".repeat(40);
const head = "c".repeat(40);
const before = "2026-01-01T10:00:00Z";
const after = "2026-01-01T12:00:00Z";
const pr = {
  number: 42,
  merged_at: "2026-01-01T11:00:00Z",
  merge_commit_sha: merged,
  head: { sha: head },
  base: { ref: "main", repo: { full_name: repository } },
};

function run(name, id, fields = {}) {
  return {
    id,
    name,
    path: `.github/workflows/${name.toLowerCase()}.yml`,
    repository: pr.base.repo,
    head_sha: head,
    display_title: `PR #42 @ ${tested}`,
    event: "pull_request",
    run_number: id,
    run_attempt: 1,
    status: "completed",
    conclusion: "success",
    created_at: before,
    updated_at: before,
    html_url: `https://example.test/${id}`,
    ...fields,
  };
}

function lookup({ extra = [], pulls = [pr], parent = head, tree = "same" } = {}) {
  const pages = {
    [`commits/${merged}/pulls?per_page=100`]: [pulls],
    [`actions/runs?event=pull_request&head_sha=${head}&per_page=100`]: [
      { workflow_runs: [run("CI", 1), run("Smoke", 2), ...extra] },
      { workflow_runs: [run("Specs", 3)] },
    ],
    [`git/commits/${merged}`]: [{ tree: { sha: "same" } }],
    [`git/commits/${tested}`]: [{ parents: [{}, { sha: parent }], tree: { sha: tree } }],
  };
  return (repo, commit, names) =>
    mergedRuns(repo, commit, names, (path) => pages[path.slice(`repos/${repo}/`.length)]);
}

const results = (options) => reports(lookup(options)(repository, merged, ["ci", "specs"]).runs);

test("SC-sx2v uses the latest attempt, including failures, across a squash merge", () => {
  const extra = [
    run("CI", 4, { run_attempt: 2, conclusion: "failure" }),
    run("CI", 5, { event: "push" }),
    run("CI", 6, { head_sha: merged }),
    run("CI", 7, { display_title: `PR #43 @ ${tested}` }),
  ];
  assert.deepEqual(results({ extra }), [
    { id: 4, name: "spec-results-2" },
    { id: 3, name: "spec-results-1" },
  ]);
});

test("rejects ambiguous merges, direct pushes and different source trees", () => {
  for (const pulls of [[], [pr, pr], [{ ...pr, merge_commit_sha: head }]]) {
    assert.throws(() => results({ pulls }), /Expected one merged/);
  }
  assert.throws(() => results({ tree: "different" }), /No matching/);
  assert.throws(() => results({ parent: merged }), /No matching/);
});

test("a missing or unusable latest report never falls back to an older passing run", () => {
  assert.throws(() => reports(new Map([["ci", run("CI", 1)]])), /specs/);
  for (const fields of [
    { status: "in_progress" },
    { conclusion: "cancelled" },
    { updated_at: after },
    { display_title: "PR #42 @ invalid" },
  ]) {
    assert.throws(() => results({ extra: [run("Specs", 4, fields)] }), /specs/);
  }
});

test("SC-rl01 release evidence links pull request checks even when Security is optional", () => {
  const checks = checksOf(repository, merged, lookup());
  assert.deepEqual(
    checks.map(({ name }) => name),
    ["CI", "Smoke", "Specs"],
  );
  assert.equal(checks[0].url, "https://example.test/1");
});

function workflow(name) {
  return readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), "utf8");
}

test("SC-rl01 checks run on pull requests and release has no post-merge dependency", () => {
  for (const name of ["ci", "specs", "smoke", "security"]) {
    const source = workflow(name);
    assert.match(source, /^  pull_request:/m);
    assert.match(
      source,
      /format\('PR #\{0\} @ \{1\}',\s+github.event.pull_request.number, github.sha\)/,
    );
    if (name === "security") {
      assert.doesNotMatch(source, /^  push:/m);
      assert.match(source, /^  schedule:/m);
    } else {
      assert.match(source, /push:\n    branches: \[extensions\]/);
    }
    if (["ci", "specs"].includes(name)) {
      assert.ok(source.includes("name: spec-results-${{ github.run_attempt }}"));
    }
  }
  assert.doesNotMatch(workflow("release"), /needs:|required-checks/);
  assert.match(workflow("spec-statuses"), /push:\n    branches: \[main\]/);
  for (const name of ["release", "spec-statuses"]) {
    assert.ok(
      workflow(name).includes(
        "github.repository == 'zaytra-labs/zaytra' && github.ref == 'refs/heads/main'",
      ),
    );
  }
});

test("SC-rl05 only workflow changes can skip the heavy pull request checks", () => {
  const detector = workflow("detect-changes").replace(/\s+/g, " ");
  assert.ok(detector.includes("github.event_name == 'pull_request'"));
  assert.ok(detector.includes("!contains(github.event.pull_request.labels.*.name, 'full-ci')"));
  assert.ok(
    detector.includes(
      `git diff --quiet --no-renames "$BASE" HEAD -- . ':(exclude).github/workflows/**'`,
    ),
  );
  for (const [name, jobs] of Object.entries({
    ci: ["build-and-test", "e2e-build"],
    smoke: ["smoke"],
    specs: ["specs"],
    security: ["dependencies", "image"],
  })) {
    const source = workflow(name);
    assert.match(source, /types: \[opened, synchronize, reopened, labeled\]/);
    assert.ok(source.includes("uses: ./.github/workflows/detect-changes.yml"));
    for (const job of jobs) {
      const block = source.split(`\n  ${job}:\n`)[1].split(/\n  [\w-]+:/)[0];
      assert.ok(block.includes("needs: detect-changes"));
      assert.ok(block.includes("needs.detect-changes.outputs.workflows-only != 'true'"));
    }
  }
  assert.ok(workflow("ci").includes("Validate GitHub Actions workflows"));
  assert.ok(workflow("spec-statuses").includes('paths-ignore: [".github/workflows/**"]'));
});
