import { buildOperationLookup, resolveOperationsForRef } from "./operation-index.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadCanonicalSpecs, SYSTEM_LAYER } from "../specs/canonical.js";

import { analyzeUi, isBrowser } from "./ui.js";
import { missingRuntimeTests } from "./runtime-report.js";
import { selectService } from "./surface.js";
import { matchIgnoreReason } from "./config.js";
import {
  TEST_ASPECTS,
  SURFACE_KINDS,
  type CoverageRatio,
  type CoverageReport,
  type DanglingScenarioLink,
  type LayoutIssue,
  type OperationCoverageItem,
  type RuntimeCoverageReport,
  type ScannedTestFile,
  type ScenarioCoverageItem,
  type SpecStatusInsight,
  type SurfaceKind,
  type SurfaceManifest,
  type SurfaceOperation,
  type TestingConfig,
  type UnitCoverageSummary,
} from "./types.js";

export function computeRatio(covered: number, total: number, ignored: number): CoverageRatio {
  const effective = total - ignored;
  if (effective <= 0) {
    return { covered, total, ignored, percentage: 100 };
  }
  const percentage = Math.round((covered / effective) * 1000) / 10;
  return { covered, total, ignored, percentage };
}

function emptyByKind(): Record<SurfaceKind, CoverageRatio> {
  const result = {} as Record<SurfaceKind, CoverageRatio>;
  for (const kind of SURFACE_KINDS) {
    result[kind] = { covered: 0, total: 0, ignored: 0, percentage: 100 };
  }
  return result;
}

export interface AnalyzeCoverageInput {
  readonly rootDir: string;
  readonly service?: string;
  readonly manifest: SurfaceManifest;
  readonly testFiles: readonly ScannedTestFile[];
  readonly config: TestingConfig;
  readonly runtimeReport?: RuntimeCoverageReport;
  readonly skipStatusInsights?: boolean;
}

/** Computes complete static (and optional runtime) coverage across specs, scenarios, and surfaces. */
export function analyzeCoverage(input: AnalyzeCoverageInput): CoverageReport {
  const { rootDir, config, service } = input;
  const manifest = service ? selectService(input.manifest, service) : input.manifest;
  const relevantIds = new Set(manifest.scenarios.map((sc) => sc.id));
  const relevantOps = new Set(manifest.operations.flatMap((op) => [op.id, ...op.aliases]));
  const relevant = (test: { scenarios: readonly string[]; surfaces: readonly string[] }) =>
    test.scenarios.some((id) => relevantIds.has(id)) ||
    test.surfaces.some((id) => relevantOps.has(id));
  const testFiles = input.testFiles.filter(
    (file) =>
      !service ||
      file.path.startsWith("e2e/tests/services/" + service + "/") ||
      file.path.startsWith("e2e/tests/apps/" + service + "/") ||
      file.path.startsWith("services/" + service + "/") ||
      file.path.startsWith("apps/" + service + "/") ||
      file.tests.some(relevant),
  );
  const runtimeReport = input.runtimeReport && {
    ...input.runtimeReport,
    tests: input.runtimeReport.tests.filter(
      (test) =>
        !service ||
        test.file === "<playwright>" ||
        test.file.startsWith("e2e/tests/services/" + service + "/") ||
        test.file.startsWith("e2e/tests/apps/" + service + "/") ||
        relevant(test) ||
        test.executions.some((e) => relevantOps.has(e.operation)),
    ),
  };

  const includeInternal = config.includeInternalWorkflows ?? false;
  const activeOperations = manifest.operations.filter(
    (operation) => includeInternal || !operation.internal,
  );
  const activeScenarios = manifest.scenarios.filter((scenario) => !scenario.retired);
  const canonicalUi = new Map(
    input.manifest.scenarios.filter((s) => !s.retired).map((s) => [s.id, s.title]),
  );
  const allKnownScenarioIds = new Set(input.manifest.scenarios.map((scenario) => scenario.id));

  // Include system-layer scenario IDs so customer projects referencing platform scenarios are not
  // flagged as dangling.
  if (existsSync(join(rootDir, SYSTEM_LAYER.directory))) {
    for (const spec of loadCanonicalSpecs(rootDir)) {
      if (spec.layer === SYSTEM_LAYER) {
        for (const requirement of spec.requirements) {
          if (spec.frontmatter.status !== "retired") {
            for (const sc of requirement.scenarios) {
              if (!canonicalUi.has(sc.id)) {
                canonicalUi.set(sc.id, sc.title);
              }
            }
          }
          for (const scenarioId of requirement.scenarioIds) {
            allKnownScenarioIds.add(scenarioId);
          }
        }
      }
    }
  }

  const operationLookup = buildOperationLookup(activeOperations);
  const operationsByCanonicalPath = new Map<string, SurfaceOperation[]>();
  for (const operation of activeOperations) {
    const list = operationsByCanonicalPath.get(operation.canonicalTestFile) ?? [];
    list.push(operation);
    operationsByCanonicalPath.set(operation.canonicalTestFile, list);
  }

  const index = {
    operationLookup,
    operationsByCanonicalPath,
    registry: buildOperationLookup(input.manifest.operations),
  };
  const links = collectLinks(input.manifest.specs, testFiles, allKnownScenarioIds, index, config);
  const {
    specLinksByOperation,
    e2eFilesByScenario,
    unitFilesByScenario,
    danglingMap,
    staticByOperation,
    layoutIssues,
  } = links;
  const { runtimeByOperation, runtimeScenarioStatus, runtimeAlignmentWarnings, passingOperations } =
    collectExecutions(runtimeReport, links, index, config);

  // Build scenario coverage items.
  const scenarioItems: ScenarioCoverageItem[] = activeScenarios.map((scenario) => {
    const e2eTests = [...(e2eFilesByScenario.get(scenario.id) ?? [])].toSorted();
    const unitTests = [...(unitFilesByScenario.get(scenario.id) ?? [])].toSorted();
    const ignoredReason = matchIgnoreReason(
      [scenario.id, scenario.specId, scenario.specPath],
      config.ignore,
    );
    const runtimeStatus = runtimeReport
      ? (runtimeScenarioStatus.get(scenario.id) ?? "unrun")
      : undefined;
    return {
      scenario,
      e2eTests,
      unitTests,
      linked: e2eTests.length > 0 || unitTests.length > 0,
      covered: runtimeStatus === "passed" && (e2eTests.length > 0 || unitTests.length > 0),
      ...(ignoredReason ? { ignoredReason } : {}),
      ...(runtimeStatus ? { runtimeStatus } : {}),
    };
  });

  // Build operation coverage items.
  const operationItems: OperationCoverageItem[] = activeOperations.map((operation) => {
    const specLink = specLinksByOperation.get(operation.id);
    const evidence = staticByOperation.get(operation.id);
    const runtime = runtimeByOperation.get(operation.id);
    const ignoredReason = matchIgnoreReason(
      [
        operation.id,
        ...operation.aliases.filter(
          (alias) => !index.operationLookup.get(alias)?.some((op) => op.id !== operation.id),
        ),
        operation.canonicalTestFile,
        `${operation.kind}:${operation.id}`,
      ],
      config.ignore,
    );
    const linkedFiles = [...(evidence?.files ?? [])].toSorted();
    const testCount = evidence?.testCount ?? 0;
    const passed = passingOperations.has(operation.id);
    const covered = testCount > 0 && passed;
    return {
      operation,
      specIds: [...(specLink?.ids ?? [])].toSorted(),
      specPaths: [...(specLink?.paths ?? [])].toSorted(),
      canonicalFilePresent: evidence?.canonicalFilePresent ?? false,
      testFiles: linkedFiles,
      testCount,
      aspects: [...(evidence?.aspects ?? [])].toSorted(),
      linked: testCount > 0,
      executed: Boolean(runtime?.calls),
      passed,
      covered,
      specified: (specLink?.ids.size ?? 0) > 0,
      ...(ignoredReason ? { ignoredReason } : {}),
      ...(runtime
        ? {
            runtime: {
              calls: runtime.calls,
              okCalls: runtime.okCalls,
              errorCalls: runtime.errorCalls,
              userErrorCodes: [...runtime.userErrorCodes].toSorted(),
              errorCodes: [...runtime.errorCodes].toSorted(),
              httpStatuses: [...runtime.httpStatuses].toSorted((a, b) => a - b),
            },
          }
        : {}),
    };
  });

  // Compute totals & per-unit summaries.
  const byKind = emptyByKind();
  for (const kind of SURFACE_KINDS) {
    const kindItems = operationItems.filter((item) => item.operation.kind === kind);
    byKind[kind] = countRatio(kindItems, (item) => item.covered);
  }

  const unitNames = new Map<string, "service" | "app" | "shared">();
  for (const unit of manifest.units) {
    unitNames.set(unit.name, unit.kind);
  }
  for (const item of scenarioItems) {
    const key = item.scenario.service ?? "shared";
    if (!unitNames.has(key)) {
      unitNames.set(key, key === "shared" ? "shared" : "service");
    }
  }

  const units: UnitCoverageSummary[] = [...unitNames.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([unitName, unitKind]) => {
      const unitScenarios = scenarioItems.filter(
        (item) => (item.scenario.service ?? "shared") === unitName,
      );
      const unitOperations = operationItems.filter((item) => item.operation.unitName === unitName);
      const unitByKind: Partial<Record<SurfaceKind, CoverageRatio>> = {};
      for (const kind of SURFACE_KINDS) {
        const subset = unitOperations.filter((item) => item.operation.kind === kind);
        if (subset.length > 0) {
          unitByKind[kind] = countRatio(subset, (item) => item.covered);
        }
      }
      return {
        unitKind,
        unitName,
        scenarios: countRatio(unitScenarios, (item) => item.covered),
        operations: countRatio(unitOperations, (item) => item.covered),
        specifiedOperations: countRatio(unitOperations, (item) => item.specified),
        byKind: unitByKind,
      };
    });

  // Compute spec status readiness insights when a runtime report is present.
  const specStatusInsights: SpecStatusInsight[] = [];
  if (runtimeReport && !input.skipStatusInsights) {
    const scenariosBySpec = new Map<string, ScenarioCoverageItem[]>();
    for (const item of scenarioItems) {
      const list = scenariosBySpec.get(item.scenario.specId) ?? [];
      list.push(item);
      scenariosBySpec.set(item.scenario.specId, list);
    }
    for (const spec of manifest.specs) {
      if (spec.retired) {
        continue;
      }
      const ownScenarios = scenariosBySpec.get(spec.id) ?? [];
      if (ownScenarios.length === 0) {
        continue;
      }
      const failed = ownScenarios.filter((item) => item.runtimeStatus === "failed");
      const passed = ownScenarios.filter((item) => item.covered);
      if (spec.status === "verified" && failed.length > 0) {
        specStatusInsights.push({
          specId: spec.id,
          specPath: spec.path,
          currentStatus: spec.status,
          suggestedAction: "verified-has-failures",
          details: `Failed scenario(s): ${failed.map((item) => item.scenario.id).join(", ")}`,
        });
      } else if (
        spec.status !== "verified" &&
        passed.length === ownScenarios.length &&
        runtimeAlignmentWarnings.length === 0
      ) {
        specStatusInsights.push({
          specId: spec.id,
          specPath: spec.path,
          currentStatus: spec.status,
          suggestedAction: "ready-for-verified",
          details: `All ${ownScenarios.length}/${ownScenarios.length} scenarios passed in the runtime report`,
        });
      }
    }
  }

  const danglingScenarios: DanglingScenarioLink[] = [...danglingMap.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([scenarioId, files]) => ({
      scenarioId,
      files: [...files].toSorted(),
    }));

  const { tests: results, ...metadata } = runtimeReport ?? { tests: [] };
  const ui = service
    ? { items: [], issues: [], ignored: [], undeclaredPages: [] }
    : analyzeUi(rootDir, canonicalUi, testFiles, results, config);
  const missingTests = runtimeReport ? missingRuntimeTests(testFiles, results, config) : [];
  return {
    manifest,
    ui,
    failures: results.filter((test) => ["failed", "timedOut", "interrupted"].includes(test.status)),
    runtime: runtimeReport
      ? ({ ...metadata, complete: runtimeReport.complete && !missingTests.length } as Omit<
          RuntimeCoverageReport,
          "tests"
        >)
      : undefined,
    hasRuntimeReport: runtimeReport !== undefined,
    totals: {
      linkedUi: computeRatio(ui.items.filter((s) => s.tests.length).length, ui.items.length, 0),
      ui: computeRatio(ui.items.filter((s) => s.covered).length, ui.items.length, 0),
      scenarios: countRatio(scenarioItems, (item) => item.covered),
      linkedScenarios: countRatio(scenarioItems, (item) => item.linked),
      linkedOperations: countRatio(operationItems, (item) => item.linked),
      executedOperations: countRatio(operationItems, (item) => item.executed),
      passedOperations: countRatio(operationItems, (item) => item.passed),
      passedScenarios: countRatio(scenarioItems, (item) => item.runtimeStatus === "passed"),
      scenariosE2e: countRatio(scenarioItems, (item) => item.e2eTests.length > 0),
      scenariosUnit: countRatio(scenarioItems, (item) => item.unitTests.length > 0),
      operations: countRatio(operationItems, (item) => item.covered),
      specifiedOperations: countRatio(operationItems, (item) => item.specified),
      byKind,
    },
    units,
    scenarios: scenarioItems,
    operations: operationItems,
    danglingScenarios,
    metadataIssues: links.metadataIssues,
    missingTests,
    layoutIssues: layoutIssues.toSorted((a, b) => a.file.localeCompare(b.file)),
    runtimeAlignmentWarnings: runtimeAlignmentWarnings.toSorted(),
    specStatusInsights,
  };
}

interface OperationIndex {
  registry: Map<string, SurfaceOperation[]>;
  operationLookup: Map<string, SurfaceOperation[]>;
  operationsByCanonicalPath: Map<string, SurfaceOperation[]>;
}

function collectLinks(
  specs: SurfaceManifest["specs"],
  testFiles: readonly ScannedTestFile[],
  allKnownScenarioIds: Set<string>,
  index: OperationIndex,
  config: TestingConfig,
) {
  const { operationLookup, operationsByCanonicalPath } = index;
  // Link canonical specs to operations via frontmatter `api`.
  const specLinksByOperation = new Map<string, { ids: Set<string>; paths: Set<string> }>();
  for (const spec of specs) {
    if (spec.retired) {
      continue;
    }
    for (const apiRef of spec.api) {
      const matched = resolveOperationsForRef(apiRef, operationLookup, spec.service);
      for (const operation of matched) {
        const entry = specLinksByOperation.get(operation.id) ?? {
          ids: new Set<string>(),
          paths: new Set<string>(),
        };
        entry.ids.add(spec.id);
        entry.paths.add(spec.path);
        specLinksByOperation.set(operation.id, entry);
      }
    }
  }

  // Link scanned tests to scenarios and operations.
  const e2eFilesByScenario = new Map<string, Set<string>>();
  const unitFilesByScenario = new Map<string, Set<string>>();
  const danglingMap = new Map<string, Set<string>>();

  interface StaticOpEvidence {
    readonly files: Set<string>;
    readonly aspects: Set<string>;
    testCount: number;
    canonicalFilePresent: boolean;
  }
  const staticByOperation = new Map<string, StaticOpEvidence>();
  const ensureOpEvidence = (id: string): StaticOpEvidence => {
    let entry = staticByOperation.get(id);
    if (!entry) {
      entry = {
        files: new Set<string>(),
        aspects: new Set<string>(),
        testCount: 0,
        canonicalFilePresent: false,
      };
      staticByOperation.set(id, entry);
    }
    return entry;
  };

  const layoutIssues: LayoutIssue[] = [];
  const metadataIssues: LayoutIssue[] = [];

  for (const file of testFiles) {
    const fileIgnored = matchIgnoreReason([file.path], config.ignore);
    if (fileIgnored) {
      continue;
    }

    if (file.layer === "e2e" && file.layout) {
      if (file.layout.status === "invalid") {
        layoutIssues.push({
          file: file.path,
          severity: "error",
          reason: file.layout.reason,
        });
      } else if (file.layout.status === "legacy") {
        layoutIssues.push({
          file: file.path,
          severity: config.strictLayout ? "error" : "warning",
          reason: file.layout.reason,
        });
      }
    }

    const fileCanonicalOps = operationsByCanonicalPath.get(file.path) ?? [];
    const fileExplicitOps = new Map<string, SurfaceOperation>();
    const preferredUnit = file.layout?.status === "canonical" ? file.layout.unitName : undefined;

    for (const surfaceRef of file.declaredSurfaces) {
      for (const op of resolveOperationsForRef(surfaceRef, operationLookup, preferredUnit)) {
        fileExplicitOps.set(op.id, op);
      }
    }

    // Warn when a canonical per-operation E2E file does not map to any known operation.
    if (
      file.layer === "e2e" &&
      file.layout?.status === "canonical" &&
      (file.layout.scope === "service" || file.layout.scope === "app") &&
      file.layout.category !== "browser" &&
      file.layout.category !== "lifecycle" &&
      fileCanonicalOps.length === 0 &&
      fileExplicitOps.size === 0
    ) {
      layoutIssues.push({
        file: file.path,
        severity: "warning",
        reason: `Canonical file '${file.path}' does not match any discovered operation in ${file.layout.scope} '${file.layout.unitName}'`,
      });
    }

    for (const op of fileCanonicalOps) {
      const evidence = ensureOpEvidence(op.id);
      evidence.canonicalFilePresent = true;
    }

    for (const testCase of file.tests) {
      for (const scenarioId of testCase.scenarios) {
        if (!allKnownScenarioIds.has(scenarioId)) {
          const files = danglingMap.get(scenarioId) ?? new Set<string>();
          files.add(file.path);
          danglingMap.set(scenarioId, files);
        }
        if (testCase.empty) {
          continue;
        }
        const bucket = file.layer === "e2e" ? e2eFilesByScenario : unitFilesByScenario;
        const files = bucket.get(scenarioId) ?? new Set<string>();
        files.add(file.path);
        bucket.set(scenarioId, files);
      }

      if (testCase.empty) {
        if (file.layer === "e2e") {
          metadataIssues.push({
            file: file.path,
            severity: "warning",
            reason: testCase.title + ": Empty test body",
          });
        }
        continue;
      }
      const testMatchedOps = new Map<string, SurfaceOperation>();
      for (const surfaceRef of testCase.surfaces) {
        for (const op of resolveOperationsForRef(surfaceRef, operationLookup, preferredUnit)) {
          testMatchedOps.set(op.id, op);
        }
      }

      // A file can imply exactly one operation. Groups always require explicit targets.
      if (
        testCase.surfaces.length === 0 &&
        fileCanonicalOps.length === 1 &&
        !fileCanonicalOps[0]!.group
      ) {
        for (const op of fileCanonicalOps) {
          testMatchedOps.set(op.id, op);
        }
      }

      if (file.layer === "e2e") {
        const issue = (reason: string, severity: LayoutIssue["severity"] = "warning") =>
          metadataIssues.push({
            file: file.path,
            severity,
            reason: testCase.title + ": " + reason,
          });
        if (!testCase.scenarios.length && !(isBrowser(file) && testCase.ui?.length)) {
          issue("Missing SC-* scenario");
        }
        if (!testCase.aspects.length) {
          issue("Missing test aspect");
        }
        for (const aspect of testCase.aspects) {
          if (!TEST_ASPECTS.some((value) => value === aspect)) {
            issue("Unknown aspect " + aspect, "error");
          }
        }
        for (const ref of testCase.surfaces) {
          if (!index.registry.has(ref.trim())) {
            issue("Unknown operation " + ref, "error");
          }
        }
        if (
          file.layout?.status === "canonical" &&
          file.layout.scope !== "platform" &&
          file.layout.category !== "browser" &&
          file.layout.category !== "lifecycle" &&
          !testCase.surfaces.length &&
          !testMatchedOps.size
        ) {
          issue("Missing explicit operation");
        }
      }
      for (const op of testMatchedOps.values()) {
        const evidence = ensureOpEvidence(op.id);
        evidence.files.add(file.path);
        evidence.testCount += 1;
        for (const aspect of testCase.aspects) {
          evidence.aspects.add(aspect);
        }
      }
    }
  }

  return {
    specLinksByOperation,
    e2eFilesByScenario,
    unitFilesByScenario,
    danglingMap,
    staticByOperation,
    metadataIssues,
    layoutIssues,
  };
}

function collectExecutions(
  runtimeReport: RuntimeCoverageReport | undefined,
  links: ReturnType<typeof collectLinks>,
  index: OperationIndex,
  config: TestingConfig,
) {
  const { staticByOperation, e2eFilesByScenario, unitFilesByScenario } = links;
  const { operationLookup, operationsByCanonicalPath } = index;
  // A failed test takes precedence over passes across all runners.
  const runtimeScenarioStatus = new Map<string, "passed" | "failed" | "skipped">();
  interface RuntimeOpAccumulator {
    calls: number;
    okCalls: number;
    errorCalls: number;
    userErrorCodes: Set<string>;
    errorCodes: Set<string>;
    httpStatuses: Set<number>;
  }
  const runtimeByOperation = new Map<string, RuntimeOpAccumulator>();
  const runtimeAlignmentWarnings: string[] = [];

  const failedOperations = new Set<string>();
  const passingOperations = new Set<string>();
  if (runtimeReport) {
    for (const testResult of runtimeReport.tests) {
      const normalizedFile = testResult.file.replaceAll("\\", "/");
      if (matchIgnoreReason([normalizedFile], config.ignore)) {
        continue;
      }
      const fileExecs = new Set<string>();
      for (const exec of testResult.executions) {
        const lookupKey =
          exec.kind === "graphql:ops" && !exec.operation.startsWith("ops:")
            ? `ops:${exec.operation}`
            : exec.operation;
        const matchedOps = resolveOperationsForRef(lookupKey, operationLookup);
        for (const op of matchedOps) {
          if (op.kind !== exec.kind && !op.kind.startsWith(exec.kind + ":")) {
            continue;
          }
          fileExecs.add(op.id);
          let acc = runtimeByOperation.get(op.id);
          if (!acc) {
            acc = {
              calls: 0,
              okCalls: 0,
              errorCalls: 0,
              userErrorCodes: new Set<string>(),
              errorCodes: new Set<string>(),
              httpStatuses: new Set<number>(),
            };
            runtimeByOperation.set(op.id, acc);
          }
          acc.calls += 1;
          if (exec.status === "ok") {
            acc.okCalls += 1;
          } else {
            acc.errorCalls += 1;
          }
          if (exec.httpStatus !== undefined) {
            acc.httpStatuses.add(exec.httpStatus);
          }
          for (const code of exec.userErrorCodes ?? []) {
            acc.userErrorCodes.add(code);
          }
          for (const code of exec.errorCodes ?? []) {
            acc.errorCodes.add(code);
          }
        }
      }
      const canonical = operationsByCanonicalPath.get(normalizedFile) ?? [];
      const targets = testResult.surfaces.length
        ? testResult.surfaces.flatMap((ref) =>
            resolveOperationsForRef(ref, operationLookup, canonical[0]?.unitName),
          )
        : canonical.filter((op) => !op.group && canonical.length === 1);
      const unknown = testResult.surfaces.filter((ref) => !index.registry.has(ref.trim()));
      for (const ref of unknown) {
        runtimeAlignmentWarnings.push(
          normalizedFile + ": " + testResult.title + " targets unknown operation " + ref,
        );
      }
      const missing = targets.filter((op) => !fileExecs.has(op.id));
      const passed = testResult.status === "passed" && !unknown.length;
      if (testResult.status !== "skipped" && (!passed || missing.length)) {
        for (const target of targets) {
          failedOperations.add(target.id);
        }
      }
      if (passed) {
        for (const target of targets) {
          if (
            fileExecs.has(target.id) &&
            staticByOperation.get(target.id)?.files.has(normalizedFile)
          ) {
            passingOperations.add(target.id);
          }
        }
        for (const target of missing) {
          runtimeAlignmentWarnings.push(
            normalizedFile + ": " + testResult.title + " passed without executing " + target.id,
          );
        }
      }
      for (const scenarioId of testResult.scenarios) {
        const previous = runtimeScenarioStatus.get(scenarioId);
        if (
          testResult.status === "failed" ||
          testResult.status === "timedOut" ||
          testResult.status === "interrupted"
        ) {
          runtimeScenarioStatus.set(scenarioId, "failed");
        } else if (
          passed &&
          !missing.length &&
          previous !== "failed" &&
          (e2eFilesByScenario.get(scenarioId)?.has(normalizedFile) ||
            unitFilesByScenario.get(scenarioId)?.has(normalizedFile))
        ) {
          runtimeScenarioStatus.set(scenarioId, "passed");
        } else if (!previous && testResult.status === "skipped") {
          runtimeScenarioStatus.set(scenarioId, "skipped");
        }
      }
    }
  }

  for (const id of failedOperations) {
    passingOperations.delete(id);
  }
  return { runtimeByOperation, runtimeScenarioStatus, runtimeAlignmentWarnings, passingOperations };
}

export function countRatio<T extends { ignoredReason?: string }>(
  items: readonly T[],
  predicate: (item: T) => boolean,
): CoverageRatio {
  let covered = 0,
    ignored = 0;
  for (const item of items) {
    if (item.ignoredReason) {
      ignored++;
    } else if (predicate(item)) {
      covered++;
    }
  }
  return computeRatio(covered, items.length, ignored);
}
