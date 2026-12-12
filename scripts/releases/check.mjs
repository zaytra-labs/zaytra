import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { check, history } from "./history.mjs";
import { dirs, parseNote } from "./notes.mjs";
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
  const files = git("ls-tree", "-r", "--name-only", base, "--", ".changeset", "releases")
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
  const versions = Object.fromEntries(
    Object.entries(dirs).map(([name, dir]) => [
      name,
      JSON.parse(old(dir + "/package.json")).version,
    ]),
  );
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
  const expected = prepare(before, current);
  assert.ok(expected, "A manifest requires a version bump");
  const previous = bridge(
    all.filter((r) => !added.includes(r)),
    before,
  );
  assert.deepEqual(
    added,
    [expected, previous].filter(Boolean),
    "Release notes differ from the source changesets",
  );
}
