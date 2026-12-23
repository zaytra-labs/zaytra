import assert from "node:assert/strict";
import { test } from "node:test";

interface Batch {
  cost: number;
  mode: string;
  files: string[];
}
interface PlannedFile {
  path: string;
  mode: string;
  tests: number;
}
// The suite is outside the root of this package, so its module is loaded at run time.
const { planBatches, shardOf } = (await import(
  new URL("../../../../e2e/scripts/batches.ts", import.meta.url).href
)) as {
  planBatches(files: PlannedFile[]): Batch[];
  shardOf(batches: Batch[], index: number, total: number): Batch[];
};

const file = (path: string, mode = "default", tests = 3): PlannedFile => ({
  path: `e2e/tests/${path}.spec.ts`,
  mode,
  tests,
});
const isolated = [
  file("platform/contracts"),
  file("services/iam/browser/ops-operators"),
  file("services/iam/browser/required-factor"),
];
const files = [
  ...Array.from({ length: 14 }, (_, i) => file(`services/iam/graphql/queries/query-${i}`)),
  ...Array.from({ length: 8 }, (_, i) => file(`services/iam/browser/page-${i}`, "default", 7)),
  file("services/iam/graphql/queries/query-1", "cache"),
  ...isolated,
  file("platform/recovery", "recovery"),
  file("platform/schedules", "schedule"),
  file("platform/schedules", "schedule+retained"),
];

test("SC-tc2p a stand never mixes modes, browser files or files that need their own stand", () => {
  for (const { mode, files: paths } of planBatches(files)) {
    assert.ok(paths.length <= 6);
    assert.equal(new Set(paths.map((path) => path.includes("/browser/"))).size, 1);
    if (isolated.some(({ path }) => paths.includes(path)) || !["default", "cache"].includes(mode)) {
      assert.equal(paths.length, 1);
    }
  }
});

test("SC-tc2v two workers share independent files but never split a file", () => {
  const files = [file("first"), file("second"), file("third")];
  const cost = (count: number) => planBatches(files.slice(0, count))[0]!.cost;
  assert.equal(cost(2), cost(1));
  assert.ok(cost(3) > cost(2));
  assert.equal(planBatches([file("long", "default", 6)])[0]!.cost, cost(3));
});

test("SC-tc2v files that change the clock or instance settings have their own stand", () => {
  for (const name of [
    "services/iam/graphql/mutations/organization-update",
    "services/media/graphql/mutations/file-delete",
    "services/iam/browser/ops-operators",
    "services/operations/browser/ops-instance",
  ]) {
    const peer = file(name.includes("/browser/") ? "services/iam/browser/page" : "other");
    const batches = planBatches([file(name), peer]);
    assert.equal(batches.length, 2, name);
  }
});

test("SC-tc2v the shards run every file in every mode exactly once", () => {
  const runs = (batches: Batch[]) =>
    batches.flatMap(({ mode, files: paths }) => paths.map((path) => `${mode} ${path}`)).toSorted();
  const batches = planBatches(files);
  const expected = files.map(({ mode, path }) => `${mode} ${path}`).toSorted();
  assert.deepEqual(runs(batches), expected);
  for (const total of [1, 4, 40]) {
    const shards = Array.from({ length: total }, (_, i) => shardOf(batches, i + 1, total));
    assert.deepEqual(runs(shards.flat()), expected);
  }
});
