import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { globSync } from "glob";
import { PROJECT_LAYER, compositionSpecPath, readFrontmatter } from "./canonical.js";

/**
 * `zaytra specs check-changes`: a change to a file listed in the `implementation` of a spec must
 * change that spec too, and a new service or App must come with its composition spec. A change that
 * does not alter observable behaviour opts out of the first rule explicitly: the `no-spec-change`
 * label in CI, `--allow-unchanged` locally.
 */

export interface ChangeSelection {
  /** Compare `<base>...HEAD`, as CI does for a pull request. */
  readonly base?: string;
  /** Compare the index with `HEAD`, as the pre-commit hook does. */
  readonly staged?: boolean;
}

export interface CheckChangesOptions extends ChangeSelection {
  readonly allowUnchanged?: boolean;
}

export interface SpecChangeViolation {
  /** Spec relative to the project root. */
  readonly spec: string;
  /** Changed `implementation` files of the spec. */
  readonly files: readonly string[];
}

export interface CheckChangesResult {
  readonly changed: readonly string[];
  /** Specs whose implementation changed without them. */
  readonly unchangedSpecs: readonly SpecChangeViolation[];
  /** Changed services and Apps without a composition spec. */
  readonly missingCompositionSpecs: readonly string[];
  /** True when the change passes: no missing composition spec, and stale specs only with the opt-out. */
  readonly passed: boolean;
}

function git(rootDir: string, args: readonly string[]): string[] {
  return execFileSync("git", args, {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/** True when `rootDir` is inside a git work tree. */
export function isGitWorkTree(rootDir: string): boolean {
  try {
    return git(rootDir, ["rev-parse", "--is-inside-work-tree"])[0] === "true";
  } catch {
    return false;
  }
}

/**
 * Changed paths relative to the project root. Without `base` and `staged`, the working tree is
 * compared with `HEAD`, including untracked files.
 */
export function changedFiles(rootDir: string, selection: ChangeSelection = {}): string[] {
  const prefix = git(rootDir, ["rev-parse", "--show-prefix"])[0] ?? "";
  const scope = ["--", "."];
  let paths: string[];
  if (selection.base) {
    paths = git(rootDir, [
      "diff",
      "--name-only",
      "--no-renames",
      `${selection.base}...HEAD`,
      ...scope,
    ]);
  } else if (selection.staged) {
    paths = git(rootDir, ["diff", "--cached", "--name-only", "--no-renames", ...scope]);
  } else {
    const hasHead = (() => {
      try {
        git(rootDir, ["rev-parse", "--verify", "HEAD"]);
        return true;
      } catch {
        return false;
      }
    })();
    paths = [
      ...(hasHead ? git(rootDir, ["diff", "--name-only", "--no-renames", "HEAD", ...scope]) : []),
      ...git(rootDir, ["diff", "--cached", "--name-only", "--no-renames", ...scope]),
      ...git(rootDir, ["ls-files", "--others", "--exclude-standard", "--full-name", ...scope]),
    ];
  }
  // Paths are printed from the repository root; the project may be a subdirectory of it.
  return [
    ...new Set(
      paths.map((path) => (prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path)),
    ),
  ].sort();
}

function implementationOf(content: string): string[] {
  const implementation = readFrontmatter(content)?.implementation;
  return Array.isArray(implementation)
    ? implementation.map((entry) => String(entry).replace(/\/+$/, ""))
    : [];
}

function touches(entry: string, path: string): boolean {
  return path === entry || path.startsWith(`${entry}/`);
}

/**
 * The project tree that a check reads: the working tree, the index (`--staged`) or `HEAD`
 * (`--base`), so the specs are required in the same snapshot as the change. Paths are relative to
 * the project root.
 */
export interface TreeSnapshot {
  readonly files: readonly string[];
  read(path: string): string;
}

export function workingTreeSnapshot(rootDir: string): TreeSnapshot {
  return {
    // Only what the check reads: the specs and the markers of services and Apps.
    files: globSync(
      [`${PROJECT_LAYER.directory}/**/*.md`, "services/*/src/**", "apps/*/app.manifest.ts"],
      { cwd: rootDir, nodir: true, posix: true, ignore: ["**/node_modules/**"] },
    ),
    read: (path) => readFileSync(join(rootDir, path), "utf8"),
  };
}

/** The index (`revision` undefined) or a commit of the repository that contains `rootDir`. */
export function gitSnapshot(rootDir: string, revision?: string): TreeSnapshot {
  const prefix = git(rootDir, ["rev-parse", "--show-prefix"])[0] ?? "";
  const listed = revision
    ? git(rootDir, ["ls-tree", "-r", "--name-only", "--full-name", revision, "--", "."])
    : git(rootDir, ["ls-files", "--cached", "--full-name", "--", "."]);
  return {
    files: listed.map((path) => path.slice(prefix.length)),
    read: (path) =>
      execFileSync("git", ["show", `${revision ?? ""}:${prefix}${path}`], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 64 * 1024 * 1024,
      }),
  };
}

function snapshotOf(rootDir: string, selection: ChangeSelection): TreeSnapshot {
  if (selection.staged) {
    return gitSnapshot(rootDir);
  }
  if (selection.base) {
    return gitSnapshot(rootDir, "HEAD");
  }
  return workingTreeSnapshot(rootDir);
}

/** Evaluates a list of changed paths against a snapshot; separate from git so it can be tested. */
export function evaluateChanges(
  tree: TreeSnapshot | string,
  changed: readonly string[],
  options: { allowUnchanged?: boolean } = {},
): CheckChangesResult {
  const snapshot = typeof tree === "string" ? workingTreeSnapshot(tree) : tree;
  const files = new Set(snapshot.files);
  const changedSet = new Set(changed);
  const unchangedSpecs: SpecChangeViolation[] = [];
  const specPrefix = `${PROJECT_LAYER.directory}/`;
  const specs = snapshot.files
    .filter((path) => path.startsWith(specPrefix) && path.endsWith(".md"))
    .sort();
  for (const spec of specs) {
    if (changedSet.has(spec)) {
      continue;
    }
    const implementation = implementationOf(snapshot.read(spec));
    const touched = changed.filter((path) => implementation.some((entry) => touches(entry, path)));
    if (touched.length > 0) {
      unchangedSpecs.push({ spec, files: touched });
    }
  }

  const missing = new Set<string>();
  for (const path of changed) {
    const [directory, name] = path.split("/");
    if (!name || (directory !== "services" && directory !== "apps")) {
      continue;
    }
    const kind = directory === "services" ? "service" : "app";
    const isUnit =
      kind === "service"
        ? snapshot.files.some((file) => file.startsWith(`services/${name}/src/`))
        : files.has(`apps/${name}/app.manifest.ts`);
    if (isUnit && !files.has(compositionSpecPath(kind, name))) {
      missing.add(`${directory}/${name} needs ${compositionSpecPath(kind, name)}`);
    }
  }

  return {
    changed,
    unchangedSpecs,
    missingCompositionSpecs: [...missing].sort(),
    passed: missing.size === 0 && (unchangedSpecs.length === 0 || Boolean(options.allowUnchanged)),
  };
}

export function checkSpecChanges(rootDir: string, options: CheckChangesOptions = {}) {
  return evaluateChanges(snapshotOf(rootDir, options), changedFiles(rootDir, options), options);
}

/** Human-readable report lines of a result. */
export function describeChanges(result: CheckChangesResult): string[] {
  const lines: string[] = [];
  for (const violation of result.unchangedSpecs) {
    lines.push(
      `${violation.spec} was not changed, but its implementation was: ${violation.files.join(", ")}`,
    );
  }
  for (const entry of result.missingCompositionSpecs) {
    lines.push(`missing composition spec: ${entry}`);
  }
  return lines;
}
