import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { globSync } from "glob";
import {
  PROJECT_LAYER,
  compositionSpecPath,
  readFrontmatter,
  specScenarioIds,
  type SpecStatus,
} from "./canonical.js";
import {
  RESULT_STATUSES,
  nextStatus,
  readScenarioResults,
  type ScenarioResults,
} from "./statuses.js";

/**
 * `zaytra specs check-changes`: a change to a file listed in the `implementation` of a spec must
 * change that spec too, and a new service or App must come with its composition spec. A commit that
 * keeps the observable behaviour records it instead, with a trailer that names the spec and the
 * reason: `Spec-Unchanged: <spec-id> - <reason>`. A status that states a test result is written by
 * `zaytra specs record-results`; the check accepts it only together with the results.
 */

const TRAILER = "Spec-Unchanged";
// The reason must not be the placeholder that the report prints.
const TRAILER_VALUE = /^([a-z0-9]{4})\s+-\s+([^\s<].*)$/;

export interface ChangeSelection {
  /** Compare `<base>...HEAD`, as CI does for a pull request. */
  readonly base?: string;
  /** Compare the index with `HEAD`, as the commit-msg hook does. */
  readonly staged?: boolean;
}

/** A commit of the change: its files and the reasons of the specs that it leaves as they are. */
export interface ChangeCommit {
  readonly files: readonly string[];
  /** Reasons by spec ID. */
  readonly unchanged: ReadonlyMap<string, string>;
}

export interface CheckChangesOptions extends ChangeSelection {
  readonly structureOnly?: boolean;
  /** File with the message of the commit that is being made; only with `staged`. */
  readonly message?: string;
  /** Directory with the test results that confirm the changed statuses. */
  readonly results?: string;
}

/** A status that no test result confirms. */
export interface StatusViolation {
  readonly spec: string;
  readonly status: string;
}

export interface SpecChangeViolation {
  /** Spec relative to the project root. */
  readonly spec: string;
  readonly id: string;
  /** Changed `implementation` files of the spec. */
  readonly files: readonly string[];
}

export interface CheckChangesResult {
  readonly changed: readonly string[];
  /** Specs whose implementation changed without them and without a recorded reason. */
  readonly unchangedSpecs: readonly SpecChangeViolation[];
  /** Specs that a commit records as unchanged, with its reason. */
  readonly recordedSpecs: readonly { readonly spec: string; readonly reason: string }[];
  /** Changed services and Apps without a composition spec. */
  readonly missingCompositionSpecs: readonly string[];
  /** Changed specs whose new status has no confirming test results. */
  readonly unconfirmedStatuses: readonly StatusViolation[];
  /** True when none of the violations above exists. */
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

/** Git prints paths from the repository root; the project may be a subdirectory of it. */
function projectPath(rootDir: string): (path: string) => string {
  const prefix = git(rootDir, ["rev-parse", "--show-prefix"])[0] ?? "";
  return (path) => (prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path);
}

/**
 * Changed paths relative to the project root. Without `base` and `staged`, the working tree is
 * compared with `HEAD`, including untracked files.
 */
export function changedFiles(rootDir: string, selection: ChangeSelection = {}): string[] {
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
  return [...new Set(paths.map(projectPath(rootDir)))].sort();
}

/** The reasons in the values of the trailer; a value without a spec ID and a reason counts as none. */
function unchangedReasons(values: readonly string[]): Map<string, string> {
  return new Map(
    values.flatMap((value) => {
      const match = TRAILER_VALUE.exec(value.trim());
      return match ? [[match[1]!, match[2]!] as const] : [];
    }),
  );
}

function messageReasons(rootDir: string, message: string): Map<string, string> {
  const name = `${TRAILER}:`.toLowerCase();
  return unchangedReasons(
    git(rootDir, ["interpret-trailers", "--parse", "--no-divider", message])
      .filter((line) => line.toLowerCase().startsWith(name))
      .map((line) => line.slice(name.length)),
  );
}

/** The commits of `<base>..HEAD`, newest first. A merge has no files: its commits have them. */
function commitsSince(rootDir: string, base: string): ChangeCommit[] {
  const commits: { files: string[]; unchanged: Map<string, string> }[] = [];
  const toProjectPath = projectPath(rootDir);
  const lines = git(rootDir, [
    "log",
    "--topo-order",
    "--name-only",
    "--no-renames",
    // One marked line per trailer, so a file name is never read as a reason.
    `--format=commit:%n%(trailers:key=${TRAILER},unfold)`,
    `${base}..HEAD`,
  ]);
  const name = `${TRAILER}:`.toLowerCase();
  for (const line of lines) {
    const commit = commits.at(-1);
    if (line === "commit:" || !commit) {
      commits.push({ files: [], unchanged: new Map() });
    } else if (line.toLowerCase().startsWith(name)) {
      for (const [id, reason] of unchangedReasons([line.slice(name.length)])) {
        commit.unchanged.set(id, reason);
      }
    } else {
      commit.files.push(toProjectPath(line));
    }
  }
  return commits;
}

/** True while a merge is being committed: its changes were checked in their own commits. */
function isMerging(rootDir: string): boolean {
  try {
    return git(rootDir, ["rev-parse", "--quiet", "--verify", "MERGE_HEAD"]).length > 0;
  } catch {
    return false;
  }
}

/**
 * The recorded reason why a changed file leaves the spec as it is. The commit that changed the file
 * last records it, or a later one; an earlier reason does not cover a later change.
 */
function recordedReason(
  commits: readonly ChangeCommit[],
  id: string,
  file: string,
): string | undefined {
  const last = commits.findIndex((commit) => commit.files.includes(file));
  return commits
    .slice(0, last < 0 ? undefined : last + 1)
    .find((commit) => commit.unchanged.has(id))
    ?.unchanged.get(id);
}

function identityOf(content: string): { id: string; implementation: string[] } {
  const frontmatter = readFrontmatter(content);
  const implementation = frontmatter?.implementation;
  return {
    id: String(frontmatter?.id ?? ""),
    implementation: Array.isArray(implementation)
      ? implementation.map((entry) => String(entry).replace(/\/+$/, ""))
      : [],
  };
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

/**
 * Evaluates a list of changed paths and their commits, newest first, against a snapshot; separate
 * from git so it can be tested.
 */
export function evaluateChanges(
  tree: TreeSnapshot | string,
  changed: readonly string[],
  commits: readonly ChangeCommit[] = [],
  unconfirmedStatuses: readonly StatusViolation[] = [],
): CheckChangesResult {
  const snapshot = typeof tree === "string" ? workingTreeSnapshot(tree) : tree;
  const files = new Set(snapshot.files);
  const changedSet = new Set(changed);
  const unchangedSpecs: SpecChangeViolation[] = [];
  const recordedSpecs: { spec: string; reason: string }[] = [];
  const specPrefix = `${PROJECT_LAYER.directory}/`;
  const specs = snapshot.files
    .filter((path) => path.startsWith(specPrefix) && path.endsWith(".md"))
    .sort();
  for (const spec of specs) {
    if (changedSet.has(spec)) {
      continue;
    }
    const { id, implementation } = identityOf(snapshot.read(spec));
    const touched = changed.filter((path) => implementation.some((entry) => touches(entry, path)));
    const reasons = new Set<string>();
    const unrecorded = touched.filter((path) => {
      const reason = recordedReason(commits, id, path);
      if (reason) {
        reasons.add(reason);
      }
      return !reason;
    });
    if (unrecorded.length > 0) {
      unchangedSpecs.push({ spec, id, files: unrecorded });
    } else if (touched.length > 0) {
      recordedSpecs.push({ spec, reason: [...reasons].join("; ") });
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
    recordedSpecs,
    missingCompositionSpecs: [...missing].sort(),
    unconfirmedStatuses,
    passed: missing.size === 0 && unchangedSpecs.length === 0 && unconfirmedStatuses.length === 0,
  };
}

/**
 * Changed specs whose status states a test result that the given results do not lead to. Removing a
 * status claims nothing, and `retired` is a decision, so both stay open to the author.
 */
export function unconfirmedStatuses(
  before: TreeSnapshot,
  after: TreeSnapshot,
  changed: readonly string[],
  results?: ScenarioResults,
): StatusViolation[] {
  const isSpec = (path: string) =>
    path.startsWith(`${PROJECT_LAYER.directory}/`) && path.endsWith(".md");
  const present = new Set(after.files);
  const claimed = changed
    .filter((path) => isSpec(path) && present.has(path))
    .map((spec) => ({ spec, content: after.read(spec) }))
    .map((entry) => ({ ...entry, frontmatter: readFrontmatter(entry.content) }))
    .filter(({ frontmatter }) => RESULT_STATUSES.has(frontmatter?.status));
  if (claimed.length === 0) {
    return [];
  }
  // By ID: a spec keeps its status when its file moves.
  const previous = new Map(
    before.files.filter(isSpec).map((path) => {
      const frontmatter = readFrontmatter(before.read(path));
      return [String(frontmatter?.id), frontmatter?.status as SpecStatus | undefined];
    }),
  );
  return claimed.flatMap(({ spec, content, frontmatter }) => {
    const status = String(frontmatter?.status);
    const from = previous.get(String(frontmatter?.id));
    const confirmed =
      status === from ||
      (results && status === nextStatus(from, specScenarioIds(content), results));
    return confirmed ? [] : [{ spec, status }];
  });
}

/** The tree that a change starts from; empty before the first commit. */
function baseSnapshot(rootDir: string, base?: string): TreeSnapshot {
  let revision = "HEAD";
  try {
    if (base) {
      revision = git(rootDir, ["merge-base", base, "HEAD"])[0]!;
    } else {
      git(rootDir, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    }
  } catch (error) {
    if (base) {
      throw error;
    }
    return { files: [], read: () => "" };
  }
  return gitSnapshot(rootDir, revision);
}

export function checkSpecChanges(rootDir: string, options: CheckChangesOptions = {}) {
  if (options.message && !options.staged) {
    throw new Error("--message needs --staged");
  }
  const changed = options.staged && isMerging(rootDir) ? [] : changedFiles(rootDir, options);
  let commits: ChangeCommit[] = [];
  if (options.base) {
    commits = commitsSince(rootDir, options.base);
  } else if (options.message) {
    commits = [{ files: changed, unchanged: messageReasons(rootDir, options.message) }];
  }
  const snapshot = snapshotOf(rootDir, options);
  if (options.structureOnly) {
    return evaluateChanges(snapshot, changed, commits, []);
  }
  const statuses = unconfirmedStatuses(
    baseSnapshot(rootDir, options.base),
    snapshot,
    changed,
    options.results ? readScenarioResults(rootDir, options.results) : undefined,
  );
  return evaluateChanges(snapshot, changed, commits, statuses);
}

/** The trailers that would record every stale spec of the result; the author writes the reasons. */
export function suggestedTrailers(result: CheckChangesResult): string[] {
  return result.unchangedSpecs.map(({ id }) => `${TRAILER}: ${id} - <why it stays correct>`);
}

/** Human-readable report lines of the violations. */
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
  for (const { spec, status } of result.unconfirmedStatuses) {
    lines.push(
      `${spec} has the status ${status}, which no test results confirm; ` +
        "zaytra specs record-results writes it, remove the status from this change",
    );
  }
  return lines;
}
