import { parseChangeset, parseReleases, sections } from "./releases/notes.mjs";
// Checks that changes to the published packages come with a Changeset: every change to the sources
// of `zaytra`, `@zaytra/cli` or `@zaytra/auth` needs a patch or minor entry in `.changeset/*.md`
// that names the package and describes the change for its users.
//
// Usage:
//   node scripts/validate-changesets.mjs --mode pr --base <ref>       pull request against <ref>
//   node scripts/validate-changesets.mjs --mode push --from <sha> --to <sha>   push to main
//   node scripts/validate-changesets.mjs [.changeset/<name>.md ...]   only validate the files
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MINIMUM_SUMMARY_LENGTH = 20;
const FORBIDDEN_SUMMARY = /\b(todo|tbd|wip|placeholder)\b/i;
const CHANGESET_FILE = /^\.changeset\/[^/]+\.md$/;
// Files that only `changeset version` writes: a push with them is the merged "Version packages"
// pull request. In pre mode its changesets stay in `.changeset/` and are listed in `pre.json`.
const VERSION_FILE = /^(\.changeset\/pre\.json|packages\/(zaytra|cli|auth)\/CHANGELOG\.md)$/;

/**
 * Files that never reach a package tarball: tests and their fixtures, documentation, lint, format,
 * test and editor configuration. Everything else in the source trees below ends up in the tarball,
 * directly or through the build.
 */
const NOT_PACKED =
  /^admin\/codegen\.ts$|(^|\/)(tests?|__tests__|test-fixtures|docs|eslint-rules|\.vscode)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)((jest|vitest)\.(config|setup)\.[cm]?[jt]s|eslint\.config\.[cm]?js|tsconfig\.lint\.json|\.prettierrc|\.prettierignore|\.gitignore|\.npmignore|\.dockerignore|[^/]+\.md)$/;

/**
 * Sources of the published packages: every file whose content ends up in a package tarball. The
 * packages are versioned independently, so a change needs a changeset for each tarball it changes.
 *
 * - `@zaytra/cli`: `dist/` built from `packages/cli` (`src/`, the build script and config) with the
 *   internal `@zaytra/*` packages it imports bundled in, the `deploy/framework` assets it copies,
 *   `templates/`, `README.md` and `package.json`.
 * - `zaytra`: `dist/` built by `packages/zaytra/scripts` from the services, Apps, internal packages,
 *   DBOS, admin locales, the federation config and the admin shell (including its lockfile, since
 *   the shell bundles its dependencies), plus `tsconfig/`, `README.md` and `package.json`. The
 *   public API reports in `api/` are not packed but describe the packed declarations, so they count
 *   as sources too.
 * - `zaytra` also carries the platform specs in `dist/specs/`: `specs/AGENTS.md`,
 *   `specs/docs/AGENTS.md`, `specs/schema/`, `specs/canonical/` and the documents of `specs/docs/`
 *   with `distribution: public` (public before or after the change).
 * - An internal package that the CLI bundles is in both tarballs and needs both packages.
 * - `@zaytra/auth`: `dist/` built from `packages/auth`, its `README.md` and `package.json`. The admin
 *   shell of `zaytra` bundles it, so a change to its sources needs `zaytra` too.
 * - Either package: the root `LICENSE`, and `packages/zaytra/scripts/release.ts`, which builds and
 *   packs both tarballs.
 *
 * Templates are packed as they are, including Markdown and ignore files. The first matching rule
 * wins; a rule without packages marks files that are not packed. `any` means that a changeset for
 * one of the packages is enough.
 */
const CLI = ["@zaytra/cli"];
const ZAYTRA = ["zaytra"];
const BOTH = [...ZAYTRA, ...CLI];
const AUTH = ["@zaytra/auth"];
const ALL = [...BOTH, ...AUTH];
const CLI_BUNDLED_DIRS = cliBundledPackageDirs();
const PACKAGE_SOURCES = [
  { packages: CLI, pattern: /^packages\/cli\/(templates\/|README\.md$)/ },
  { packages: AUTH, pattern: /^packages\/auth\/README\.md$/ },
  { packages: ZAYTRA, pattern: /^packages\/zaytra\/README\.md$/ },
  { packages: ZAYTRA, pattern: /^packages\/zaytra\/api\/[^/]+\.api\.md$/ },
  { packages: CLI, pattern: /^deploy\/framework\/OBSERVABILITY\.md$/ },
  {
    packages: ZAYTRA,
    pattern: /^specs\/(AGENTS\.md|docs\/AGENTS\.md|schema\/.+|canonical\/.+\.md)$/,
  },
  { packages: ZAYTRA, pattern: { test: (file) => isDeliveredDocument(file) } },
  { packages: [], pattern: NOT_PACKED },
  { packages: ALL, any: true, pattern: /^packages\/zaytra\/scripts\/release\.ts$/ },
  { packages: [], pattern: /^packages\/zaytra\/scripts\/smoke\.ts$/ },
  { packages: CLI, pattern: /^packages\/cli\// },
  { packages: [...ZAYTRA, ...AUTH], pattern: /^packages\/auth\// },
  { packages: CLI, pattern: /^deploy\/framework\// },
  { packages: ZAYTRA, pattern: /^packages\/zaytra\// },
  {
    packages: BOTH,
    pattern: { test: (file) => CLI_BUNDLED_DIRS.some((dir) => file.startsWith(`${dir}/`)) },
  },
  { packages: ZAYTRA, pattern: /^(services|apps|packages|admin|infra\/federation)\// },
  { packages: ALL, any: true, pattern: /^LICENSE$/ },
];

const args = parseArguments(process.argv.slice(2));
const errors = [];

if (args.mode === undefined) {
  const paths = args.paths.length > 0 ? args.paths : findChangesetFiles();
  validateChangesets(paths, new Set());
} else {
  const changedFiles = diff(args);
  const releasedPackages = releasedPackagesOf(changedFiles);
  const changesetFiles = changedFiles.filter((file) => CHANGESET_FILE.test(file));
  // In pre mode released changesets stay in `.changeset/`; editing one releases nothing.
  const released = releasedChangesets();
  const pendingChangesets = changesetFiles.filter(
    (file) => existsSync(file) && !released.has(file.slice(".changeset/".length, -".md".length)),
  );
  console.log(changedFiles.join("\n"));

  if (releasedPackages.size === 0 && changesetFiles.length > 0) {
    fail(
      args.mode === "pr"
        ? "Changeset-only pull requests are not allowed. Include the package source change in the same pull request."
        : "Changeset-only pushes are not allowed to trigger release automation.",
    );
  } else if (releasedPackages.size === 0) {
    console.log("No releasable package changes detected.");
  } else if (args.mode === "push" && changedFiles.some((file) => VERSION_FILE.test(file))) {
    console.log("Version packages commit found.");
  } else if (pendingChangesets.length === 0) {
    fail(
      "Package source, build, and manifest changes require a new changeset. Run yarn changeset and commit the generated .changeset/*.md file.",
    );
  } else if (args.mode === "pr") {
    validateChangesets(pendingChangesets, releasedPackages);
  } else {
    console.log("Changeset found.");
  }
}

if (errors.length > 0) {
  for (const error of errors) {
    const file = error.path ? ` file=${annotationValue(error.path)}` : "";
    console.error(`::error${file}::${annotationValue(error.message)}`);
  }
  process.exit(1);
}

/**
 * A document of `specs/docs/` that `zaytra` delivers: its frontmatter has `distribution: public` in
 * the working tree or before the change, so publishing, editing and withdrawing it all count.
 */
function isDeliveredDocument(file) {
  if (!/^specs\/docs\/.+\.md$/.test(file)) {
    return false;
  }
  const versions = [existsSync(file) ? readFileSync(file, "utf8") : ""];
  const before = args.mode === "pr" ? args.base : args.from;
  if (before) {
    try {
      versions.push(
        execFileSync("git", ["show", `${before}:${file}`], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    } catch {
      // The document is new in this change.
    }
  }
  return versions.some((content) => frontmatterValue(content, "distribution") === "public");
}

/**
 * A top-level scalar of the YAML frontmatter; the key and the value may be quoted, and a trailing
 * comment is ignored. The
 * specs validator accepts `distribution` only as `distribution: public`, so this matches the YAML
 * parser of the package build for every document it delivers.
 */
function frontmatterValue(content, key) {
  const frontmatter = content.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";
  const line = frontmatter.match(new RegExp(`^(["']?)${key}\\1:[ \\t]*(.*)$`, "m"))?.[2];
  if (line === undefined) {
    return undefined;
  }
  const quoted = line.match(/^(["'])(.*)\1\s*(?:#.*)?$/);
  return quoted ? quoted[2] : line.replace(/\s+#.*$/, "").trim();
}

/** IDs of the changesets already released in pre mode (`.changeset/pre.json`). */
function releasedChangesets() {
  const path = ".changeset/pre.json";
  return new Set(existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).changesets : []);
}

function fail(message, path) {
  errors.push({ path, message });
}

function diff({ mode, base, from, to }) {
  const range = mode === "pr" ? [`${base}...HEAD`] : [from, to];
  return execFileSync("git", ["diff", "--name-only", ...range], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.length > 0);
}

/**
 * Changesets the files require: a package name, or `a|b` when a changeset for either package is
 * enough.
 */
function releasedPackagesOf(files) {
  const requirements = new Set();
  for (const file of files) {
    const source = PACKAGE_SOURCES.find(({ pattern }) => pattern.test(file));
    if (!source || source.packages.length === 0) {
      continue;
    }
    if (source.any) {
      requirements.add(source.packages.join("|"));
    } else {
      for (const name of source.packages) {
        requirements.add(name);
      }
    }
  }
  return requirements;
}

/**
 * Directories of the internal `@zaytra/*` packages that the CLI build bundles: the ones
 * `packages/cli/src` imports, and their imports in turn.
 */
function cliBundledPackageDirs() {
  const dirs = new Map();
  for (const parent of ["packages", "packages/dbos", "packages/admin-locales"]) {
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      const manifest = join(parent, entry.name, "package.json");
      if (entry.isDirectory() && existsSync(manifest)) {
        dirs.set(JSON.parse(readFileSync(manifest, "utf8")).name, join(parent, entry.name));
      }
    }
  }
  const bundled = new Set();
  const queue = ["packages/cli"];
  while (queue.length > 0) {
    const dir = queue.shift();
    for (const name of importedPackages(join(dir, "src"))) {
      const target = dirs.get(name);
      if (name !== "@zaytra/cli" && target && !bundled.has(target)) {
        bundled.add(target);
        queue.push(target);
      }
    }
  }
  return [...bundled].sort();
}

function importedPackages(dir) {
  const names = new Set();
  if (!existsSync(dir)) {
    return names;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name)) {
      const source = readFileSync(join(entry.parentPath, entry.name), "utf8");
      for (const match of source.matchAll(/["'](@zaytra\/[a-z0-9-]+)(?:\/[^"']*)?["']/g)) {
        names.add(match[1]);
      }
    }
  }
  return names;
}

function validateChangesets(paths, requiredPackages) {
  const publicPackages = findPublicPackages();
  const released = new Set();

  for (const path of paths) {
    for (const name of validateChangeset(path, readFileSync(path, "utf8"), publicPackages)) {
      released.add(name);
    }
  }

  for (const requirement of requiredPackages) {
    const names = requirement.split("|");
    if (!names.some((name) => released.has(name))) {
      fail(`Changes to ${names.join(" or ")} require a patch or minor entry in a Changeset.`);
    }
  }

  if (errors.length === 0) {
    console.log(
      paths.length > 0 ? "Changeset release notes look good." : "No changeset files to validate.",
    );
  }
}

function validateChangeset(path, contents, publicPackages) {
  const parsed = parseChangeset(contents);
  if (!parsed) {
    fail("Changeset must include frontmatter followed by user-facing release text.", path);
    return [];
  }

  const releases = parseReleases(parsed.frontmatter);
  if (!releases) {
    fail(
      "Changeset frontmatter must contain package names with patch or minor release types.",
      path,
    );
    return [];
  }

  const names = releases.map((release) => release.name);
  if (names.includes("@zaytra/auth") && !names.includes("zaytra")) {
    // The admin shell of `zaytra` bundles `@zaytra/auth`; releases are named by the `zaytra` version.
    fail("A Changeset for @zaytra/auth must also name zaytra.", path);
  }
  for (const release of releases) {
    if (!publicPackages.has(release.name)) {
      fail(`Unknown or private package in Changeset: ${release.name}.`, path);
    }
    if (release.type === "major") {
      fail("Major changesets are not allowed. Use patch or minor.", path);
    }
  }

  try {
    sections(parsed.body);
  } catch (error) {
    fail(error.message, path);
  }
  const summary = parsed.body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (summary.length < MINIMUM_SUMMARY_LENGTH) {
    fail(`Changeset release text must be at least ${MINIMUM_SUMMARY_LENGTH} characters.`, path);
  }
  if (FORBIDDEN_SUMMARY.test(summary)) {
    fail("Changeset release text must be final user-facing content, not a placeholder.", path);
  }

  return releases
    .filter((release) => release.type !== "major" && publicPackages.has(release.name))
    .map((release) => release.name);
}

function findChangesetFiles() {
  return existsSync(".changeset")
    ? readdirSync(".changeset")
        .filter((name) => name.endsWith(".md"))
        .sort()
        .map((name) => `.changeset/${name}`)
    : [];
}

/** Packages that are published: `zaytra` and `@zaytra/cli`; all other workspaces are private. */
function findPublicPackages() {
  return new Set(
    ["packages/zaytra", "packages/cli", "packages/auth"]
      .map((dir) => JSON.parse(readFileSync(`${dir}/package.json`, "utf8")))
      .filter((manifest) => manifest.private !== true)
      .map((manifest) => manifest.name),
  );
}

function annotationValue(value) {
  return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function parseArguments(argv) {
  const parsed = { paths: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (["--mode", "--base", "--from", "--to"].includes(argument)) {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`${argument} requires a value`);
      }
      parsed[argument.slice(2)] = value;
      index += 1;
    } else {
      parsed.paths.push(argument);
    }
  }
  if (parsed.mode === "pr" && !parsed.base) {
    throw new Error("--mode pr requires --base");
  }
  if (parsed.mode === "push" && (!parsed.from || !parsed.to)) {
    throw new Error("--mode push requires --from and --to");
  }
  if (parsed.mode !== undefined && !["pr", "push"].includes(parsed.mode)) {
    throw new Error(`Unknown mode ${parsed.mode}`);
  }
  return parsed;
}
