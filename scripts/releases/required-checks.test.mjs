import assert from "node:assert/strict";
import { test } from "node:test";
import { REQUIRED_WORKFLOWS, requiredState } from "./required-checks.mjs";

const run = (path, overrides = {}) => ({
  path,
  event: "push",
  status: "completed",
  conclusion: "success",
  run_number: 1,
  ...overrides,
});

test("passes only when every required workflow succeeded", () => {
  const runs = REQUIRED_WORKFLOWS.map((path) => run(path));
  assert.deepEqual(requiredState(runs), { failed: [], pending: [] });
  assert.deepEqual(requiredState(runs.slice(1)).pending, [REQUIRED_WORKFLOWS[0]]);
});

test("uses the latest push run and rejects any other conclusion", () => {
  const [path] = REQUIRED_WORKFLOWS;
  const state = (...runs) => requiredState(runs, [path]);
  assert.equal(state(run(path), run(path, { run_number: 2, conclusion: "failure" })).failed.length, 1);
  assert.equal(state(run(path, { conclusion: "cancelled" })).failed.length, 1);
  assert.equal(state(run(path, { status: "in_progress", conclusion: null })).pending.length, 1);
  assert.equal(state(run(path, { event: "pull_request" })).pending.length, 1);
});
