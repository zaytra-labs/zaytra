// Release evidence: connects a published package with its source, review and checks.
//
//   node scripts/releases/evidence.mjs <output directory>
//
// Runs in the public release workflow after every publish step, also when nothing was published. It
// completes the GitHub release of each current package version that has no evidence or no SBOM, so a
// rerun or a manual dispatch repairs an interrupted run. Complete releases are not changed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mergedRuns } from "./pr-runs.mjs";
import { sbom } from "./sbom.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const PACKAGES = ["packages/cli", "packages/auth", "packages/zaytra"];
/** Jobs of the release workflow. They describe the publication, not the quality of the commit. */
export const RELEASE_JOBS = ["Version or publish packages"];

/** Files of a package version in its GitHub release. */
export function evidenceFiles(tag) {
  const base = tag.replace(/^@/, "").replace(/[/@]/g, "-");
  return { evidence: `${base}.release-evidence.json`, sbom: `${base}.cdx.json` };
}

/**
 * Releases that still need evidence. A version without a tag was published by hand before its first
 * release here, so there is no release to complete.
 */
export function incompleteReleases(tags, { commitOf, assetsOf }) {
  return tags.flatMap((tag) => {
    const commit = commitOf(tag);
    if (!commit) {
      console.log(`${tag} has no Git tag, so it has no release to complete`);
      return [];
    }
    const assets = new Set(assetsOf(tag));
    const complete = Object.values(evidenceFiles(tag)).every((file) => assets.has(file));
    return complete ? [] : [{ tag, commit }];
  });
}

/** Numbers from `Internal-PR: 130` trailers. The private repository is not named in public. */
export function internalPullRequests(messages) {
  const numbers = messages.flatMap((message) =>
    [...message.matchAll(/^Internal-PR:\s*#?(\d+)\s*$/gim)].map(([, number]) => Number(number)),
  );
  return [...new Set(numbers)].sort((a, b) => a - b);
}

/** Latest result of every check of the commit, without the release workflow itself. */
export function checkResults(runs) {
  const latest = new Map();
  for (const run of runs) {
    if (RELEASE_JOBS.includes(run.name)) {
      continue;
    }
    const known = latest.get(run.name);
    if (!known || known.started_at < run.started_at) {
      latest.set(run.name, run);
    }
  }
  return [...latest.values()]
    .map(({ name, status, conclusion, html_url: url }) => ({ name, status, conclusion, url }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Problems a reviewer must resolve. They do not undo a completed publication. */
export function evidenceGaps({ internalPullRequests: reviews, checks, packages }) {
  const gaps = [];
  if (!reviews.length) {
    gaps.push("no Internal-PR trailer since the previous release");
  }
  if (!checks.length) {
    gaps.push("no check results for the commit");
  }
  for (const { name, conclusion } of checks) {
    if (!["success", "skipped", "neutral"].includes(conclusion)) {
      gaps.push(`check ${name}: ${conclusion ?? "not finished"}`);
    }
  }
  for (const { name, version, provenance } of packages) {
    if (!provenance) {
      gaps.push(`${name}@${version} has no npm provenance`);
    }
  }
  return gaps;
}

function output(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`${command} ${args[0]} failed: ${result.stderr || result.error}`);
  }
  return result.stdout;
}

function commitOf(tag) {
  const args = ["rev-parse", "--quiet", "--verify", `refs/tags/${tag}^{commit}`];
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.error || result.stderr) {
    throw new Error(`Cannot read the tag ${tag}: ${result.stderr || result.error}`);
  }
  return result.status === 0 ? result.stdout.trim() : null;
}

function previousTag(tag) {
  const name = tag.slice(0, tag.lastIndexOf("@"));
  const tags = output("git", ["tag", "--list", `${name}@*`, "--sort=-creatordate"]).split("\n");
  return tags.find((other) => other && other !== tag);
}

export function checksOf(repository, commit, lookup = mergedRuns) {
  const required = ["ci", "smoke", "specs"];
  try {
    const { runs } = lookup(repository, commit, [...required, "security"]);
    for (const workflow of required) {
      if (!runs.has(workflow)) {
        console.warn(`::warning::No matching pre-merge ${workflow} result for ${commit}`);
      }
    }
    return checkResults([...runs.values()]);
  } catch (error) {
    console.warn(`::warning::Cannot read pull request checks for ${commit}: ${error.message}`);
    return [];
  }
}

function main(directory) {
  const { GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: runId } = process.env;
  if (!directory || !repository || !runId) {
    throw new Error("Release evidence needs an output directory and the release workflow");
  }
  mkdirSync(directory, { recursive: true });
  const tags = PACKAGES.map((packageDirectory) => {
    const manifest = readFileSync(join(root, packageDirectory, "package.json"), "utf8");
    const { name, version } = JSON.parse(manifest);
    return `${name}@${version}`;
  });
  const incomplete = incompleteReleases(tags, {
    commitOf,
    assetsOf: (tag) =>
      JSON.parse(output("gh", ["release", "view", tag, "--json", "assets", "--repo", repository]))
        .assets.filter(({ state }) => state === "uploaded")
        .map(({ name }) => name),
  });
  const gaps = [];
  for (const { tag, commit } of incomplete) {
    const separator = tag.lastIndexOf("@");
    const [name, version] = [tag.slice(0, separator), tag.slice(separator + 1)];
    const dist = JSON.parse(output("npm", ["view", tag, "dist", "--json", "--prefer-online"]));
    const previous = previousTag(tag);
    const range = previous ? `${previous}..${commit}` : commit;
    const messages = output("git", ["log", "--format=%B%x00", range]).split("\0");
    const bill = sbom([tag]);
    const evidence = {
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      repository,
      commit,
      previousRelease: previous ?? null,
      // A repaired release names the run that wrote the evidence. The provenance names the publisher.
      recordedBy: `https://github.com/${repository}/actions/runs/${runId}`,
      internalPullRequests: internalPullRequests(messages),
      checks: checksOf(repository, commit),
      packages: [
        {
          name,
          version,
          integrity: dist.integrity,
          tarball: dist.tarball,
          provenance: dist.attestations?.url ?? null,
          sbomSha256: createHash("sha256").update(bill).digest("hex"),
        },
      ],
    };
    gaps.push(...evidenceGaps(evidence).map((gap) => `${tag}: ${gap}`));
    const names = evidenceFiles(tag);
    const files = [
      [join(directory, names.evidence), `${JSON.stringify(evidence, null, 2)}\n`],
      [join(directory, names.sbom), bill],
    ];
    for (const [file, contents] of files) {
      writeFileSync(file, contents);
    }
    const paths = files.map(([file]) => file);
    output("gh", ["release", "upload", tag, ...paths, "--clobber", "--repo", repository]);
  }
  for (const gap of gaps) {
    console.log(`::warning title=Release evidence is incomplete::${gap}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv[2] && resolve(process.argv[2]));
}
