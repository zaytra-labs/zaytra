import assert from "node:assert/strict";
import { platform } from "./notes.mjs";
import { prepare } from "./version.mjs";

// A public beta may contain fixes absent from the mirror's base. They must already have been
// committed as changesets before the import and must still be retained throughout the prerelease cycle.
export function checkFinalBeta(existing, release, before, current, source) {
  const notes = current.notes.filter(
    (note) => current.recorded.includes(note.id) && !before.recorded.includes(note.id),
  );
  for (const note of notes) {
    assert.deepEqual(note, source(note.id), "Changed prerelease note: " + note.id);
  }
  checkImport(existing, [release], { ...before, notes }, current);
}

// A mirror can have historical manifests but still carry the initial package
// versions. Replay each subsequent beta from the retained notes on the base.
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
