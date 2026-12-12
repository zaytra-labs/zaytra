import { existsSync, readFileSync, readdirSync } from "node:fs";
import { categories, cli, dirs, platform, renderNotes, renderRoot } from "./notes.mjs";

export const read = (path) => readFileSync(path, "utf8");
export const json = (path) => JSON.parse(read(path));
export const versions = () =>
  Object.fromEntries(
    Object.entries(dirs).map(([name, dir]) => [name, json(dir + "/package.json").version]),
  );
export const recorded = () =>
  existsSync(".changeset/pre.json") ? json(".changeset/pre.json").changesets : [];
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta\.(0|[1-9]\d*))?$/;
export function compare(a, b) {
  const parts = (v) => {
    const match = versionPattern.exec(v);
    if (!match) {
      throw new Error(`Unsupported release version ${v}. Expected x.y.z or x.y.z-beta.N`);
    }
    return match.slice(1).map((n) => (n === undefined ? Infinity : Number(n)));
  };
  const other = parts(b);
  return (
    parts(a)
      .map((n, i) => n - other[i])
      .find(Boolean) ?? 0
  );
}

export function validate(release) {
  const { schemaVersion, id, packages, entries, archive } = release;
  if (
    schemaVersion !== 1 ||
    packages[platform] !== id ||
    Object.entries(packages).some(
      ([name, v]) => !Object.hasOwn(dirs, name) || typeof v !== "string" || !versionPattern.test(v),
    )
  ) {
    throw new Error("Invalid release: " + id);
  }
  if (archive !== undefined) {
    if (id !== "0.1.0-beta.1" || !archive.startsWith("## " + id + " ")) {
      throw new Error("Invalid archive");
    }
    return;
  }
  if (!entries.length) {
    throw new Error("No entries: " + id);
  }
  const seen = new Set();
  for (const entry of entries) {
    if (
      typeof entry.id !== "string" ||
      !entry.id ||
      seen.has(entry.id) ||
      !entry.packages.length ||
      entry.packages.some((name) => !Object.hasOwn(packages, name)) ||
      !entry.sections.length ||
      entry.sections.some(
        (s) => !categories.includes(s.category) || typeof s.text !== "string" || !s.text.trim(),
      )
    ) {
      throw new Error("Invalid release entry: " + entry.id);
    }
    seen.add(entry.id);
  }
  for (const name of Object.keys(packages)) {
    renderNotes(release, name);
  }
}

export function history() {
  const releases = readdirSync("releases")
    .filter((f) => f.endsWith(".json"))
    .map((file) => {
      const release = json("releases/" + file);
      validate(release);
      if (file !== release.id + ".json") {
        throw new Error("Wrong release filename: " + file);
      }
      return release;
    })
    .toSorted((a, b) => compare(b.id, a.id));
  const cliVersions = releases.map((r) => r.packages[cli]).filter(Boolean);
  if (cliVersions.some((v, i) => i && compare(v, cliVersions[i - 1]) >= 0)) {
    throw new Error("CLI versions out of order");
  }
  return releases;
}

export function packageSection(release, name) {
  return "## " + release.packages[name] + "\n\n" + renderNotes(release, name);
}

export function check() {
  const releases = history();
  if (read("CHANGELOG.md") !== renderRoot(releases)) {
    throw new Error("Stale root CHANGELOG.md");
  }
  for (const [name, dir] of Object.entries(dirs)) {
    const generated = releases.filter((r) => r.generated && r.packages[name]);
    if (!generated.length) {
      continue;
    }
    const prefix =
      ["# " + name, ...generated.map((r) => packageSection(r, name))].join("\n\n") + "\n";
    if (
      !read(dir + "/CHANGELOG.md").startsWith(prefix) ||
      versions()[name] !== generated[0].packages[name]
    ) {
      throw new Error("Stale package changelog or version: " + name);
    }
  }
}
