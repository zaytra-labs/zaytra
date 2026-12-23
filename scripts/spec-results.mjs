// Download reports as data. Only the workflow and CLI checked out from main run after merge.
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergedRuns } from "./releases/pr-runs.mjs";

const workflows = ["ci", "specs"];

export function reports(runs) {
  return workflows.map((workflow) => {
    const run = runs.get(workflow);
    if (!run || !["success", "failure"].includes(run.conclusion)) {
      throw new Error(`No matching pre-merge ${workflow} results. Spec statuses are unchanged.`);
    }
    return { id: run.id, name: `spec-results-${run.run_attempt}` };
  });
}

function main([source, commit, directory]) {
  if (source !== "commit" || !/^[0-9a-f]{40}$/.test(commit) || !directory) {
    throw new Error("Usage: spec-results.mjs commit <sha> <directory>");
  }
  const repository = process.env.GITHUB_REPOSITORY;
  const { number, runs } = mergedRuns(repository, commit, workflows);
  const artifacts = reports(runs);
  for (const { id, name } of artifacts) {
    const target = join(directory, String(id));
    // Missing or expired artifacts fail the download. Never record just one workflow's results.
    execFileSync(
      "gh",
      ["run", "download", String(id), "--repo", repository, "--name", name, "--dir", target],
      { stdio: "inherit" },
    );
    if (!readdirSync(target, { recursive: true }).some((file) => file.endsWith(".json"))) {
      throw new Error(`No JSON reports in ${name} from run ${id}`);
    }
  }
  const ids = artifacts.map(({ id }) => id).join(" ");
  appendFileSync(process.env.GITHUB_OUTPUT, `pr=${number}\nruns=${ids}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
