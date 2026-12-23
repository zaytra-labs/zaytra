import assert from "node:assert/strict";
import { platform } from "./notes.mjs";
import { prepare } from "./version.mjs";

// Package versions can lag behind the release manifests. Replay each subsequent
// beta from the retained notes on the base.
export function checkImport(existing, added, before, current) {
  const versions = { ...before.versions };
  const recorded = new Set();
  for (const release of existing.toReversed()) {
    Object.assign(versions, release.packages);
    for (const entry of release.entries ?? []) recorded.add(entry.id);
  }
  for (const id of before.recorded) assert.ok(recorded.has(id), "Missing historical note: " + id);

  for (const release of added.toReversed()) {
    const previous = versions[platform];
    const next = previous.replace(/-beta\.(\d+)$/, (_, n) => "-beta." + (Number(n) + 1));
    assert.notEqual(next, previous, "Only beta history can be imported");
    assert.equal(release.id, next, "Expected consecutive public betas");
    const start = { ...before, versions: { ...versions }, recorded: [...recorded] };
    for (const entry of release.entries) {
      assert.ok(!recorded.has(entry.id), "Already released: " + entry.id);
      recorded.add(entry.id);
    }
    Object.assign(versions, release.packages);
    const expected = prepare(start, { notes: before.notes, versions, recorded: [...recorded] });
    assert.deepEqual(release, expected, "Imported release differs from its source changesets");
  }
  assert.deepEqual(current.versions, versions, "Package versions must match the imported releases");
  assert.deepEqual(current.recorded.toSorted(), [...recorded].sort(), "Incorrect prerelease state");
}
