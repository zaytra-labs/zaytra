import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { checkImport } from "./import.mjs";
import { check, compare, history, json } from "./history.mjs";
import { dirs, parseNote, platform } from "./notes.mjs";
import { bridge, prepare, snapshot } from "./version.mjs";

check();
const current = snapshot();
const [ref] = process.argv.slice(2);
if (ref) {
  verifyDiff(ref);
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" });
}
function verifyDiff(base) {
  const old = (path) => git("show", base + ":" + path);
  const files = git(
    "ls-tree",
    "-r",
    "--name-only",
    base,
    "--",
    ".changeset",
    "releases",
    ...Object.values(dirs).map((dir) => dir + "/package.json"),
  )
    .trim()
    .split("\n");
  const existing = files.filter((path) => path.startsWith("releases/") && path.endsWith(".json"));
  if (!existing.length) {
    return;
  } // First import of the historical releases.
  assert.equal(
    git("diff", "--no-renames", "--diff-filter=MDT", "--name-only", base, "--", "releases/"),
    "",
    "Released manifests are append-only",
  );
  const all = history();
  const added = all.filter((r) => !existing.includes("releases/" + r.id + ".json"));
  const versions = {};
  for (const [name, dir] of Object.entries(dirs)) {
    const path = dir + "/package.json";
    if (files.includes(path)) {
      versions[name] = JSON.parse(old(path)).version;
      continue;
    }
    // A new package enters the public repository before its first version PR.
    const initial = json(".changeset/pre.json").initialVersions[name];
    assert.ok(!all.some((r) => r.packages[name]), "Missing released package on base: " + name);
    assert.ok(
      current.notes.some((n) => !current.recorded.includes(n.id) && n.packages.includes(name)),
      "New package requires a pending changeset: " + name,
    );
    versions[name] = initial;
  }
  if (!added.length) {
    assert.deepEqual(current.versions, versions, "A package version changed without a release");
    return;
  }
  const before = {
    versions,
    recorded: files.includes(".changeset/pre.json")
      ? JSON.parse(old(".changeset/pre.json")).changesets
      : [],
    notes: files
      .filter((f) => /^\.changeset\/[^/]+\.md$/.test(f) && f !== ".changeset/README.md")
      .toSorted()
      .map((f) => parseNote(f.slice(11, -3), old(f))),
  };
  const prior = all.filter((r) => !added.includes(r));
  if (compare(versions[platform], prior[0].id) < 0) {
    return checkImport(prior, added, before, current);
  }
  const expected = prepare(before, current);
  assert.ok(expected, "A manifest requires a version bump");
  const previous = bridge(prior, before);
  assert.deepEqual(
    added,
    [expected, previous].filter(Boolean),
    "Release notes differ from the source changesets",
  );
}
