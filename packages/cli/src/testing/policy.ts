import { existsSync } from "node:fs";
import { join } from "node:path";
import { isGitWorkTree } from "../specs/changes.js";
import { countRatio } from "./coverage.js";
import { baseChanges, baseOperations, operationKey } from "./diff.js";
import type {
  CheckViolation,
  CoverageCheckResult,
  CoverageRatio,
  CoverageReport,
  TestingConfig,
} from "./types.js";
export interface CoverageCheckOptions {
  readonly static?: boolean;
  readonly ui?: boolean;
  readonly strictLayout?: boolean;
  readonly strictMetadata?: boolean;
  readonly requireComplete?: boolean;
  readonly failOnDangling?: boolean;
  readonly base?: string;
  readonly minUi?: number;
  readonly minScenarios?: number;
  readonly minGraphql?: number;
  readonly minWorkflows?: number;
  readonly minSchedules?: number;
  readonly minHttp?: number;
  readonly minSpecsForSurface?: number;
}

/** Evaluates coverage thresholds, layout conventions, dangling links, and optional diff gates. */
export function evaluateCoverageCheck(
  rootDir: string,
  report: CoverageReport,
  config: TestingConfig,
  options: CoverageCheckOptions = {},
): CoverageCheckResult {
  const violations: CheckViolation[] = [];
  const warnings: string[] = [];

  const strictLayout = options.strictLayout ?? config.strictLayout ?? false;
  const strictMetadata = options.strictMetadata ?? config.strictMetadata;
  const failOnDangling =
    strictMetadata || (options.failOnDangling ?? config.failOnDanglingScenarios ?? false);

  if (options.base && !isGitWorkTree(rootDir)) {
    throw new Error("--base requires a Git repository");
  }
  const diff = options.base ? baseChanges(rootDir, options.base) : undefined;
  const checkThreshold = (label: string, actual: CoverageRatio, minimum: number | undefined) => {
    if (minimum === undefined) {
      return;
    }
    if (actual.total - actual.ignored === 0) {
      return;
    }
    if (
      !Number.isFinite(minimum) ||
      minimum < 0 ||
      minimum > 100 ||
      actual.covered * 100 < minimum * (actual.total - actual.ignored)
    ) {
      violations.push({
        code: "THRESHOLD",
        target: label,
        message: `${label} coverage (${actual.covered}/${actual.total - actual.ignored}) is below minimum ${minimum}%`,
      });
    }
  };

  const thresholds = config.thresholds ?? {};
  const uiMinimum = options.minUi ?? thresholds.ui ?? 100;
  for (const message of report.ui.issues) {
    violations.push({ code: "UI", message });
  }
  checkThreshold("UI links", report.totals.linkedUi, uiMinimum);
  if (report.hasRuntimeReport) {
    checkThreshold("UI browser runs", report.totals.ui, uiMinimum);
  }

  if (diff && config.requireNewUiPages) {
    const { paths, changed } = diff;
    for (const page of report.ui.undeclaredPages) {
      if (changed.has(page) && !paths.has(page)) {
        violations.push({
          code: "UI",
          target: page,
          message: page + ": new page requires @e2e or @e2eIgnore with a reason",
        });
      }
    }
  }
  if (options.ui) {
    if ((options.requireComplete ?? config.requireComplete) && !report.runtime?.complete) {
      violations.push({ code: "INCOMPLETE_RUN", message: "Expected a complete Playwright run" });
    }
    return { passed: !violations.length, report, violations, warnings };
  }

  // 1. Layout checks.
  for (const issue of report.layoutIssues) {
    if (issue.severity === "error" || (strictLayout && issue.severity === "warning")) {
      violations.push({
        code: "LAYOUT",
        target: issue.file,
        message: `${issue.file}: ${issue.reason}`,
      });
    } else {
      warnings.push(`${issue.file}: ${issue.reason}`);
    }
  }

  if (options.requireComplete ?? config.requireComplete) {
    if (!report.runtime?.complete) {
      violations.push({ code: "INCOMPLETE_RUN", message: "Expected a complete Playwright run" });
    }
    for (const missing of report.missingTests) {
      violations.push({ code: "INCOMPLETE_RUN", message: "Missing execution: " + missing });
    }
  }
  for (const issue of report.metadataIssues) {
    if (strictMetadata || issue.severity === "error") {
      violations.push({
        code: "METADATA",
        target: issue.file,
        message: issue.file + ": " + issue.reason,
      });
    }
  }

  // 2. Dangling scenario IDs.
  for (const dangling of report.danglingScenarios) {
    const message = `Unknown scenario ID '${dangling.scenarioId}' referenced in ${dangling.files.join(", ")}`;
    if (failOnDangling) {
      violations.push({
        code: "DANGLING_SCENARIO",
        target: dangling.scenarioId,
        message,
      });
    } else {
      warnings.push(message);
    }
  }

  // 3. Threshold checks.
  checkThreshold(
    "Scenarios",
    options.static ? report.totals.linkedScenarios : report.totals.scenarios,
    options.minScenarios ?? thresholds.scenarios,
  );

  const graphqlCoverage = (prefix: string) =>
    countRatio(
      report.operations.filter((item) => item.operation.kind.startsWith(prefix)),
      (item) => (options.static ? item.linked : item.covered),
    );
  checkThreshold("GraphQL", graphqlCoverage("graphql:"), options.minGraphql ?? thresholds.graphql);
  checkThreshold("GraphQL Admin", graphqlCoverage("graphql:admin:"), thresholds.graphqlAdmin);
  checkThreshold("GraphQL Ops", graphqlCoverage("graphql:ops:"), thresholds.graphqlOps);

  const byKind = (kind: "schedule" | "http" | "app:capability" | "workflow") =>
    options.static
      ? countRatio(
          report.operations.filter((item) => item.operation.kind === kind),
          (item) => item.linked,
        )
      : report.totals.byKind[kind];
  checkThreshold("Workflows", byKind("workflow"), options.minWorkflows ?? thresholds.workflows);
  checkThreshold("Schedules", byKind("schedule"), options.minSchedules ?? thresholds.schedules);
  checkThreshold("HTTP", byKind("http"), options.minHttp ?? thresholds.http);
  checkThreshold("App Capabilities", byKind("app:capability"), thresholds.appCapabilities);
  checkThreshold(
    "Surface Specs",
    report.totals.specifiedOperations,
    options.minSpecsForSurface ?? thresholds.specsForSurface,
  );

  // 4. Runtime results must agree with the declared test targets.
  if (report.hasRuntimeReport) {
    for (const testResult of report.failures) {
      violations.push({
        code: "RUNTIME_FAILURE",
        target: testResult.file,
        message: `Runtime test ${testResult.status}: ${testResult.file} -> ${testResult.title}`,
      });
    }
    for (const warning of report.runtimeAlignmentWarnings) {
      violations.push({ code: "RUNTIME_ALIGNMENT", message: warning });
    }
  }

  // 5. Diff-based gate against `--base <ref>`.
  const requireNew = config.requireNewOperations ?? true;
  if (diff) {
    const { paths, operations, changed } = baseOperations(
      rootDir,
      diff,
      report.manifest,
      config.includeInternalWorkflows,
    );

    // Any newly added E2E test file in the diff must use the canonical directory layout.
    for (const filePath of changed) {
      if (!filePath.startsWith("e2e/tests/") || !filePath.endsWith(".spec.ts")) {
        continue;
      }
      if (!existsSync(join(rootDir, filePath))) {
        continue;
      }
      const existedInBase = paths.has(filePath);
      if (existedInBase) {
        continue;
      }
      if (!strictMetadata) {
        for (const item of report.metadataIssues) {
          if (item.file === filePath && item.severity === "warning") {
            violations.push({
              code: "METADATA",
              target: filePath,
              message: filePath + ": " + item.reason,
            });
          }
        }
      }
      const issue = report.layoutIssues.find((item) => item.file === filePath);
      if (issue) {
        violations.push({
          code: "LAYOUT",
          target: filePath,
          message: `New E2E test file violates canonical layout: ${issue.file} (${issue.reason})`,
        });
      }
    }

    // Any newly introduced public operation must have a canonical spec and a test.
    if (requireNew) {
      for (const item of report.operations) {
        if (item.ignoredReason) {
          continue;
        }
        if (!changed.has(item.operation.sourceFile)) {
          continue;
        }
        if (operations.has(operationKey(item.operation))) {
          continue;
        }
        if (!item.specified) {
          violations.push({
            code: "NEW_OPERATION_UNSPECIFIED",
            target: item.operation.id,
            message: `New operation '${item.operation.id}' (${item.operation.sourceFile}) has no canonical spec referencing it in api:`,
          });
        }
        if (!item.linked || (report.hasRuntimeReport && !item.covered)) {
          violations.push({
            code: "NEW_OPERATION_UNTESTED",
            target: item.operation.id,
            message: `New operation '${item.operation.id}' has no test coverage; expected ${item.operation.canonicalTestFile}`,
          });
        }
      }
    }
  }

  return {
    passed: violations.length === 0,
    report,
    violations,
    warnings,
  };
}
