// Waits until CI, Smoke and Specs of the released commit have finished and requires their success.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

export const REQUIRED_WORKFLOWS = [
  ".github/workflows/ci.yml",
  ".github/workflows/smoke.yml",
  ".github/workflows/specs.yml",
];
const INTERVAL_MS = 30_000;
const ATTEMPTS = 160;

/** State of the required workflows by their latest push run for the commit. */
export function requiredState(runs, required = REQUIRED_WORKFLOWS) {
  const failed = [];
  const pending = [];
  for (const path of required) {
    const [run] = runs
      .filter((item) => item.path === path && item.event === "push")
      .sort((a, b) => b.run_number - a.run_number);
    if (!run || run.status !== "completed") {
      pending.push(path);
    } else if (run.conclusion !== "success") {
      failed.push(`${path}: ${run.conclusion}`);
    }
  }
  return { failed, pending };
}

async function main() {
  const { GITHUB_REPOSITORY: repository, GITHUB_SHA: commit } = process.env;
  if (!repository || !commit) {
    throw new Error("Required checks are read only in GitHub Actions");
  }
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const result = spawnSync(
      "gh",
      ["api", `repos/${repository}/actions/runs?head_sha=${commit}&event=push&per_page=100`],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    if (result.status === 0) {
      const { failed, pending } = requiredState(JSON.parse(result.stdout).workflow_runs);
      if (failed.length) {
        throw new Error(`Required checks did not pass for ${commit}: ${failed.join(", ")}`);
      }
      if (!pending.length) {
        console.log(`Required checks passed for ${commit}`);
        return;
      }
      console.log(`Waiting for ${pending.join(", ")}`);
    } else {
      console.log(`Cannot read the checks yet: ${result.stderr}`);
    }
    await sleep(INTERVAL_MS);
  }
  throw new Error(`Required checks did not finish for ${commit}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
