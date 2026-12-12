import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, history, validate } from "./history.mjs";
import { cli, parseNote, platform, renderNotes, renderRoot, sections } from "./notes.mjs";
import { bridge, prepare } from "./version.mjs";
import { published, readRegistry, rss, verifyTags } from "./site.mjs";

const both = (v) => ({ [platform]: v, [cli]: v });
const v4 = "0.1.0-beta.4";
const v5 = "0.1.0-beta.5";
const entry = parseNote(
  "shared",
  `---
"zaytra": patch
"@zaytra/cli": patch
---
### Fixed

Preserve <text> & formatting.

### Upgrade notes

Refresh your credentials.`,
);
const old = { ...entry, id: "old" };
const before = { versions: both(v4), recorded: ["old"], notes: [entry, old] };
const after = { ...before, versions: both(v5), recorded: ["old", "shared"] };
const release = prepare(before, after);

test("retained prerelease entries are emitted only once, with upgrade steps first", () => {
  assert.deepEqual(release.entries, [entry]);
  assert.equal(prepare(after, after), undefined);
  assert.equal(renderRoot([release]).split("Refresh your credentials.").length, 2);
  for (const name of [cli, platform]) {
    assert.match(renderNotes(release, name), /^### Upgrade notes/);
  }
});

test("CLI dependency bumps and platform-only releases have separate package notes", () => {
  const onlyCli = { ...entry, packages: [cli] };
  const r = prepare({ ...before, notes: [onlyCli] }, after);
  assert.match(renderNotes(r, platform), /Includes .*@zaytra\/cli/);
  assert.doesNotMatch(renderNotes(r, platform), /credentials/);
  const p = prepare(
    { ...before, notes: [{ ...entry, packages: [platform] }] },
    { ...after, versions: { ...both(v4), zaytra: v5 } },
  );
  assert.deepEqual(p.packages, { zaytra: v5 });
  assert.throws(() => validate({ ...p, entries: [entry] }));
});

test("normal versioning consumes deleted files and pre exit avoids replaying beta entries", () => {
  const stable = { versions: both("0.1.0"), recorded: [], notes: [] };
  const r = prepare(after, stable);
  assert.deepEqual(
    r.entries.map((e) => e.id),
    ["stable-0.1.0"],
  );
  const next = prepare({ ...stable, notes: [entry] }, { ...stable, versions: both("0.1.1") });
  assert.deepEqual(next.entries, [entry]);
});

test("sort beta versions numerically and stable first", () => {
  assert.ok(compare("0.1.0-beta.10", v4) > 0);
  assert.ok(compare("0.1.0", v4) > 0);
  assert.throws(() => compare("0.1.0-rc.1", v4), /Unsupported release version 0.1.0-rc.1/);
});

test("validate categories, empty notes, duplicates and fenced examples", () => {
  for (const text of [
    "### Fixd\nTest",
    "### Added",
    "### Fixed\n### Removed\nText",
    "## Version",
    "~~~js",
  ]) {
    assert.throws(() => sections(text));
  }
  assert.equal(sections("### Fixed\n~~~sh\n### comment\n~~~").length, 1);
  assert.throws(() => validate({ ...release, entries: [entry, entry] }));
  assert.throws(() => validate({ ...release, id: "latest" }));
});

test("bridge one pending release PR using the delta in retained IDs", () => {
  const baseline = [{ id: v4, packages: both(v4), entries: [old] }];
  assert.deepEqual(bridge(baseline, after).entries, [entry]);
  assert.throws(() => bridge(baseline, { ...after, versions: both("0.1.0-beta.6") }));
});

test("the historical SMTP upgrade instruction survives rendering", () => {
  const r = history().find((item) => item.id === v4);
  assert.match(renderNotes(r), /^### Upgrade notes[\s\S]*SMTP connection IDs/);
  assert.doesNotMatch(renderNotes(r, cli), /SMTP connection IDs/);
});

const data = { versions: { [v5]: {} }, "dist-tags": { latest: v5, beta: v5 } };
const registry = { [platform]: data, [cli]: data };
const github = [platform, cli].map((n, i) => ({
  tag_name: n + "@" + v5,
  published_at: "2026-12-11T00:00:0" + i + "Z",
}));
test("missing, partial and draft releases cannot be advertised", () => {
  assert.throws(() => published([release], registry, github.slice(1)), /Missing release/);
  assert.throws(() => published([release], registry, [github[0], { ...github[1], draft: true }]));
  assert.throws(
    () => published([release], { ...registry, zaytra: { versions: {} } }, github),
    /Missing npm/,
  );
  const feed = published([release], registry, github);
  assert.equal(feed[0].publishedAt, "2026-12-11T00:00:01.000Z");
  assert.match(rss(feed), /Upgrade notes/);
  assert.doesNotMatch(rss(feed), /<text>/);
});
test("require the channel tag and only warn about stale latest before stable", () => {
  const warnings = [];
  const warn = (msg) => warnings.push(msg);
  verifyTags(both(v5), registry, warn);
  const stale = { ...data, "dist-tags": { latest: "0.0.4", beta: v5 } };
  verifyTags(both(v5), { ...registry, zaytra: stale }, warn);
  assert.match(warnings[0], /zaytra@latest/);
  verifyTags(
    both(v5),
    {
      ...registry,
      zaytra: { ...stale, versions: { ...data.versions, "0.1.0": {} } },
    },
    warn,
  );
  assert.equal(warnings.length, 1);
  assert.throws(() => verifyTags(both(v4), registry), /zaytra@beta/);
  assert.throws(() => verifyTags(both("0.1.0"), registry), /zaytra@latest/);
});

test("retry registry reads until the version and tag are visible, with a bounded delay", async () => {
  const stale = { ...data, "dist-tags": { beta: v4 } };
  const responses = [{ versions: {} }, stale, data];
  const waits = [];
  const wait = async (delay) => {
    waits.push(delay);
  };
  const request = async () => ({ ok: true, json: async () => responses.shift() ?? stale });
  assert.equal(await readRegistry(platform, [v5], v5, request, wait), data);
  assert.deepEqual(waits, [2000, 4000]);
  waits.length = 0;
  await assert.rejects(readRegistry(platform, [v5], v5, request, wait), /zaytra@beta/);
  assert.deepEqual(waits, [2000, 4000, 8000, 16000, 30000]);
});

test("beta.5 consumes only onboarding and leaves the next bridge available", () => {
  const baseline = history().filter((r) => compare(r.id, v5) <= 0);
  assert.deepEqual(
    baseline[0].entries.map((e) => e.id),
    ["onboarding-package-docs"],
  );
  const notes = baseline.flatMap((r) => r.entries ?? []);
  const current = {
    versions: both("0.1.0-beta.6"),
    notes: [...notes, entry],
    recorded: [...notes.map((e) => e.id), entry.id],
  };
  assert.deepEqual(bridge(baseline, current).entries, [entry]);
});
