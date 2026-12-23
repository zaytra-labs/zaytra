import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { loadTestingConfig, matchIgnoreReason } from "../../packages/cli/src/testing/config.js";
import { analyzeCoverage } from "../../packages/cli/src/testing/coverage.js";
import { discoverSurfaceManifest } from "../../packages/cli/src/testing/surface.js";
import { scanProjectTests } from "../../packages/cli/src/testing/test-scanner.js";
import {
  loadRuntimeCoverageReport,
  missingRuntimeTests,
  reportPathFor,
  runtimeIdentity,
  sameInputs,
  writeMergedRuntimeReport,
} from "../../packages/cli/src/testing/runtime-report.js";
import { STAND, STAND_COUNT, STAND_SUFFIX, standSuffix } from "../fixtures/stand.js";
import { planBatches, runQueue, shardOf, type Batch } from "./batches.js";

const [topology, ...args] = process.argv.slice(2);
const usage =
  "Usage: yarn e2e:migration:suite <monolith|distributed> [--ui|--coverage|--shard=<n>/<total>|--merge=<directory>] [--parallel=<n>] [--dry-run]";
if (topology !== "monolith" && topology !== "distributed") {
  throw new Error(usage);
}
const options = new Map(
  args.map((arg) => {
    const [name = "", value] = arg.split("=", 2);
    return [name, value] as const;
  }),
);
const shard = options
  .get("--shard")
  ?.match(/^([1-9]\d?)\/([1-9]\d?)$/)
  ?.slice(1)
  .map(Number);
const merged = options.get("--merge");
const parallel = Number(options.get("--parallel") ?? 1);
if (parallel > 1 && process.env.E2E_GATEWAY_HEALTH_PORT) {
  throw new Error("Unset E2E_GATEWAY_HEALTH_PORT so parallel stands can use distinct health ports");
}
if (
  args.length !== options.size ||
  args.some((arg) => arg.split("=").length > 2) ||
  (options.has("--parallel") && (merged || !/^[1-9]$/.test(options.get("--parallel")!))) ||
  STAND + parallel > STAND_COUNT ||
  [...options].some(
    ([name, value]) =>
      !["--dry-run", "--ui", "--coverage", "--shard", "--merge", "--parallel"].includes(name) ||
      ["--shard", "--merge", "--parallel"].includes(name) !== Boolean(value),
  ) ||
  ["--ui", "--coverage", "--shard", "--merge"].filter((name) => options.has(name)).length > 1 ||
  (options.has("--shard") && (!shard || shard[0]! > shard[1]!))
) {
  throw new Error(usage);
}
const dryRun = options.has("--dry-run");
const ui = options.has("--ui");
/** A shard and the merged shards are parts of a coverage run: a failure does not stop them. */
const coverage = options.has("--coverage") || Boolean(shard ?? merged);

const root = process.cwd();
const config = loadTestingConfig(root);
const files = scanProjectTests(root).filter(
  (file) => file.layer === "e2e" && !matchIgnoreReason([file.path], config.ignore),
);
let selected = files;
if (ui) {
  const report = analyzeCoverage({
    rootDir: root,
    config,
    manifest: await discoverSurfaceManifest(root),
    testFiles: files,
  });
  if (report.ui.issues.length) throw new Error(report.ui.issues.join("\n"));
  const linked = new Set(report.ui.items.flatMap((item) => item.tests.map((test) => test.file)));
  selected = files.filter((file) => linked.has(file.path));
}
const plan = selected.flatMap((file) =>
  [...new Set(config.requiredModes?.[file.path] ?? ["default"])].map((mode) => ({
    path: file.path,
    mode,
    tests: file.tests.length,
  })),
);
if (!plan.length) throw new Error("No E2E files");
for (const path of Object.keys(config.requiredModes ?? {})) {
  if (!files.some((file) => file.path === path))
    throw new Error("Unknown or excluded mode target: " + path);
}
for (const { mode } of plan) {
  if (!["default", "cache", "recovery", "schedule", "schedule+retained"].includes(mode)) {
    throw new Error("Unsupported E2E mode: " + mode);
  }
}
let batches = planBatches(plan);
if (shard) {
  batches = shardOf(batches, shard[0]!, shard[1]!, parallel);
}

const target = resolve(
  root,
  shard
    ? `.zaytra/e2e-shards/${topology}-${shard[0]}.json`
    : ui
      ? `.zaytra/test-coverage.ui.${topology}.json`
      : reportPathFor(topology),
);
const migration = resolve(root, ".zaytra/migration");
const failures = join(migration, `failures${STAND_SUFFIX}`);

/** The next batch overwrites the logs and the traces. Credentials of the stand are not copied. */
function keepEvidence(number: number, stand: string, results: string) {
  const directory = join(failures, String(number));
  mkdirSync(directory, { recursive: true });
  for (const name of existsSync(stand) ? readdirSync(stand) : []) {
    if (name.endsWith(".log")) {
      cpSync(join(stand, name), join(directory, name));
    }
  }
  if (existsSync(results)) {
    cpSync(results, join(directory, "results"), { recursive: true });
  }
  const output = join(directory, "tests.log");
  console.error(existsSync(output) ? readFileSync(output, "utf8") : "Playwright did not start");
  console.error("Logs and traces: " + directory);
}

async function runBatches(identity: ReturnType<typeof runtimeIdentity>) {
  // Start a new run. Failed or interrupted runs must leave partial evidence only.
  writeMergedRuntimeReport(target, {
    version: 2,
    ...identity,
    runId: randomUUID(),
    generatedAt: new Date().toISOString(),
    topology: topology as "monolith" | "distributed",
    complete: false,
    tests: [],
  });
  rmSync(failures, { recursive: true, force: true });
  const failed: string[] = [];
  mkdirSync(migration, { recursive: true });
  const reports = mkdtempSync(join(migration, "batch-reports-"));
  try {
    await runQueue(batches, parallel, async ({ files: specs, mode }, index, slot) => {
      const id = STAND + slot;
      const suffix = standSuffix(id);
      const stand = join(migration, topology + suffix);
      const results = join(migration, `results${suffix}`);
      const report = join(reports, `${index + 1}.json`);
      const label = `Batch ${index + 1} of ${batches.length} [${mode}] (stand ${id})`;
      console.log(`${label} ${specs.join(" ")}`);
      rmSync(results, { recursive: true, force: true });
      try {
        await new Promise<void>((accept, reject) => {
          const child = spawn(process.execPath, ["e2e/scripts/run.mjs", topology!, ...specs], {
            stdio: "inherit",
            env: {
              ...process.env,
              E2E_STAND: String(id),
              ZAYTRA_PROJECT_ROOT: root,
              ZAYTRA_COVERAGE_REPORT: report,
              E2E_CACHE: mode === "cache" ? "1" : "0",
              E2E_RUNTIME_CONTROL: mode === "recovery" ? "1" : "0",
              E2E_SCHEDULE_CLOCK: mode.startsWith("schedule") ? "1" : "0",
              E2E_RETAINED: mode === "schedule+retained" ? "1" : "0",
              E2E_UPDATE_CONTRACTS: "0",
            },
          });
          child.once("error", reject);
          child.once("close", (code, signal) =>
            code === 0 ? accept() : reject(new Error(`${label} exited with ${code ?? signal}`)),
          );
        });
        if (!existsSync(report)) throw new Error(`${label} produced no report`);
      } catch (error) {
        keepEvidence(index + 1, stand, results);
        if (!coverage) throw error;
        failed.push(`${label}: ${specs.join(" ")} (${String(error)})`);
      }
    });
  } finally {
    // All active children have exited. Only the parent writes the shard's report.
    if (readdirSync(reports).some((name) => name.endsWith(".json"))) {
      const combined = loadRuntimeCoverageReport(reports);
      if (!combined || !sameInputs(identity, combined) || combined.topology !== topology) {
        throw new Error("Missing evidence or changed suite inputs");
      }
      writeMergedRuntimeReport(target, { ...combined, complete: false });
    }
    rmSync(reports, { recursive: true, force: true });
  }
  return failed;
}

const describe = ({ mode, files: specs, cost }: Batch) =>
  [`${topology} ${mode} ~${cost}s`, ...specs.map((spec) => "  " + spec)].join("\n");

if (dryRun) {
  console.log(batches.map(describe).join("\n"));
} else {
  const identity = runtimeIdentity(root);
  const failed = merged ? [] : await runBatches(identity);
  if (failed.length) throw new Error("Failed E2E batches:\n" + failed.join("\n"));
  const report = loadRuntimeCoverageReport(merged ? resolve(root, merged) : target);
  if (
    !report ||
    report.topology !== topology ||
    !sameInputs(identity, report) ||
    !sameInputs(identity, runtimeIdentity(root))
  ) {
    throw new Error("Missing evidence or changed suite inputs");
  }
  if (merged) {
    rmSync(target, { force: true });
    writeMergedRuntimeReport(target, report);
  }
  // UI batches are partial by design. The UI gate checks their required modes and threshold.
  // The missing tests of one shard are in the others, so only the merged report is compared.
  if (ui || shard) {
    console.log("Partial coverage report: " + target);
  } else {
    const missing = missingRuntimeTests(files, report.tests, config);
    // Coverage runs can include optional fixtures that skip themselves. They remain
    // uncovered and never turn a partial suite into a complete one.
    if (missing.length) {
      const absent = coverage
        ? missingRuntimeTests(files, report.tests, config, { includeSkipped: true })
        : missing;
      if (absent.length) throw new Error("Missing tests:\n" + absent.join("\n"));
      console.warn("Partial coverage report. Skipped tests:\n" + missing.join("\n"));
    } else if (report.tests.every(({ status }) => status === "passed" || status === "skipped")) {
      writeMergedRuntimeReport(target, {
        ...report,
        runId: randomUUID(),
        generatedAt: new Date().toISOString(),
        complete: true,
      });
      console.log("Complete coverage report: " + target);
    } else {
      // Only a merged report gets here: the shard with the failed test has already failed.
      console.warn("Partial coverage report. Some tests failed: " + target);
    }
  }
}
