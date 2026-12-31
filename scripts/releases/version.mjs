import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, globSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  check,
  compare,
  history as loadHistory,
  json,
  packageSection,
  read,
  recorded,
  validate,
  versions,
} from "./history.mjs";
import { cli, dirs, parseNote, platform, renderRoot } from "./notes.mjs";

export function snapshot() {
  const files = readdirSync(".changeset")
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .toSorted();
  return {
    versions: versions(),
    recorded: recorded(),
    notes: files.map((f) => parseNote(f.slice(0, -3), read(".changeset/" + f))),
  };
}

export function prepare(before, after) {
  const packages = Object.fromEntries(
    Object.entries(after.versions).filter(([name, v]) => before.versions[name] !== v),
  );
  if (!Object.keys(packages).length) {
    return;
  }
  const id = packages[platform];
  if (!id || Object.keys(packages).some((n) => compare(packages[n], before.versions[n]) <= 0)) {
    throw new Error("Expected an increasing platform version and exact CLI dependency");
  }
  const remaining = new Set(after.notes.map((e) => e.id));
  const entries = before.notes.filter(
    (e) =>
      !before.recorded.includes(e.id) && (after.recorded.includes(e.id) || !remaining.has(e.id)),
  );
  // On pre exit Changesets removes all retained notes. Already published beta entries
  // stay in their original manifests. Link the stable release to the beta history.
  if (!id.includes("-") && before.versions[platform].includes("-")) {
    entries.push({
      id: "stable-" + id,
      packages: Object.keys(packages),
      sections: [
        {
          category: "Changed",
          text: "This stable release includes the preceding beta changes. See the [release history](https://github.com/zaytra-labs/zaytra/blob/main/CHANGELOG.md) for individual fixes and upgrade instructions.",
        },
      ],
    });
  }
  const release = { schemaVersion: 1, id, generated: true, packages, entries };
  validate(release);
  return release;
}

// A pending version PR may land between the historical import and deployment.
// Only import its retained changesets when the immediately following beta is identifiable.
export function bridge(history, before) {
  const last = history[0];
  const id = before.versions[platform];
  if (last.id === id) {
    return;
  }
  const next = last.id.replace(/-beta\.(\d+)$/, (_, n) => "-beta." + (Number(n) + 1));
  if (id !== next || id === last.id || last.generated) {
    throw new Error(
      "Version history differs from the release branch. Use the public release baseline.",
    );
  }
  const known = new Set(history.flatMap((r) => r.entries?.map((e) => e.id) ?? []));
  const packages = { [platform]: id };
  if (before.versions[cli] !== history.find((r) => r.packages[cli]).packages[cli]) {
    packages[cli] = before.versions[cli];
  }
  const entries = before.notes.filter((e) => before.recorded.includes(e.id) && !known.has(e.id));
  const release = { schemaVersion: 1, id, packages, entries };
  validate(release);
  return release;
}

function privateVersions() {
  const paths = json("package.json").workspaces.map((dir) => dir + "/package.json");
  return Object.fromEntries(
    globSync(paths)
      .map(json)
      .filter((pkg) => pkg.private)
      .map((pkg) => [pkg.name, pkg.version]),
  );
}

function version() {
  check();
  const privateBefore = privateVersions();
  const before = snapshot();
  const previous = bridge(loadHistory(), before);
  execFileSync("yarn", ["changeset", "version"], { stdio: "inherit" });
  assert.deepEqual(
    privateVersions(),
    privateBefore,
    "Changesets changed private workspace versions",
  );
  const release = prepare(before, snapshot());
  if (!release) {
    return;
  }
  for (const item of [previous, release].filter(Boolean)) {
    writeFileSync("releases/" + item.id + ".json", JSON.stringify(item, null, 2) + "\n", {
      flag: "wx",
    });
  }
  for (const name of Object.keys(release.packages)) {
    const path = dirs[name] + "/CHANGELOG.md";
    const title = "# " + name;
    const old = existsSync(path) ? read(path) : title;
    if (old.split("\n")[0] !== title) {
      throw new Error("Unexpected changelog title: " + path);
    }
    writeFileSync(
      path,
      title + "\n\n" + packageSection(release, name) + (old.slice(title.length) || "\n"),
    );
  }
  writeFileSync("CHANGELOG.md", renderRoot(loadHistory()));
  check();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  version();
}
