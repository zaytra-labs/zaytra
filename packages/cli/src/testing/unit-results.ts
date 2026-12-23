import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { globSync } from "glob";
import { z } from "zod";
import { extractScenarioIds } from "./test-scanner.js";
import type { RuntimeCoverageReport, RuntimeTestResult, ScannedTestFile } from "./types.js";

// Jest and Vitest JSON can contain both names. The monorepo reporters include the suite path.
const Assertion = z
  .object({ title: z.string().optional(), fullName: z.string().optional(), status: z.string() })
  .refine((value) => value.fullName || value.title)
  .transform(({ title, fullName, status }) => ({ title: fullName || title!, status }));

export const UnitReportSchema = z.object({
  revision: z.string().optional(),
  testResults: z.array(
    z.object({
      name: z.string().min(1),
      status: z.string(),
      assertionResults: z.array(Assertion),
    }),
  ),
});

/** Supplement Playwright with scenario evidence only. A unit report cannot supply calls or UI. */
export function withUnitResults(
  root: string,
  directory: string,
  report: RuntimeCoverageReport,
  files: readonly ScannedTestFile[],
): RuntimeCoverageReport {
  const sources = new Map(
    files
      .filter((file) => file.layer === "unit")
      .map((file) => [file.path, file.tests.filter((test) => !test.empty)]),
  );
  const tests: RuntimeTestResult[] = [];
  const paths = globSync("**/*.json", { cwd: directory, absolute: true, nodir: true, dot: true });
  for (const path of paths.toSorted()) {
    const parsed = UnitReportSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
    if (!parsed.success) {
      throw new Error("Invalid unit test report: " + path);
    }
    const { revision, testResults } = parsed.data;
    if (revision && revision !== report.revision) {
      throw new Error("Stale unit test report: " + path);
    }
    for (const suite of testResults) {
      const file = relative(root, resolve(root, suite.name)).replaceAll("\\", "/");
      const declarations = sources.get(file) ?? [];
      const add = (title: string, status: RuntimeTestResult["status"], scenarios: string[]) => {
        tests.push({
          file,
          title,
          status,
          scenarios,
          runId: report.runId,
          surfaces: [],
          aspects: [],
          executions: [],
        });
      };
      let failed = false;
      for (const assertion of suite.assertionResults) {
        const { title, status } = assertion;
        if (["pending", "skipped", "todo", "disabled"].includes(status)) {
          continue;
        }
        if (status !== "passed" && status !== "failed") {
          throw new Error("Unknown test status in " + path + ": " + status);
        }
        failed ||= status === "failed";
        // Node and Jest separate suite names with spaces. Vitest uses " > ".
        // Parameterized titles contain expanded values. Only accept IDs declared in
        // this file and present verbatim in the expanded title.
        const ids = extractScenarioIds([title]);
        const scenarios = declarations.flatMap((test) => {
          if (title === test.title || title.endsWith(" " + test.title)) {
            return test.scenarios;
          }
          return test.parameterized ? test.scenarios.filter((id) => ids.includes(id)) : [];
        });
        add(title, status, [...new Set(scenarios)]);
      }
      if (!failed && suite.status === "failed") {
        // A module load or hook failure can leave no individual failing assertion.
        add(
          "Test suite failed",
          "failed",
          declarations.flatMap((test) => test.scenarios),
        );
      }
    }
  }
  if (!tests.length) {
    throw new Error("No executed unit tests in " + directory);
  }
  return { ...report, tests: [...report.tests, ...tests] };
}
