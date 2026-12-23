import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { globSync } from "glob";
import { z } from "zod";
import { UnitReportSchema } from "../testing/unit-results.js";
import { RuntimeCoverageReportSchema } from "../testing/types.js";
import {
  PROJECT_LAYER,
  loadCanonicalSpecs,
  projectTestLinks,
  specScenarioIds,
  type SpecStatus,
} from "./canonical.js";
import { collectTestLinks } from "./test-links.js";

/**
 * The status of a spec follows from the results of a test run: `zaytra specs record-results` writes
 * it, and `zaytra specs check-changes` refuses a status that the results do not confirm.
 */

/** Statuses that state a test result. `retired` is a decision of the authors. */
export const RESULT_STATUSES: ReadonlySet<unknown> = new Set(["verified", "failed", "degraded"]);

export interface ScenarioResults {
  readonly passed: ReadonlySet<string>;
  readonly failed: ReadonlySet<string>;
  /** A part of the tests did not run, so a pass does not prove the whole spec. */
  readonly incomplete: boolean;
}

/** Written next to the results by a CI job that stopped before its last test. */
const IncompleteSchema = z.object({ incomplete: z.literal(true) });

const ReportSchema = z.union([UnitReportSchema, RuntimeCoverageReportSchema, IncompleteSchema]);

const SCENARIO_LINK = /(?<!zaytra:)\bSC-[a-z0-9]{4}\b/g;

/** Read every `*.json` report of a directory. A skipped test is no result. */
export function readScenarioResults(rootDir: string, directory: string): ScenarioResults {
  const passed = new Set<string>();
  const failed = new Set<string>();
  let incomplete = false;
  const paths = globSync("**/*.json", { cwd: directory, absolute: true, nodir: true, dot: true });
  if (paths.length === 0) {
    throw new Error(`no test results in ${directory}`);
  }
  const add = (ids: Iterable<string>, status: string) => {
    let target: Set<string> | undefined;
    if (status === "passed") {
      target = passed;
    } else if (status === "failed" || status === "timedOut") {
      target = failed;
    }
    for (const id of ids) {
      target?.add(id);
    }
  };
  for (const path of paths.sort()) {
    const parsed = ReportSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
    if (!parsed.success) {
      throw new Error(`unknown test report ${path}`);
    }
    const report = parsed.data;
    if ("incomplete" in report) {
      incomplete = true;
    } else if ("tests" in report) {
      for (const test of report.tests) {
        add(test.scenarios, test.status);
      }
    } else {
      for (const file of report.testResults) {
        for (const test of file.assertionResults) {
          add(test.title.match(SCENARIO_LINK) ?? [], test.status);
        }
        // The file did not load, so none of its tests reported anything.
        if (file.status === "failed" && file.assertionResults.length === 0) {
          const source = resolve(rootDir, file.name);
          if (!existsSync(source)) {
            throw new Error(`${path}: test file ${file.name} does not exist`);
          }
          collectTestLinks(source, failed);
        }
      }
    }
  }
  return { passed, failed, incomplete };
}

/**
 * The status after a run. Without a result for every scenario the current one stays: a missing or
 * skipped test proves neither a pass nor a failure.
 */
export function nextStatus(
  current: SpecStatus | undefined,
  scenarioIds: readonly string[],
  results: ScenarioResults,
): SpecStatus | undefined {
  if (current === "retired" || scenarioIds.length === 0) {
    return current;
  }
  if (scenarioIds.some((id) => results.failed.has(id))) {
    return current === "verified" || current === "degraded" ? "degraded" : "failed";
  }
  if (!results.incomplete && scenarioIds.every((id) => results.passed.has(id))) {
    return "verified";
  }
  return current;
}

/** Set the status in the frontmatter, after the title when the spec has none. */
export function withStatus(content: string, status: SpecStatus): string {
  const end = content.indexOf("\n---", 3);
  const frontmatter = content.slice(0, end);
  const line = `status: ${status}`;
  const updated = /^status:.*$/m.test(frontmatter)
    ? frontmatter.replace(/^status:.*$/m, line)
    : frontmatter.replace(/^title:.*(?:\n[ \t]+.*)*/m, (title) => `${title}\n${line}`);
  return updated + content.slice(end);
}

export interface RecordedStatus {
  readonly spec: string;
  readonly from?: SpecStatus;
  readonly to: SpecStatus;
}

/** Write the statuses that the results in `directory` establish for the specs of the project. */
export function recordResults(rootDir: string, directory: string): RecordedStatus[] {
  const { passed, failed, incomplete } = readScenarioResults(rootDir, directory);
  // `verified` needs a link that validation can find, not only a title computed at run time.
  const links = projectTestLinks(rootDir);
  const results = {
    passed: new Set([...passed].filter((id) => links.has(id))),
    failed,
    incomplete,
  };
  const recorded: RecordedStatus[] = [];
  for (const { layer, path, content, frontmatter } of loadCanonicalSpecs(rootDir)) {
    if (layer !== PROJECT_LAYER) {
      continue;
    }
    const from = frontmatter.status;
    const to = nextStatus(from, specScenarioIds(content), results);
    if (to && to !== from) {
      writeFileSync(path, withStatus(content, to));
      recorded.push({ spec: relative(rootDir, path), from, to });
    }
  }
  return recorded;
}
