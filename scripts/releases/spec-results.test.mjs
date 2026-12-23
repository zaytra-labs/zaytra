import assert from "node:assert/strict";
import { test } from "node:test";
import { RESULT_WORKFLOWS, finishedRuns, trailerRuns } from "../spec-results.mjs";

const run = (path, overrides = {}) => ({
  path,
  event: "push",
  head_branch: "main",
  status: "completed",
  conclusion: "success",
  run_number: 1,
  ...overrides,
});

test("results need a finished run of every workflow on main", () => {
  const [ci, specs] = RESULT_WORKFLOWS;
  const failed = run(ci, { run_number: 2, conclusion: "failure" });
  assert.deepEqual(finishedRuns([run(ci), failed, run(specs)]), [failed, run(specs)]);
  for (const overrides of [
    { status: "in_progress", conclusion: null },
    { conclusion: "cancelled" },
    { event: "pull_request" },
    { head_branch: "feature" },
  ]) {
    assert.equal(finishedRuns([run(ci), run(specs, overrides)]), undefined);
  }
  assert.equal(finishedRuns([run(ci)]), undefined);
});

test("a Spec-Results line contains only run numbers", () => {
  assert.deepEqual(trailerRuns("12 34\n12\n"), ["12", "34"]);
  assert.throws(() => trailerRuns("12 ../other"), /Invalid Spec-Results/);
});
