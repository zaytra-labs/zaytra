import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { globSync } from "glob";
import {
  RuntimeCoverageReportSchema,
  type RuntimeCoverageReport,
  type RuntimeTestResult,
  type ScannedTestFile,
  type TestingConfig,
} from "./types.js";
import { matchIgnoreReason } from "./config.js";

export const DEFAULT_RUNTIME_REPORT_PATH = ".zaytra/test-coverage.json";
export function reportPathFor(topology = "local") {
  if (topology === "local") {
    return DEFAULT_RUNTIME_REPORT_PATH;
  }
  if (topology !== "monolith" && topology !== "distributed") {
    throw new Error("Unknown coverage topology: " + topology);
  }
  return ".zaytra/test-coverage." + topology + ".json";
}

// Bind results to the tested inputs, including local edits that share a commit SHA.
export function runtimeIdentity(root: string) {
  let revision = "unversioned";
  try {
    revision = execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    if (existsSync(join(root, ".git", "HEAD"))) {
      revision = "unborn";
    }
  }
  const hash = createHash("sha256");
  const files = globSync(
    [
      "{packages,services,apps,admin,e2e,infra}/**/*.{ts,tsx,mjs,js,graphql,gql,yaml,yml,sql}",
      "specs/{canonical,system}/**/*.md",
      "zaytra*.yml",
      "package.json",
      "yarn.lock",
    ],
    {
      cwd: root,
      nodir: true,
      posix: true,
      ignore: [
        "**/node_modules/**",
        "**/dist/**",
        "**/.next*/**",
        "**/build/**",
        "**/.zaytra/**",
        "**/coverage/**",
      ],
    },
  );
  for (const path of files.toSorted()) {
    hash
      .update(path)
      .update("\0")
      .update(readFileSync(join(root, path)))
      .update("\0");
  }
  return { revision, fingerprint: hash.digest("hex") };
}

export function sameInputs(
  a: ReturnType<typeof runtimeIdentity>,
  b: ReturnType<typeof runtimeIdentity>,
) {
  return a.revision === b.revision && a.fingerprint === b.fingerprint;
}

function parseReportFile(path: string) {
  const result = RuntimeCoverageReportSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!result.success) {
    throw new Error("Invalid runtime coverage report " + path + ": " + result.error.message);
  }
  return result.data;
}

export function mergeRuntimeReports(
  reports: readonly RuntimeCoverageReport[],
): RuntimeCoverageReport {
  const sorted = [...reports].toSorted((a, b) => a.generatedAt.localeCompare(b.generatedAt));
  const latest = sorted.at(-1);
  if (!latest) {
    throw new Error("No runtime coverage reports");
  }
  const files = new Map<string, RuntimeTestResult[]>();
  for (const report of sorted) {
    if (!sameInputs(report, latest) || report.topology !== latest.topology) {
      throw new Error("Cannot merge different coverage revisions or topologies");
    }
    if (report.complete) {
      files.clear();
    }
    const updated = new Set<string>();
    for (const test of report.tests) {
      const file = test.file.replaceAll("\\", "/");
      const key = JSON.stringify([file, test.mode ?? "default"]);
      if (!updated.has(key)) {
        files.set(key, []);
      }
      updated.add(key);
      files.get(key)!.push({ ...test, file });
    }
  }
  return { ...latest, tests: [...files.keys()].toSorted().flatMap((key) => files.get(key)!) };
}

/** Compare a full-run claim against the active declarations, including repeated titles. */
export function missingRuntimeTests(
  files: readonly ScannedTestFile[],
  tests: readonly RuntimeTestResult[],
  config: TestingConfig,
  options: { includeSkipped?: boolean } = {},
): string[] {
  const counts = new Map<string, number>();
  const key = (file: string, mode: string, title: string) => JSON.stringify([file, mode, title]);
  for (const test of tests) {
    if ((!options.includeSkipped && test.status === "skipped") || test.status === "interrupted") {
      continue;
    }
    const id = key(test.file.replaceAll("\\", "/"), test.mode ?? "default", test.title);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const missing: string[] = [];
  for (const file of files) {
    if (file.layer !== "e2e" || matchIgnoreReason([file.path], config.ignore)) {
      continue;
    }
    for (const mode of new Set(config.requiredModes?.[file.path] ?? ["default"])) {
      for (const test of file.tests) {
        const id = key(file.path, mode, test.title);
        const remaining = counts.get(id) ?? 0;
        if (!remaining) {
          missing.push(file.path + " [" + mode + "] " + test.title);
        } else {
          counts.set(id, remaining - 1);
        }
      }
    }
  }
  return missing;
}

export function loadRuntimeCoverageReport(path: string): RuntimeCoverageReport | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  const data = statSync(path).isDirectory()
    ? mergeRuntimeReports(
        readdirSync(path)
          .filter((name) => name.endsWith(".json"))
          .toSorted()
          .map((name) => parseReportFile(join(path, name))),
      )
    : parseReportFile(path);
  if (!data.tests.some((test) => test.status !== "skipped")) {
    throw new Error("Runtime report contains no executed tests: " + path);
  }
  return data;
}

export function writeMergedRuntimeReport(
  path: string,
  incoming: RuntimeCoverageReport,
): RuntimeCoverageReport {
  const current = RuntimeCoverageReportSchema.parse(incoming);
  const previous = existsSync(path) ? parseReportFile(path) : undefined;
  if (previous && previous.topology !== current.topology) {
    throw new Error("Use a separate report per topology");
  }
  const report =
    previous && sameInputs(previous, current) && current.tests.length
      ? mergeRuntimeReports([previous, current])
      : current;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, JSON.stringify(report, null, 2) + "\n", "utf8");
  renameSync(tmp, path);
  return report;
}
