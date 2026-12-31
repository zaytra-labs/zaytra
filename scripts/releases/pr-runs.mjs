// Look up the tests of a merged pull request without starting or waiting for a workflow.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function pages(path) {
  return JSON.parse(
    execFileSync("gh", ["api", "--paginate", "--slurp", path], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
}

export function mergedRuns(repository, commit, workflows, read = pages) {
  const repo = `repos/${repository}`;
  const pulls = read(`${repo}/commits/${commit}/pulls?per_page=100`).flat();
  const matches = pulls.filter(
    (pr) =>
      pr.merged_at &&
      pr.merge_commit_sha === commit &&
      pr.base.ref === "main" &&
      pr.base.repo.full_name === repository,
  );
  if (matches.length !== 1) {
    throw new Error(`Expected one merged pull request for ${commit} on main`);
  }
  const [pr] = matches;
  const head = pr.head.sha;
  // Actions indexes PR runs by branch head. The default checkout uses a different, temporary
  // merge commit. Its SHA is recorded in run-name even after GitHub drops run.pull_requests.
  const prefix = `PR #${pr.number} @ `;
  const candidates = read(`${repo}/actions/runs?event=pull_request&head_sha=${head}&per_page=100`)
    .flatMap((page) => page.workflow_runs)
    .filter(
      (run) =>
        run.event === "pull_request" &&
        run.head_sha === head &&
        run.repository.full_name === repository &&
        run.display_title.startsWith(prefix) &&
        run.created_at <= pr.merged_at,
    )
    .sort((a, b) => b.run_number - a.run_number);

  const commits = new Map();
  function getCommit(sha) {
    if (!commits.has(sha)) {
      commits.set(sha, read(`${repo}/git/commits/${sha}`)[0]);
    }
    return commits.get(sha);
  }

  const runs = new Map();
  for (const workflow of workflows) {
    // Never fall back to an older passing run when the latest attempt is unusable.
    const run = candidates.find(
      (candidate) => candidate.path === `.github/workflows/${workflow}.yml`,
    );
    if (!run || run.status !== "completed" || run.updated_at > pr.merged_at) continue;
    const sha = run.display_title.slice(prefix.length);
    if (!/^[0-9a-f]{40}$/.test(sha)) continue;
    const tested = getCommit(sha);
    if (tested.parents[1]?.sha === head && tested.tree.sha === getCommit(commit).tree.sha) {
      runs.set(workflow, run);
    }
  }
  return { number: pr.number, runs };
}

// Called only for a new publication on public main. A successful workflow can contain skipped jobs.
const requiredJobs = {
  ci: ["Build and test", "Test coverage"],
  specs: ["Validate specs and spec changes"],
  smoke: ["Package and client project"],
};

export function verifyReleaseChecks(repository, commit, lookup = mergedRuns, read = pages) {
  const { number, runs } = lookup(repository, commit, Object.keys(requiredJobs));
  for (const [workflow, names] of Object.entries(requiredJobs)) {
    const run = runs.get(workflow);
    if (run?.conclusion !== "success") {
      throw new Error(
        `PR #${number}: ${workflow} is ${run?.conclusion ?? "missing"} for ${commit}`,
      );
    }
    const jobs = read(
      `repos/${repository}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`,
    ).flatMap((page) => page.jobs);
    for (const name of names) {
      const matches = jobs.filter((job) => job.name === name);
      if (matches.length !== 1 || matches[0].conclusion !== "success") {
        throw new Error(`PR #${number}: expected a successful "${name}" in ${run.html_url}`);
      }
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  verifyReleaseChecks(process.env.GITHUB_REPOSITORY, commit);
}
