import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { gt } from "semver";

/**
 * Releases `zaytra`, `@zaytra/cli` and `@zaytra/auth`. The packages are versioned independently by Changesets
 * (`yarn version:packages`); `zaytra` depends on the exact `@zaytra/cli` version, so a new CLI version
 * also raises the `zaytra` version, while a change to `zaytra` alone releases only `zaytra`. The
 * `zaytra` bin delegates to that `@zaytra/cli` dependency, and the CLI checks that the installed
 * `zaytra` requires its version. `@zaytra/auth` is the authentication library of customer
 * applications; the admin shell of `zaytra` bundles it, so its changes are released together with a
 * new `zaytra` version.
 *
 * - `check` verifies that `zaytra` depends on the current `@zaytra/cli` version and that the
 *   `CHANGELOG.md` of each package whose version is not on npm yet has a non-empty section for that
 *   version; prints `<name>=<version> <dist-tag>` per such package (`beta` for a prerelease,
 *   otherwise `latest`).
 * - `preflight` packs the built workspaces and checks the dependency tree and SBOM of each archive.
 * - `publish` is the publish command of the release workflow: it publishes the packages whose
 *   version is not on npm yet, `@zaytra/cli` first, and does nothing when all are published. It
 *   checks the release, builds and packs the packages, publishes the new versions under their
 *   dist-tags and creates the missing `<name>@<version>` git tags of released versions (also when
 *   nothing is left to publish); its `New tag:` output for every missing tag or GitHub release tells
 *   the Changesets action what to push and release.
 * - Until a package has a stable version on npm (`0.0.x` does not count), `latest` follows its
 *   newest prerelease too: `npx zaytra create` and `npm install zaytra` resolve `latest`, and an old
 *   beta there hands new projects a build with known defects.
 */

/** Published packages in publishing order: `zaytra` depends on `@zaytra/cli`. */
export const RELEASED_PACKAGES = ["packages/cli", "packages/auth", "packages/zaytra"] as const;
const ZAYTRA_PACKAGE = "packages/zaytra";
const CLI_PACKAGE = "@zaytra/cli";
const AUTH_PACKAGE = "@zaytra/auth";
export const CHANGELOG_FILE = "CHANGELOG.md";

interface Manifest {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  [key: string]: unknown;
}

function readManifest(rootDir: string, packageDir: string): Manifest {
  return JSON.parse(readFileSync(join(rootDir, packageDir, "package.json"), "utf8")) as Manifest;
}

export interface ReleasedPackage {
  readonly dir: string;
  readonly name: string;
  readonly version: string;
  readonly tag: "beta" | "latest";
}

/** The released packages with their versions; `zaytra` must depend on the current CLI version. */
export function releasedPackages(rootDir: string): ReleasedPackage[] {
  const packages = RELEASED_PACKAGES.map((dir) => {
    const { name, version } = readManifest(rootDir, dir);
    return { dir, name, version, tag: distTag(version) };
  });
  const cliVersion = packages.find((pkg) => pkg.name === CLI_PACKAGE)!.version;
  const cliRange = readManifest(rootDir, ZAYTRA_PACKAGE).dependencies?.[CLI_PACKAGE];
  if (cliRange !== cliVersion) {
    throw new Error(
      `zaytra must depend on ${CLI_PACKAGE}@${cliVersion}, found ${cliRange ?? "no dependency"}`,
    );
  }
  return packages;
}

/** Text of the `## <version>` section without the heading, or `undefined` if there is no such section. */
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

/**
 * Whether `latest` must also point to a newly published prerelease: npm always keeps a `latest` tag,
 * and while no stable version exists it would otherwise stay on an old prerelease. `0.0.x` versions
 * predate the Changesets releases and do not count as stable.
 */
export function prereleaseIsLatest(version: string, publishedVersions: readonly string[]): boolean {
  const stable = (published: string) => !published.includes("-") && !published.startsWith("0.0.");
  return distTag(version) === "beta" && !publishedVersions.some(stable);
}

/** Pre-publish check of the given packages (all by default): a changelog section for each version. */
export function checkRelease(rootDir: string, names?: readonly string[]): ReleasedPackage[] {
  const packages = releasedPackages(rootDir).filter((pkg) => !names || names.includes(pkg.name));
  for (const { dir, version } of packages) {
    const path = join(rootDir, dir, CHANGELOG_FILE);
    const changelog = existsSync(path) ? readFileSync(path, "utf8") : "";
    if (!changelogSection(changelog, version)) {
      throw new Error(`${dir}/${CHANGELOG_FILE} has no entries for ${version}`);
    }
  }
  return packages;
}

function run(rootDir: string, command: string, args: string[]): void {
  console.log(`$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd: rootDir, stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
  }
}

function isPublished(rootDir: string, name: string, version: string): boolean {
  const result = spawnSync(
    "npm",
    ["view", `${name}@${version}`, "version", "--json", "--prefer-online"],
    {
      cwd: rootDir,
      encoding: "utf8",
    },
  );
  if (result.status === 0) {
    return JSON.parse(result.stdout.trim() || "null") === version;
  }
  if (/\bE404\b/.test(result.stdout + result.stderr)) {
    return false;
  }
  throw new Error(`Cannot verify ${name}@${version}: ${result.stderr || result.error}`);
}

function publishedVersions(rootDir: string, name: string): string[] {
  const result = spawnSync("npm", ["view", name, "versions", "--json"], {
    cwd: rootDir,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`Cannot read the published versions of ${name}: ${result.stderr}`);
  }
  const versions = JSON.parse(result.stdout || "[]") as string | string[];
  return Array.isArray(versions) ? versions : [versions];
}

/**
 * Moves `latest` to a prerelease of a package without stable versions. Trusted publishing (OIDC)
 * authorises `npm publish` only, so without an npm token the tag cannot be moved: the job then
 * reports the command to run instead of failing after the packages are already published.
 */
function tagPrereleaseLatest(rootDir: string, name: string, version: string): void {
  const versions = publishedVersions(rootDir, name);
  if (!prereleaseIsLatest(version, versions) || versions.some((v) => gt(v, version))) {
    return;
  }
  const latest = spawnSync("npm", ["view", name, "dist-tags.latest", "--json"], {
    cwd: rootDir,
    encoding: "utf8",
  });
  if (latest.status !== 0) {
    throw new Error("Cannot verify latest for " + name);
  }
  if (JSON.parse(latest.stdout || "null") === version) {
    return;
  }
  const args = ["dist-tag", "add", `${name}@${version}`, "latest"];
  console.log(`$ npm ${args.join(" ")}`);
  const result = spawnSync("npm", args, { cwd: rootDir, stdio: "inherit" });
  if (result.status !== 0) {
    console.log(
      `::warning title=latest dist-tag not moved::Run \`npm ${args.join(" ")}\`: no stable ${name} version exists, so latest must follow the newest prerelease.`,
    );
  }
}

function unpublishedPackages(rootDir: string): ReleasedPackage[] {
  return releasedPackages(rootDir).filter(
    ({ name, version }) => !isPublished(rootDir, name, version),
  );
}

export interface ReleaseTag {
  readonly tag: string;
  /** The git tag does not exist yet and is created; otherwise only its GitHub release is missing. */
  readonly create: boolean;
}

/**
 * Releases to finish: the current version of a package that is on npm and has a changelog section
 * (versions released before Changesets have none), whose `<name>@<version>` git tag or GitHub
 * release is missing.
 */
export function unfinishedReleases(
  rootDir: string,
  exists: { tag: (tag: string) => boolean; release: (tag: string) => boolean },
): ReleaseTag[] {
  return releasedPackages(rootDir)
    .filter(({ dir, version }) => {
      const path = join(rootDir, dir, CHANGELOG_FILE);
      return (
        existsSync(path) && changelogSection(readFileSync(path, "utf8"), version) !== undefined
      );
    })
    .map(({ name, version }) => `${name}@${version}`)
    .flatMap((tag): ReleaseTag[] => {
      if (!exists.tag(tag)) {
        return [{ tag, create: true }];
      }
      return exists.release(tag) ? [] : [{ tag, create: false }];
    });
}

function hasGitTag(rootDir: string, tag: string): boolean {
  return (
    spawnSync("git", ["rev-parse", "--quiet", "--verify", `refs/tags/${tag}`], { cwd: rootDir })
      .status === 0
  );
}

/** Whether the GitHub release of the tag exists; outside GitHub Actions releases are not checked. */
function hasGitHubRelease(rootDir: string, tag: string): boolean {
  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository) {
    return true;
  }
  const result = spawnSync(
    "gh",
    ["api", `repos/${repository}/releases/tags/${encodeURIComponent(tag)}`, "--silent"],
    { cwd: rootDir, encoding: "utf8" },
  );
  if (result.status === 0) {
    return true;
  }
  if (/HTTP 404/.test(`${result.stderr}${result.stdout}`)) {
    return false;
  }
  throw new Error(`Cannot check the GitHub release ${tag}: ${result.stderr || result.error}`);
}

/**
 * Finishes the releases of the published versions: creates missing tags and reports every tag
 * whose tag or GitHub release is missing in a `New tag:` line. The Changesets action reads these
 * lines, pushes the tags and creates the GitHub releases. Tags and releases are checked apart from
 * publishing, so a rerun after an interrupted job still finishes versions that are already on npm.
 */
function tagReleases(rootDir: string): void {
  const unfinished = unfinishedReleases(rootDir, {
    tag: (tag) => hasGitTag(rootDir, tag),
    release: (tag) => hasGitHubRelease(rootDir, tag),
  });
  for (const { tag, create } of unfinished) {
    if (create) {
      run(rootDir, "git", ["tag", "--annotate", tag, "--message", tag]);
    }
    console.log(`New tag: ${tag}`);
  }
}

export function assertPublishContext(env: NodeJS.ProcessEnv): void {
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REPOSITORY !== "zaytra-labs/zaytra" ||
    env.GITHUB_REF !== "refs/heads/main" ||
    env.GITHUB_WORKFLOW_REF !==
      "zaytra-labs/zaytra/.github/workflows/release.yml@refs/heads/main" ||
    !["push", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME ?? "")
  ) {
    throw new Error("Publishing requires the public release workflow on main");
  }
}

export async function waitForPublishedVersion(
  tag: string,
  visible: () => boolean,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<void> {
  for (const delay of [2000, 4000, 8000, 16000, 30000]) {
    if (visible()) {
      return;
    }
    console.log(`Waiting for npm to serve ${tag} (${delay} ms)`);
    await wait(delay);
  }
  if (!visible()) {
    throw new Error("Missing npm version: " + tag);
  }
}

async function finishRelease(rootDir: string): Promise<void> {
  for (const { name, version } of releasedPackages(rootDir)) {
    await waitForPublishedVersion(`${name}@${version}`, () => isPublished(rootDir, name, version));
    tagPrereleaseLatest(rootDir, name, version);
  }
  tagReleases(rootDir);
}

/** Include the candidate CLI only when the platform cannot resolve it from npm yet. */
export function candidateArchives(packDir: string, candidates: readonly ReleasedPackage[]) {
  const tarballs: Record<string, string> = {
    zaytra: "zaytra.tgz",
    [CLI_PACKAGE]: "zaytra-cli.tgz",
    [AUTH_PACKAGE]: "zaytra-auth.tgz",
  };
  const hasCli = candidates.some(({ name }) => name === CLI_PACKAGE);
  return candidates.map(({ dir, name, tag }) => ({
    dir,
    tag,
    archive: join(packDir, tarballs[name]!),
    dependencies: name === "zaytra" && hasCli ? [join(packDir, tarballs[CLI_PACKAGE]!)] : [],
  }));
}

interface PackReport {
  name: string;
  version: string;
  files: { path: string }[];
}

/** A manifest alone resolves successfully even if the build outputs were left out of the archive. */
export function checkArchive(manifest: Manifest, report: PackReport): void {
  if (report.name !== manifest.name || report.version !== manifest.version) {
    throw new Error(
      `Expected ${manifest.name}@${manifest.version}, got ${report.name}@${report.version}`,
    );
  }
  const files = new Set(report.files.map(({ path }) => path));
  function checkTarget(target: unknown): void {
    if (typeof target === "string" && !files.has(target.replace(/^\.\//, ""))) {
      throw new Error(`${manifest.name} archive is missing ${target}. Build the package first.`);
    }
    if (target && typeof target === "object") {
      Object.values(target).forEach(checkTarget);
    }
  }
  checkTarget(manifest.bin);
  checkTarget(manifest.main);
  checkTarget(manifest.exports);
  if (manifest.name === "zaytra") {
    checkTarget(["dist/platform.json", "dist/admin-shell/server.js"]);
  }
}

function packAndCheck(rootDir: string, packDir: string, candidates: readonly ReleasedPackage[]) {
  run(rootDir, "npm", ["pack", `./${ZAYTRA_PACKAGE}`, "--pack-destination", packDir]);
  const zaytraTarball = readdirSync(packDir).find((file) => /^zaytra-\d.*\.tgz$/.test(file));
  if (!zaytraTarball) {
    throw new Error(`npm pack wrote no zaytra tarball to ${packDir}`);
  }
  renameSync(join(packDir, zaytraTarball), join(packDir, "zaytra.tgz"));
  // yarn pack replaces `workspace:` ranges with the package versions.
  run(rootDir, "yarn", [
    "workspace",
    CLI_PACKAGE,
    "pack",
    "--out",
    join(packDir, "zaytra-cli.tgz"),
  ]);
  run(rootDir, "yarn", [
    "workspace",
    AUTH_PACKAGE,
    "pack",
    "--out",
    join(packDir, "zaytra-auth.tgz"),
  ]);

  const archives = candidateArchives(packDir, candidates);
  // Complete every check before handing the first archive to npm publish.
  for (const { dir, archive, dependencies } of archives) {
    const report = execFileSync(
      "npm",
      ["pack", "--dry-run", "--ignore-scripts", "--json", archive],
      {
        cwd: rootDir,
        encoding: "utf8",
      },
    );
    const manifest = readManifest(rootDir, dir);
    checkArchive(manifest, JSON.parse(report)[0]);
    run(rootDir, process.execPath, [
      "scripts/releases/sbom.mjs",
      manifest.name,
      archive,
      ...dependencies,
    ]);
  }
  return archives;
}

/** Builds, packs and publishes the packages whose version is not on npm yet, then tags them. */
export async function publishRelease(rootDir: string): Promise<void> {
  assertPublishContext(process.env);
  const unpublished = unpublishedPackages(rootDir);
  if (unpublished.length === 0) {
    console.log("zaytra, @zaytra/cli and @zaytra/auth are already published");
    return finishRelease(rootDir);
  }
  checkRelease(
    rootDir,
    unpublished.map(({ name }) => name),
  );

  run(rootDir, process.execPath, ["scripts/releases/pr-runs.mjs"]);
  run(rootDir, "yarn", ["zaytra", "build", "--no-typecheck", "--no-prettier", "--no-eslint"]);
  run(rootDir, "yarn", ["workspace", "zaytra", "build"]);
  run(rootDir, "yarn", ["workspace", CLI_PACKAGE, "build"]);
  run(rootDir, "yarn", ["workspace", AUTH_PACKAGE, "build"]);

  const packDir = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), "zaytra-pack-"));
  try {
    const archives = packAndCheck(rootDir, packDir, unpublished);
    for (const { archive, tag } of archives) {
      run(rootDir, "npm", ["publish", archive, "--tag", tag, "--access", "public"]);
    }
  } finally {
    rmSync(packDir, { recursive: true, force: true });
  }
  await finishRelease(rootDir);
}

async function main(argv: string[]): Promise<void> {
  const rootDir = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const [command] = argv;
  if (command === "check") {
    const names = unpublishedPackages(rootDir).map(({ name }) => name);
    for (const { name, version, tag } of checkRelease(rootDir, names)) {
      console.log(`${name}=${version} ${tag}`);
    }
    return;
  }
  if (command === "preflight") {
    const packDir = mkdtempSync(join(tmpdir(), "zaytra-pack-"));
    try {
      packAndCheck(rootDir, packDir, releasedPackages(rootDir));
    } finally {
      rmSync(packDir, { recursive: true, force: true });
    }
    return;
  }
  if (command === "publish") {
    await publishRelease(rootDir);
    return;
  }
  throw new Error("Usage: release.ts check | preflight | publish");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
