import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";
import {
  reportPathFor,
  runtimeIdentity,
  sameInputs,
  writeMergedRuntimeReport,
} from "../../packages/cli/src/testing/runtime-report.js";
import {
  RuntimeExecutionEventSchema,
  type RuntimeTestResult,
} from "../../packages/cli/src/testing/types.js";

function scenarioIds(text: string, ids: Set<string>) {
  for (const match of text.matchAll(/(?<!zaytra:)\bSC-[a-z0-9]{4}\b/g)) {
    ids.add(match[0]);
  }
}

function testFile(test: TestCase): string {
  // The call site is the DSL wrapper. Playwright's file suite owns the actual spec.
  for (let suite: Suite | undefined = test.parent; suite; suite = suite.parent) {
    if (suite.type === "file" && suite.location) {
      return suite.location.file;
    }
  }
  return test.location.file;
}

export default class ZaytraCoverageReporter implements Reporter {
  private readonly root = realpathSync(process.env.ZAYTRA_PROJECT_ROOT || process.cwd());
  private readonly runId = randomUUID();
  private readonly target = process.env.ZAYTRA_COVERAGE_REPORT;
  private readonly results = new Map<string, RuntimeTestResult>();
  private identity?: ReturnType<typeof runtimeIdentity>;
  private selected = 0;
  private errors = false;
  onBegin(_config: FullConfig, suite: Suite) {
    if (this.target === "off" || this.target === "false") {
      return;
    }
    this.identity = runtimeIdentity(this.root);
    this.selected = suite.allTests().length;
  }
  onError() {
    this.errors = true;
  }
  onTestEnd(test: TestCase, result: TestResult) {
    if (!this.identity) {
      return;
    }
    const scenarios = new Set<string>(),
      ui = new Set<string>(),
      surfaces = new Set<string>(),
      aspects = new Set<string>();
    const executions: RuntimeTestResult["executions"] = [];
    scenarioIds(test.title, scenarios);
    for (const tag of test.tags) scenarioIds(tag, scenarios);
    // result.annotations already includes all static and inherited annotations.
    for (const { type, description } of result.annotations) {
      if (!description) {
        continue;
      }
      const key = type.replace(/^zaytra:/, "");
      if (key === "ui") {
        ui.add(description);
      } else if (key === "sc") {
        scenarioIds(description, scenarios);
      } else if (["surface", "workflow", "schedule", "http", "operation"].includes(key)) {
        surfaces.add(description);
      } else if (key === "aspect") {
        aspects.add(description);
      } else if (type === "zaytra:execution") {
        executions.push(RuntimeExecutionEventSchema.parse(JSON.parse(description)));
      }
    }
    this.results.set(test.id, {
      file: relative(this.root, realpathSync(testFile(test))).replaceAll("\\", "/"),
      runId: this.runId,
      mode: process.env.ZAYTRA_COVERAGE_MODE || "default",
      title: test.title,
      status: result.status,
      ui: [...ui].toSorted(),
      scenarios: [...scenarios].toSorted(),
      surfaces: [...surfaces].toSorted(),
      aspects: [...aspects].toSorted(),
      executions,
    });
  }
  async onEnd(result: FullResult) {
    if (!this.identity) {
      return;
    }
    try {
      const topology = process.env.ZAYTRA_COVERAGE_TOPOLOGY ?? "local";
      const path = resolve(this.root, this.target || reportPathFor(topology));
      if (topology !== "local" && topology !== "monolith" && topology !== "distributed") {
        throw new Error("Unknown coverage topology");
      }
      if (!sameInputs(this.identity, runtimeIdentity(this.root))) {
        throw new Error("Sources changed during the Playwright run");
      }
      const tests = [...this.results.values()];
      const interrupted =
        this.errors ||
        result.status === "interrupted" ||
        result.status === "timedout" ||
        this.selected !== tests.length;
      if (interrupted || (!tests.length && result.status === "failed")) {
        tests.push({
          file: "<playwright>",
          title: "Incomplete Playwright run",
          status: "interrupted",
          runId: this.runId,
          scenarios: [],
          surfaces: [],
          aspects: [],
          executions: [],
        });
      }
      writeMergedRuntimeReport(path, {
        version: 2,
        ...this.identity,
        topology,
        runId: this.runId,
        generatedAt: new Date().toISOString(),
        complete: !interrupted && this.selected > 0 && process.env.ZAYTRA_COVERAGE_FULL_RUN === "1",
        tests,
      });
    } catch (error) {
      console.error(error);
      return { status: "failed" as const };
    }
  }
}
