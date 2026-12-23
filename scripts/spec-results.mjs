// Test results of pushes to main, for `zaytra specs record-results`.
//
//   node scripts/spec-results.mjs commit <sha> <directory>
//     Download the results of the finished CI and Specs runs of a commit of main.
//   node scripts/spec-results.mjs change <base> <directory>
//     Download the results that the commits of a pull request name in `Spec-Results: <run> <run>`.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The workflows whose jobs upload the artifact with the test results. */
export const RESULT_WORKFLOWS = [".github/workflows/ci.yml", ".github/workflows/specs.yml"];
const ARTIFACT = "spec-results";
/** The repository whose main branch supplies the test results. */
const REPOSITORY = "zaytra-labs/zaytra";

/** The latest finished push run of each workflow, or undefined while one is missing. */
export function finishedRuns(runs) {
  const latest = RESULT_WORKFLOWS.map(
    (path) =>
      runs
        .filter((run) => run.path === path && isMainRun(run))
        .sort((a, b) => b.run_number - a.run_number)[0],
  );
  const finished = latest.every(
    (run) => run?.status === "completed" && ["success", "failure"].includes(run.conclusion),
  );
  return finished ? latest : undefined;
}

/** Only a run of the code on main is evidence: a branch could upload any results. */
export function isMainRun(run) {
  return run.event === "push" && run.head_branch === "main";
}

/** Run IDs in the values of the `Spec-Results` trailer. */
export function trailerRuns(values) {
  const ids = values.split(/\s+/).filter(Boolean);
  if (ids.some((id) => !/^\d+$/.test(id))) {
    throw new Error(`Invalid Spec-Results: ${values.trim()}`);
  }
  return [...new Set(ids)];
}

const run = (command, args) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const api = (path) => JSON.parse(run("gh", ["api", `repos/${REPOSITORY}/actions/${path}`]));
const hasResults = ({ id }) =>
  api(`runs/${id}/artifacts?name=${ARTIFACT}`).artifacts.some((artifact) => !artifact.expired);

function download(runs, directory) {
  for (const { id } of runs) {
    const target = join(directory, String(id));
    mkdirSync(target, { recursive: true });
    run("gh", [
      "run",
      "download",
      String(id),
      "--repo",
      REPOSITORY,
      "--name",
      ARTIFACT,
      "--dir",
      target,
    ]);
  }
  appendFileSync(process.env.GITHUB_OUTPUT, `runs=${runs.map(({ id }) => id).join(" ")}\n`);
}

function main([source, reference, directory]) {
  if (source === "commit") {
    const query = `runs?head_sha=${reference}&event=push&per_page=100`;
    const runs = finishedRuns(api(query).workflow_runs);
    // Half of the evidence could mark a spec whose other tests failed.
    if (!runs || !runs.every(hasResults)) {
      console.log(`CI and Specs have no complete results for ${reference} yet`);
      return;
    }
    download(runs, directory);
  } else if (source === "change") {
    const format = "--format=%(trailers:key=Spec-Results,valueonly,unfold)";
    const ids = trailerRuns(run("git", ["log", format, `${reference}..HEAD`]));
    if (ids.length === 0) {
      console.log("No commit names test results");
      return;
    }
    const runs = ids.map((id) => api(`runs/${id}`));
    if (!finishedRuns(runs)) {
      throw new Error("Spec-Results must name a finished CI and Specs run of main");
    }
    download(finishedRuns(runs), directory);
  } else {
    throw new Error("Usage: spec-results.mjs <commit <sha>|change <base>> <directory>");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
