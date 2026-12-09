import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Releases `zaytra` and `@zaytra/cli` under one version: the CLI checks that the project version matches
 * the installed package, `zaytra create` writes both dependencies with the CLI version, and the
 * `zaytra` bin of the `zaytra` package delegates to its `@zaytra/cli` dependency of the same version.
 *
 * - `version <x.y.z>` writes the version to both manifests and to the `@zaytra/cli` dependency of
 *   `zaytra`, and turns the `Unreleased` section
 *   in `CHANGELOG.md` into a version section;
 * - `check` verifies the versions are equal, `zaytra` depends on that `@zaytra/cli` version and `CHANGELOG.md` has a section for the current version; prints the version and
 *   the dist-tag (`beta` for a prerelease, otherwise `latest`).
 */

export const RELEASED_PACKAGES = ["packages/zaytra", "packages/cli"] as const;
const ZAYTRA_PACKAGE = "packages/zaytra";
const CLI_PACKAGE = "@zaytra/cli";
export const CHANGELOG_FILE = "CHANGELOG.md";
const UNRELEASED = "## Unreleased";
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

interface Manifest {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  [key: string]: unknown;
}

function manifestPath(rootDir: string, packageDir: string): string {
  return join(rootDir, packageDir, "package.json");
}

function readManifest(rootDir: string, packageDir: string): Manifest {
  return JSON.parse(readFileSync(manifestPath(rootDir, packageDir), "utf8")) as Manifest;
}

/** The shared version of the packages; different versions are an error. */
export function releaseVersion(rootDir: string): string {
  const manifests = RELEASED_PACKAGES.map((dir) => readManifest(rootDir, dir));
  const versions = new Set(manifests.map((manifest) => manifest.version));
  if (versions.size !== 1) {
    throw new Error(
      `Released packages must share one version: ${manifests.map((m) => `${m.name}@${m.version}`).join(", ")}`,
    );
  }
  const version = manifests[0]!.version;
  const cliRange = readManifest(rootDir, ZAYTRA_PACKAGE).dependencies?.[CLI_PACKAGE];
  if (cliRange !== version) {
    throw new Error(
      `zaytra must depend on ${CLI_PACKAGE}@${version}, found ${cliRange ?? "no dependency"}`,
    );
  }
  return version;
}

/** Text of the `## <version>` (or `## Unreleased`) section without the heading, or `undefined` if there is no such section. */
export function changelogSection(changelog: string, version: string): string | undefined {
  const lines = changelog.split("\n");
  const start = lines.findIndex((line) => new RegExp(`^## ${escape(version)}(?:\\s|$)`).test(line));
  if (start < 0) {
    return undefined;
  }
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim();
}

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function distTag(version: string): "beta" | "latest" {
  return version.includes("-") ? "beta" : "latest";
}

/** Pre-publish check: a single version and a non-empty changelog section. */
export function checkRelease(rootDir: string): { version: string; tag: "beta" | "latest" } {
  const version = releaseVersion(rootDir);
  const changelog = readFileSync(join(rootDir, CHANGELOG_FILE), "utf8");
  if (!changelogSection(changelog, version)) {
    throw new Error(`${CHANGELOG_FILE} has no entries for ${version}`);
  }
  return { version, tag: distTag(version) };
}

/** New version of both packages; `Unreleased` entries become the version section. */
export function setReleaseVersion(rootDir: string, version: string, date: string): void {
  if (!SEMVER.test(version)) {
    throw new Error(`Invalid version "${version}"`);
  }
  const changelogPath = join(rootDir, CHANGELOG_FILE);
  const changelog = readFileSync(changelogPath, "utf8");
  if (changelogSection(changelog, version) !== undefined) {
    throw new Error(`${CHANGELOG_FILE} already has a section for ${version}`);
  }
  const unreleased = changelog.indexOf(`${UNRELEASED}\n`);
  if (unreleased < 0 || !changelogSection(changelog, "Unreleased")) {
    throw new Error(`${CHANGELOG_FILE}: describe the release under "${UNRELEASED}" first`);
  }
  writeFileSync(
    changelogPath,
    changelog.replace(`${UNRELEASED}\n`, `${UNRELEASED}\n\n## ${version} — ${date}\n`),
  );
  for (const dir of RELEASED_PACKAGES) {
    const manifest = readManifest(rootDir, dir);
    manifest.version = version;
    if (dir === ZAYTRA_PACKAGE) {
      manifest.dependencies = { ...manifest.dependencies, [CLI_PACKAGE]: version };
    }
    writeFileSync(manifestPath(rootDir, dir), `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

function main(argv: string[]): void {
  const rootDir = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const [command, value] = argv;
  if (command === "version" && value) {
    setReleaseVersion(rootDir, value, new Date().toISOString().slice(0, 10));
    console.log(`Released packages set to ${value}`);
    return;
  }
  if (command === "check") {
    const { version, tag } = checkRelease(rootDir);
    console.log(`version=${version}`);
    console.log(`tag=${tag}`);
    return;
  }
  throw new Error("Usage: release.ts version <x.y.z> | check");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
