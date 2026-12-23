import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadRuntimeCoverageReport } from "./runtime-report.js";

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
const { planBatches, shardOf, runQueue } = (await import(
  new URL("../../../../e2e/scripts/batches.ts", import.meta.url).href
)) as {
  planBatches(files: PlannedFile[]): Batch[];
  shardOf(batches: Batch[], index: number, total: number, parallel?: number): Batch[];
  runQueue(
    batches: Batch[],
    parallel: number,
    run: (batch: Batch, index: number, slot: number) => Promise<void>,
  ): Promise<void>;
};

const file = (path: string, mode = "default", tests = 3): PlannedFile => ({
  path: `e2e/tests/${path}.spec.ts`,
  mode,
  tests,
});
const isolated = [
  file("platform/contracts"),
  file("services/iam/browser/installation"),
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

test("SC-tc2v the shard estimate counts sequential files and parallel stands", () => {
  const files = [file("first"), file("second"), file("third")];
  const cost = (count: number) => planBatches(files.slice(0, count))[0]!.cost;
  assert.ok(cost(2) > cost(1));
  assert.equal(planBatches([file("long", "default", 6)])[0]!.cost, cost(2));
  const jobs = [10, 9, 8, 7, 6].map((cost) => ({ cost, files: [], mode: "default" }));
  assert.deepEqual(
    shardOf(jobs, 1, 2, 2).map((job) => job.cost),
    [10, 8],
  );
  assert.deepEqual(
    shardOf(jobs, 2, 2, 2).map((job) => job.cost),
    [9, 7, 6],
  );
});

test("SC-tc2v the next free stand takes the next batch exactly once", async () => {
  const batches = planBatches(files).slice(0, 4);
  const started: number[][] = [];
  let release!: () => void;
  const first = new Promise<void>((resolve) => {
    release = resolve;
  });
  await runQueue(batches, 2, async (batch, index, stand) => {
    assert.equal(batch, batches[index]);
    started.push([index, stand]);
    if (index === 0) await first;
    if (index === 3) release();
  });
  assert.deepEqual(started, [
    [0, 0],
    [1, 1],
    [2, 1],
    [3, 1],
  ]);
});

test("SC-tc2v a fatal error stops the queue but waits for active stands", async () => {
  const finished: number[] = [];
  await assert.rejects(
    runQueue(planBatches(files), 2, async (_batch, index) => {
      if (index === 0) throw new Error("failed batch");
      await new Promise<void>((resolve) => setImmediate(resolve));
      finished.push(index);
    }),
    /failed batch/,
  );
  assert.deepEqual(finished, [1]);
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
    for (const parallel of [1, 2, 5]) {
      const shards = Array.from({ length: total }, (_, i) =>
        shardOf(batches, i + 1, total, parallel),
      );
      assert.deepEqual(runs(shards.flat()), expected);
    }
  }
});

test("SC-tc2v concurrent stand reports and failed traces survive a shard failure", (t) => {
  const root = mkdtempSync(join(tmpdir(), "zaytra-batches-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "e2e/tests/platform"), { recursive: true });
  mkdirSync(join(root, "e2e/scripts"));
  for (const name of ["capacity", "conductor", "contracts"]) {
    writeFileSync(
      join(root, "e2e/tests/platform", name + ".spec.ts"),
      'test("example", async () => {});',
    );
  }
  // Exercise the real suite with a small child process in place of each platform installation.
  writeFileSync(
    join(root, "e2e/scripts/run.mjs"),
    `
    import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
    import { setTimeout as delay } from "node:timers/promises";
    const slot = Number(process.env.E2E_STAND);
    const file = process.argv[3];
    writeFileSync("ready-" + slot, "");
    while (!existsSync("ready-" + (1 - slot))) await delay(10);
    const shard = JSON.parse(readFileSync(".zaytra/e2e-shards/monolith-1.json", "utf8"));
    const failed = file.endsWith("conductor.spec.ts");
    shard.tests = [{file, runId: String(slot), title: "example", status: failed ? "failed" : "passed"}];
    writeFileSync(process.env.ZAYTRA_COVERAGE_REPORT, JSON.stringify(shard), { flag: "wx" });
    if (failed) {
      const dir = ".zaytra/migration/monolith-" + slot;
      mkdirSync(dir, {recursive:true});
      writeFileSync(dir + "/tests.log", "failed on stand " + slot);
      writeFileSync(dir + "/endpoints.json", "{}");
      process.exitCode = 1;
    }
  `,
  );
  const suite = fileURLToPath(new URL("../../../../e2e/scripts/suite.ts", import.meta.url));
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      import.meta.resolve("tsx"),
      "--conditions=zaytra-source",
      suite,
      "monolith",
      "--shard=1/1",
      "--parallel=2",
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 30000,
      env: { ...process.env, E2E_STAND: "0", E2E_GATEWAY_HEALTH_PORT: "" },
    },
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Failed E2E batches/);
  const report = loadRuntimeCoverageReport(join(root, ".zaytra/e2e-shards/monolith-1.json"));
  assert.equal(report?.complete, false);
  assert.deepEqual(
    report?.tests.map((entry) => entry.status),
    ["passed", "failed", "passed"],
  );
  const evidence = join(root, ".zaytra/migration/failures/2");
  assert.deepEqual(readdirSync(evidence), ["tests.log"]);
  assert.equal(readFileSync(join(evidence, "tests.log"), "utf8"), "failed on stand 1");
});
