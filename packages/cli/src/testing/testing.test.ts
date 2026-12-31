import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { withUnitResults } from "./unit-results.js";
import { collectTestLinks } from "../specs/test-links.js";
import {
  analyzeCoverage,
  canonicalTestPath,
  classifyE2eTestPath,
  computeRatio,
  discoverSurfaceManifest,
  evaluateCoverageCheck,
  formatCoverageMarkdown,
  formatCoverageTable,
  formatInventoryTable,
  loadRuntimeCoverageReport,
  loadTestingConfig,
  mergeRuntimeReports,
  scaffoldSurfaceTest,
  scanProjectTests,
  scanTestSource,
  missingRuntimeTests,
  toKebabCase,
  writeMergedRuntimeReport,
  type RuntimeCoverageReport,
} from "./index.js";

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function write(root: string, relPath: string, content: string): void {
  const fullPath = join(root, relPath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, "utf8");
}

function createSampleProject(): string {
  const root = createTempDir("zaytra-testing-fw-");

  // Service: billing (Admin GraphQL + Ops GraphQL + Workflows + Schedule + OpenAPI HTTP)
  write(root, "services/billing/src/runtime.ts", "export {};\n");
  write(
    root,
    "services/billing/src/runtime-declaration.ts",
    `export const runtimeDeclaration = {
  service: "billing",
  roles: ["api", "worker", "scheduler"],
  groups: ["mutations"],
  workflows: [
    {
      name: "billing.invoiceCreate",
      className: "InvoiceCreateWorkflow",
      execution: "direct",
      group: "api",
      authorization: "tenant",
      policies: [],
    },
    {
      name: "billing.internalReconcile",
      className: "InternalReconcileWorkflow",
      execution: "queued",
      queue: "background_maintenance",
      group: "maintenance",
      serviceAccess: { callers: ["billing"], scope: "instance" },
      policies: [],
    },
  ],
  queues: [],
};
`,
  );
  write(
    root,
    "services/billing/src/api/graphql-admin/schema/billing.graphql",
    `extend type Query {
  invoice(id: ID!): String
  _empty: Boolean
}

extend type Mutation {
  invoiceCreate(amount: Int!): String!
}
`,
  );
  write(
    root,
    "services/billing/src/api/graphql-ops/schema/ops.graphql",
    `extend type Query {
  billingHealth: String!
}
`,
  );
  write(
    root,
    "services/billing/src/schedules/BillingCleanupSchedule.ts",
    `export class BillingCleanupSchedule {
  @Cron("0 3 * * *")
  async cleanupInvoices(): Promise<void> {}
}
`,
  );
  write(
    root,
    "services/billing/docs/billing.openapi.yaml",
    `openapi: 3.1.0
info:
  title: Billing HTTP API
  version: 1.0.0
paths:
  /billing/webhooks:
    post:
      operationId: receiveBillingWebhook
      tags:
        - Webhooks
      responses:
        "200":
          description: OK
`,
  );

  // App: stripe-app (Admin GraphQL + Workflow + Capability)
  write(
    root,
    "apps/stripe-app/app.manifest.ts",
    `export const manifest = defineAppManifest({
  code: "stripe-app",
  workflows: { install: {}, uninstall: {} },
  capabilities: [
    {
      key: "payments",
      operations: { charge: "charge", refund: "refund" },
    },
  ],
});
`,
  );
  write(
    root,
    "apps/stripe-app/src/api/graphql-admin/schema/stripe.graphql",
    `extend type Query {
  stripeAccount: String
}
`,
  );

  // Canonical specs
  write(
    root,
    "specs/canonical/services/billing/index.md",
    `---
id: "bl00"
type: service
title: Service billing
service: billing
---
`,
  );
  write(
    root,
    "specs/canonical/services/billing/invoice-create.md",
    `---
id: "bl01"
type: feature
title: Invoice creation
service: billing
parent: "[[specs/canonical/services/billing/index]]"
api:
  - Mutation.invoiceCreate
  - billing.invoiceCreate
---

## Requirements

### BR-bl1a — Valid invoice creation

The system must create an invoice for positive amounts.

#### SC-bl2a — Creates an invoice with a positive amount

An authorized member calls invoiceCreate with amount 100 and receives the invoice.

#### SC-bl2b — Rejects an unauthenticated caller

An unauthenticated caller calls invoiceCreate and receives an authentication error.
`,
  );
  write(
    root,
    "specs/canonical/services/billing/retired-spec.md",
    `---
id: "bl99"
type: feature
title: Retired feature
service: billing
status: retired
parent: "[[specs/canonical/services/billing/index]]"
---

## Requirements

### BR-bl9a — Retired rule

This rule no longer applies.

#### SC-bl9z — Retired scenario

Retired scenario prose.
`,
  );
  write(
    root,
    "specs/canonical/apps/stripe-app/index.md",
    `---
id: "st00"
type: library
title: App stripe-app
api:
  - Query.stripeAccount
---
`,
  );

  return root;
}

describe("surface inventory discovery", () => {
  it("SC-tc2a discovers service GraphQL Admin, Ops, workflow, schedule, and HTTP operations with canonical paths", async () => {
    const root = createSampleProject();
    const manifest = await discoverSurfaceManifest(root);

    const ids = new Set(manifest.operations.map((op) => op.id));
    assert.equal(ids.has("Query.invoice"), true);
    assert.equal(ids.has("Query._empty"), false);
    assert.equal(ids.has("Mutation.invoiceCreate"), true);
    assert.equal(ids.has("ops:Query.billingHealth"), true);
    assert.equal(ids.has("billing.invoiceCreate"), true);
    assert.equal(ids.has("billing.internalReconcile"), true);
    assert.equal(ids.has("schedule:billing.cleanupInvoices"), true);
    assert.equal(ids.has("http:billing:POST /billing/webhooks"), true);

    const mutation = manifest.operations.find((op) => op.id === "Mutation.invoiceCreate")!;
    assert.equal(
      mutation.canonicalTestFile,
      "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
    );

    const opsQuery = manifest.operations.find((op) => op.id === "ops:Query.billingHealth")!;
    assert.equal(
      opsQuery.canonicalTestFile,
      "e2e/tests/services/billing/ops/queries/billing-health.spec.ts",
    );

    const schedule = manifest.operations.find(
      (op) => op.id === "schedule:billing.cleanupInvoices",
    )!;
    assert.equal(
      schedule.canonicalTestFile,
      "e2e/tests/services/billing/schedules/cleanup-invoices.spec.ts",
    );

    const webhook = manifest.operations.find(
      (op) => op.id === "http:billing:POST /billing/webhooks",
    )!;
    assert.equal(webhook.canonicalTestFile, "e2e/tests/services/billing/http/webhooks.spec.ts");

    const internalWorkflow = manifest.operations.find(
      (op) => op.id === "billing.internalReconcile",
    )!;
    assert.equal(internalWorkflow.internal, true);

    const table = formatInventoryTable(manifest);
    assert.match(table, /Mutation\.invoiceCreate/);
    assert.match(table, /billing\.invoiceCreate/);
  });

  it("SC-tc2b discovers App GraphQL, workflow, and capability operations under the app namespace", async () => {
    const root = createSampleProject();
    const manifest = await discoverSurfaceManifest(root);

    const query = manifest.operations.find((op) => op.id === "Query.stripeAccount");
    assert.ok(query);
    assert.equal(query.unitKind, "app");
    assert.equal(
      query.canonicalTestFile,
      "e2e/tests/apps/stripe-app/graphql/queries/stripe-account.spec.ts",
    );

    const wf = manifest.operations.find((op) => op.id === "apps.stripe-app.install");
    assert.ok(wf);
    assert.equal(wf.canonicalTestFile, "e2e/tests/apps/stripe-app/workflows/install.spec.ts");

    const cap = manifest.operations.find((op) => op.id === "app:stripe-app:payments.charge");
    assert.ok(cap);
    assert.equal(cap.canonicalTestFile, "e2e/tests/apps/stripe-app/capabilities/payments.spec.ts");
  });
});

describe("canonical E2E layout classification", () => {
  const knownUnits = {
    services: new Set(["billing", "iam"]),
    apps: new Set(["stripe-app"]),
  };

  it("SC-tc2c classifies canonical service, app, and platform E2E test paths", () => {
    assert.equal(toKebabCase("fileUploadFromURL"), "file-upload-from-url");
    assert.equal(
      canonicalTestPath({
        kind: "graphql:admin:mutation",
        unitKind: "service",
        unitName: "iam",
        name: "projectCreate",
      }),
      "e2e/tests/services/iam/graphql/mutations/project-create.spec.ts",
    );

    assert.deepEqual(
      classifyE2eTestPath(
        "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
        knownUnits,
      ),
      {
        status: "canonical",
        scope: "service",
        unitName: "billing",
        category: "graphql/mutations",
        slug: "invoice-create",
      },
    );

    assert.deepEqual(
      classifyE2eTestPath("e2e/tests/apps/stripe-app/lifecycle.spec.ts", knownUnits),
      {
        status: "canonical",
        scope: "app",
        unitName: "stripe-app",
        category: "lifecycle",
        slug: "lifecycle",
      },
    );

    assert.deepEqual(
      classifyE2eTestPath("e2e/tests/platform/tenant-isolation.spec.ts", knownUnits),
      {
        status: "canonical",
        scope: "platform",
        slug: "tenant-isolation",
      },
    );
  });

  it("SC-tc2d classifies legacy v.1 paths and invalid paths and enforces strict layout", async () => {
    const legacy = classifyE2eTestPath("e2e/tests/v.1/migration/project.spec.ts", knownUnits);
    assert.equal(legacy.status, "legacy");

    const unknownService = classifyE2eTestPath(
      "e2e/tests/services/unknown/workflows/foo.spec.ts",
      knownUnits,
    );
    assert.equal(unknownService.status, "invalid");

    const badFilename = classifyE2eTestPath(
      "e2e/tests/services/billing/workflows/InvoiceCreate.spec.ts",
      knownUnits,
    );
    assert.equal(badFilename.status, "invalid");

    const root = createSampleProject();
    write(
      root,
      "e2e/tests/v.1/migration/legacy.spec.ts",
      'test("SC-bl2a legacy test", async () => { await exercise(); });\n',
    );
    const manifest = await discoverSurfaceManifest(root);
    const tests = scanProjectTests(root, {
      services: new Set(["billing"]),
      apps: new Set(["stripe-app"]),
    });

    const relaxedReport = analyzeCoverage({
      rootDir: root,
      manifest,
      testFiles: tests,
      config: { strictLayout: false },
    });
    const relaxedCheck = evaluateCoverageCheck(root, relaxedReport, { strictLayout: false });
    assert.equal(relaxedCheck.passed, true);
    assert.equal(relaxedCheck.warnings.length, 1);

    const strictReport = analyzeCoverage({
      rootDir: root,
      manifest,
      testFiles: tests,
      config: { strictLayout: true },
    });
    const strictCheck = evaluateCoverageCheck(root, strictReport, { strictLayout: true });
    assert.equal(strictCheck.passed, false);
    assert.equal(strictCheck.violations[0]?.code, "LAYOUT");
  });
});

describe("static coverage, metadata scanning, and policies", () => {
  it("SC-tc2e tracks canonical files, describeSurface, zaytraTest, and ignores skipped declarations", async () => {
    const root = createSampleProject();
    write(
      root,
      "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
      `describeSurface({ service: "billing", surface: "Mutation.invoiceCreate", workflows: ["billing.invoiceCreate"] }, () => {
  zaytraTest({ sc: "SC-bl2a", title: "creates an invoice", aspect: "happy-path" }, async () => { await exercise(); });
  zaytraTest.skip({ sc: "SC-bl2b", title: "skipped negative test" }, async () => { await exercise(); });
});
`,
    );

    // Ensure specs/test-links.ts also recognizes zaytraTest and ignores zaytraTest.skip.
    const specLinks = new Set<string>();
    collectTestLinks(
      join(root, "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts"),
      specLinks,
    );
    assert.deepEqual([...specLinks], ["SC-bl2a"]);

    const manifest = await discoverSurfaceManifest(root);
    const scanned = scanProjectTests(root, {
      services: new Set(["billing"]),
      apps: new Set(["stripe-app"]),
    });
    const report = analyzeCoverage({
      rootDir: root,
      manifest,
      testFiles: scanned,
      config: {},
    });

    // Retired spec scenarios are excluded from active denominator.
    assert.equal(report.totals.scenarios.total, 2);
    assert.equal(report.totals.linkedScenarios.covered, 1);
    assert.equal(report.totals.linkedScenarios.percentage, 50);

    const mutationItem = report.operations.find(
      (item) => item.operation.id === "Mutation.invoiceCreate",
    )!;
    assert.equal(mutationItem.linked, true);
    assert.equal(mutationItem.specified, true);
    assert.equal(mutationItem.canonicalFilePresent, true);
    assert.deepEqual(mutationItem.aspects, ["happy-path"]);

    const workflowItem = report.operations.find(
      (item) => item.operation.id === "billing.invoiceCreate",
    )!;
    assert.equal(workflowItem.linked, true);
    assert.equal(workflowItem.specified, true);

    const thresholds = { scenarios: 50, graphql: 1, workflows: 1 };
    assert.ok(evaluateCoverageCheck(root, report, { thresholds }, { static: true }).passed);
    for (const options of [
      { static: true, minScenarios: 51, minGraphql: 100, minWorkflows: 100 },
      {},
    ]) {
      const gate = evaluateCoverageCheck(root, report, { thresholds }, options);
      assert.deepEqual(
        gate.violations.filter((v) => v.code === "THRESHOLD").map((v) => v.target),
        ["Scenarios", "GraphQL", "Workflows"],
      );
    }
    const table = formatCoverageTable(report, { showUncovered: true });
    assert.match(table, /SC-bl2b/);
    const markdown = formatCoverageMarkdown(report, { showUncovered: true });
    assert.match(markdown, /# Zaytra Test & Specification Coverage/);
  });

  it("SC-tc2f reports dangling scenario IDs and honors ignore entries with reasons", async () => {
    const root = createSampleProject();
    write(
      root,
      "zaytra.testing.yml",
      `failOnDanglingScenarios: true
thresholds:
  scenarios: 50
ignore:
  - target: "Query.invoice"
    reason: "Read endpoint covered by integration tests during beta"
`,
    );
    write(
      root,
      "services/billing/src/invoice.test.ts",
      `it("SC-bl2a valid link", () => { exercise(); });
it("SC-zzzz unknown scenario", () => { exercise(); });
`,
    );

    const config = loadTestingConfig(root);
    const manifest = await discoverSurfaceManifest(root);
    const scanned = scanProjectTests(root, {
      services: new Set(["billing"]),
      apps: new Set(["stripe-app"]),
    });
    const report = analyzeCoverage({
      rootDir: root,
      manifest,
      testFiles: scanned,
      config,
    });

    assert.equal(report.danglingScenarios.length, 1);
    assert.equal(report.danglingScenarios[0]?.scenarioId, "SC-zzzz");

    const ignoredOp = report.operations.find((item) => item.operation.id === "Query.invoice")!;
    assert.equal(ignoredOp.ignoredReason, "Read endpoint covered by integration tests during beta");

    const check = evaluateCoverageCheck(root, report, config);
    assert.equal(check.passed, false);
    assert.equal(
      check.violations.some((v) => v.code === "DANGLING_SCENARIO" && v.target === "SC-zzzz"),
      true,
    );

    // Invalid config without reason must be rejected.
    write(root, "bad.testing.yml", "ignore:\n  - target: Query.invoice\n");
    assert.throws(() => loadTestingConfig(root, "bad.testing.yml"), /reason/);
  });
});

describe("runtime Playwright coverage merging and verification insights", () => {
  it("SC-tc2w counts a scenario once across runners and preserves failures", async () => {
    const root = createSampleProject();
    const file = "services/billing/src/invoice.test.ts";
    write(
      root,
      file,
      [
        'it("SC-bl2a creates an invoice", () => { exercise(); });',
        'it("SC-bl2b rejects a duplicate", () => { exercise(); });',
        'it("SC-bl2b empty", () => {});',
        'it.skip("SC-bl2b disabled", () => { exercise(); });',
      ].join("\n"),
    );
    const browser = "e2e/tests/platform/billing.spec.ts";
    write(root, browser, 'test("SC-bl2a creates", () => { exercise(); });');
    const testFiles = scanProjectTests(root);
    const manifest = await discoverSurfaceManifest(root);
    const run: RuntimeCoverageReport = {
      version: 2,
      revision: "abc",
      topology: "monolith",
      fingerprint: "fixture",
      runId: "run",
      complete: true,
      generatedAt: "2026-01-01T10:00:00.000Z",
      tests: [
        {
          runId: "run",
          file: browser,
          title: "SC-bl2a creates",
          status: "passed",
          scenarios: ["SC-bl2a"],
          surfaces: [],
          aspects: [],
          executions: [],
        },
      ],
    };
    const directory = join(root, "reports");
    const analyze = () =>
      analyzeCoverage({
        rootDir: root,
        manifest,
        config: {},
        testFiles,
        runtimeReport: withUnitResults(root, directory, run, testFiles),
      });
    const results = (
      name: string,
      assertionResults: object[],
      revision = "abc",
      status = "passed",
    ) =>
      write(
        directory,
        "unit.json",
        JSON.stringify({ revision, testResults: [{ name, status, assertionResults }] }),
      );
    assert.throws(analyze, /No executed unit tests/);
    const pass = { fullName: "billing > SC-bl2b rejects a duplicate", status: "passed" };
    results(file, [pass], "old");
    assert.throws(analyze, /Stale unit/);
    results("services/other/other.test.ts", [pass]);
    assert.equal(analyze().totals.scenarios.covered, 1);
    results(file, [
      { title: "SC-bl2a creates an invoice", status: "passed" },
      { title: "SC-bl2b disabled", status: "passed" },
      { title: "SC-bl2b empty", status: "passed" },
      { ...pass, status: "pending" },
    ]);
    assert.equal(analyze().totals.scenarios.covered, 1);
    results(file, [
      pass,
      pass,
      { fullName: "billing SC-bl2a creates an invoice", status: "passed" },
    ]);
    const both = analyze();
    assert.equal(both.totals.scenarios.covered, 2);
    assert.equal(both.totals.operations.covered, 0);
    assert.ok(evaluateCoverageCheck(root, both, {}, { minScenarios: 100 }).passed);
    results(file, [pass, { title: "SC-bl2a creates an invoice", status: "failed" }]);
    const failed = analyze();
    assert.equal(failed.totals.scenarios.covered, 1);
    assert.equal(
      failed.scenarios.find((item) => item.scenario.id === "SC-bl2a")?.runtimeStatus,
      "failed",
    );
    assert.ok(
      evaluateCoverageCheck(root, failed, {}, {}).violations.some(
        (v) => v.code === "RUNTIME_FAILURE",
      ),
    );
    results(file, [], "abc", "failed");
    assert.equal(analyze().totals.scenarios.covered, 0);
    write(directory, "unit.json", '{"incomplete":true}');
    assert.throws(analyze, /Invalid unit/);
  });

  it("SC-tc2w matches expanded test titles only against parameterized declarations in their file", () => {
    const root = createSampleProject();
    const file = "admin/invoices.test.ts";
    write(
      root,
      file,
      [
        'it.each([400, 409])("SC-bl2a error %i", () => { exercise(); });',
        "test(`SC-bl2b: ${label}`, () => { exercise(); });",
        'test("SC-bl2c fixed title", () => { exercise(); });',
      ].join("\n"),
    );
    const assertionResults = [
      "suite > SC-bl2a error 400",
      "SC-bl2b: example",
      "SC-bl2c wrong title",
    ].map((fullName) => ({ fullName, status: "passed" }));
    write(
      root,
      "reports/node.json",
      JSON.stringify({ testResults: [{ name: file, status: "passed", assertionResults }] }),
    );
    const report: RuntimeCoverageReport = {
      version: 2,
      revision: "abc",
      topology: "local",
      fingerprint: "fixture",
      runId: "run",
      complete: true,
      generatedAt: "2026-01-01T10:00:00.000Z",
      tests: [],
    };
    const combined = withUnitResults(root, join(root, "reports"), report, scanProjectTests(root));
    assert.deepEqual(
      combined.tests.map((test) => test.scenarios),
      [["SC-bl2a"], ["SC-bl2b"], []],
    );
  });

  it("SC-tc2g merges sequential single-file runtime reports and replaces re-run files", () => {
    const root = createTempDir("zaytra-runtime-merge-");
    const reportFile = join(root, ".zaytra/test-coverage.json");

    const run1: RuntimeCoverageReport = {
      version: 2,
      revision: "abc",
      topology: "local",
      fingerprint: "fixture",
      runId: "run",
      complete: false,
      generatedAt: "2026-01-01T10:00:00.000Z",
      tests: [
        {
          runId: "run",
          file: "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
          title: "SC-bl2a creates invoice",
          status: "failed",
          scenarios: ["SC-bl2a"],
          surfaces: ["Mutation.invoiceCreate"],
          aspects: ["happy-path"],
          executions: [],
        },
      ],
    };

    const run2: RuntimeCoverageReport = {
      version: 2,
      revision: "abc",
      topology: "local",
      fingerprint: "fixture",
      runId: "run",
      complete: false,
      generatedAt: "2026-01-01T10:05:00.000Z",
      tests: [
        {
          runId: "run",
          file: "e2e/tests/services/billing/graphql/queries/invoice.spec.ts",
          title: "reads invoice",
          status: "passed",
          scenarios: [],
          surfaces: ["Query.invoice"],
          aspects: ["happy-path"],
          executions: [{ kind: "graphql:admin", operation: "Query.invoice", status: "ok" }],
        },
      ],
    };

    const run3: RuntimeCoverageReport = {
      version: 2,
      revision: "abc",
      topology: "local",
      fingerprint: "fixture",
      runId: "run",
      complete: false,
      generatedAt: "2026-01-01T10:10:00.000Z",
      tests: [
        {
          runId: "run",
          file: "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
          title: "SC-bl2a creates invoice",
          status: "passed",
          scenarios: ["SC-bl2a"],
          surfaces: ["Mutation.invoiceCreate"],
          aspects: ["happy-path"],
          executions: [
            { kind: "graphql:admin", operation: "Mutation.invoiceCreate", status: "ok" },
          ],
        },
      ],
    };

    writeMergedRuntimeReport(reportFile, run1);
    writeMergedRuntimeReport(reportFile, run2);
    const finalReport = writeMergedRuntimeReport(reportFile, run3);

    assert.equal(finalReport.tests.length, 2);
    const invoiceCreate = finalReport.tests.find(
      (t) => t.file === "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
    );
    assert.equal(invoiceCreate?.status, "passed");

    const loaded = loadRuntimeCoverageReport(reportFile);
    assert.deepEqual(loaded, finalReport);

    const directMerge = mergeRuntimeReports([run3, run1, run2]);
    assert.equal(directMerge.tests.length, 2);
  });

  it("SC-tc2h detects ready-for-verified specs, verified regressions, and unexecuted canonical operations", async () => {
    const root = createSampleProject();
    write(
      root,
      "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
      `describeSurface({ service: "billing", surface: "Mutation.invoiceCreate" }, () => {
  zaytraTest({ sc: "SC-bl2a", title: "creates invoice" }, async () => { await exercise(); });
  zaytraTest({ sc: "SC-bl2b", title: "rejects unauthenticated" }, async () => { await exercise(); });
});
`,
    );

    const manifest = await discoverSurfaceManifest(root);
    const scanned = scanProjectTests(root, {
      services: new Set(["billing"]),
      apps: new Set(["stripe-app"]),
    });

    const passingReport: RuntimeCoverageReport = {
      version: 2,
      revision: "abc",
      topology: "local",
      fingerprint: "fixture",
      runId: "run",
      complete: false,
      generatedAt: "2026-01-01T12:00:00.000Z",
      tests: [
        {
          runId: "run",
          file: "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
          title: "SC-bl2a creates invoice",
          status: "passed",
          scenarios: ["SC-bl2a"],
          surfaces: ["Mutation.invoiceCreate"],
          aspects: [],
          // Intentionally calls a different operation to verify alignment warning.
          executions: [{ kind: "graphql:admin", operation: "Query.invoice", status: "ok" }],
        },
        {
          runId: "run",
          file: "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
          title: "SC-bl2b rejects unauthenticated",
          status: "passed",
          scenarios: ["SC-bl2b"],
          surfaces: ["Mutation.invoiceCreate"],
          aspects: [],
          executions: [],
        },
      ],
    };

    const report = analyzeCoverage({
      rootDir: root,
      manifest,
      testFiles: scanned,
      config: {},
      runtimeReport: passingReport,
    });

    assert.equal(
      report.specStatusInsights.some(
        (insight) => insight.specId === "bl01" && insight.suggestedAction === "ready-for-verified",
      ),
      false,
    );
    assert.equal(report.runtimeAlignmentWarnings.length, 2);
    assert.match(report.runtimeAlignmentWarnings[0]!, /Mutation\.invoiceCreate/);

    for (const test of passingReport.tests) {
      test.executions = [
        { kind: "graphql:admin", operation: "Mutation.invoiceCreate", status: "ok" },
      ];
    }
    const aligned = analyzeCoverage({
      rootDir: root,
      manifest,
      testFiles: scanned,
      config: {},
      runtimeReport: passingReport,
    });
    assert.ok(
      aligned.specStatusInsights.some(
        (item) => item.specId === "bl01" && item.suggestedAction === "ready-for-verified",
      ),
    );
    // Mark the spec verified and pass a failing runtime run.
    write(
      root,
      "specs/canonical/services/billing/invoice-create.md",
      readFileSync(
        join(root, "specs/canonical/services/billing/invoice-create.md"),
        "utf8",
      ).replace("type: feature", "type: feature\nstatus: verified"),
    );
    const verifiedManifest = await discoverSurfaceManifest(root);
    for (const snapshot of [manifest, verifiedManifest]) {
      const ci = analyzeCoverage({
        rootDir: root,
        manifest: snapshot,
        testFiles: scanned,
        config: {},
        runtimeReport: passingReport,
        skipStatusInsights: true,
      });
      assert.deepEqual(ci.specStatusInsights, []);
      assert.deepEqual(ci.totals, aligned.totals);
      assert.equal(evaluateCoverageCheck(root, ci, {}, {}).passed, true);
    }
    const failingReport: RuntimeCoverageReport = {
      version: 2,
      revision: "abc",
      topology: "local",
      fingerprint: "fixture",
      runId: "run",
      complete: false,
      generatedAt: "2026-01-01T13:00:00.000Z",
      tests: [
        {
          runId: "run",
          file: "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
          title: "SC-bl2a creates invoice",
          status: "failed",
          scenarios: ["SC-bl2a"],
          surfaces: ["Mutation.invoiceCreate"],
          aspects: [],
          executions: [],
        },
      ],
    };

    const degradedAnalysis = analyzeCoverage({
      rootDir: root,
      manifest: verifiedManifest,
      testFiles: scanned,
      config: {},
      runtimeReport: failingReport,
    });

    assert.equal(
      degradedAnalysis.specStatusInsights.some(
        (insight) =>
          insight.specId === "bl01" && insight.suggestedAction === "verified-has-failures",
      ),
      true,
    );
    const check = evaluateCoverageCheck(root, degradedAnalysis, {}, {});
    assert.equal(check.passed, false);
    assert.equal(
      check.violations.some((v) => v.code === "RUNTIME_FAILURE"),
      true,
    );
  });
});

describe("canonical test scaffolding", () => {
  it("SC-tc2i scaffolds a canonical spec file with linked scenarios and optional GraphQL query", async () => {
    const root = createSampleProject();
    write(root, "e2e/fixtures/testing.ts", "export {};\n");
    const manifest = await discoverSurfaceManifest(root);

    const result = scaffoldSurfaceTest(root, manifest, "Mutation.invoiceCreate", {
      withQuery: true,
    });

    assert.equal(result.operation.id, "Mutation.invoiceCreate");
    assert.deepEqual(result.linkedSpecIds, ["bl01"]);
    assert.equal(result.files.length, 2);

    const specFile = join(
      root,
      "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
    );
    const queryFile = join(root, "e2e/queries/billing/InvoiceCreate.gql");
    assert.equal(existsSync(specFile), true);
    assert.equal(existsSync(queryFile), true);

    const specContent = readFileSync(specFile, "utf8");
    assert.match(
      specContent,
      /describeSurface\(\{ service: "billing", surface: "Mutation\.invoiceCreate" \}/,
    );
    assert.match(specContent, /sc: "SC-bl2a"/);
    assert.match(specContent, /sc: "SC-bl2b"/);

    const queryContent = readFileSync(queryFile, "utf8");
    assert.match(queryContent, /mutation InvoiceCreate\(\$amount: Int!\)/);
    assert.match(queryContent, /invoiceCreate\(amount: \$amount\)/);

    // Refuses to overwrite without --force.
    assert.throws(() => scaffoldSurfaceTest(root, manifest, "bl01"), /already exists/);
  });
});

describe("diff-based coverage gate", () => {
  it("SC-tc2j rejects newly added operations without specs or tests and non-canonical new E2E files", async () => {
    const root = createSampleProject();
    const git = (args: string[]) =>
      execFileSync("git", args, {
        cwd: root,
        stdio: "ignore",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.com",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.com",
        },
      });

    const schema = "services/billing/src/api/graphql-admin/schema/billing.graphql";
    write(
      root,
      schema,
      readFileSync(join(root, schema), "utf8") + "\ntype Receipt { invoiceRefund: Boolean }\n",
    );
    const http = "services/billing/docs/billing.openapi.yaml";
    const wf = "services/billing/src/runtime-declaration.ts";
    write(root, wf, readFileSync(join(root, wf), "utf8") + "\n// billing.refund\n");
    git(["init", "-b", "main"]);
    git(["add", "."]);
    git(["commit", "-m", "initial"]);

    write(
      root,
      http,
      readFileSync(join(root, http), "utf8") +
        "    get: { operationId: readWebhook, tags: [Webhooks] }\n",
    );
    write(
      root,
      wf,
      readFileSync(join(root, wf), "utf8").replace(
        "workflows: [",
        'workflows: [{name:"billing.refund"},',
      ),
    );
    git([
      "mv",
      "apps/stripe-app/src/api/graphql-admin/schema/stripe.graphql",
      "apps/stripe-app/src/api/graphql-admin/schema/moved.graphql",
    ]);
    // Add a new GraphQL mutation without a spec or test, and a new misplaced E2E file.
    write(
      root,
      "services/billing/src/api/graphql-admin/schema/billing.graphql",
      `extend type Query {
  invoice(id: ID!): String
}

extend type Mutation {
  invoiceCreate(amount: Int!): String!
  invoiceRefund(id: ID!): Boolean!
}
`,
    );
    write(
      root,
      "e2e/tests/v.1/migration/new-misplaced.spec.ts",
      'test("misplaced test", async () => { await exercise(); });\n',
    );
    git(["add", "."]);
    git(["commit", "-m", "add invoiceRefund"]);
    write(root, "admin/src/invoice/page.tsx", "export default () => null;");

    const manifest = await discoverSurfaceManifest(root);
    const scanned = scanProjectTests(root, {
      services: new Set(["billing"]),
      apps: new Set(["stripe-app"]),
    });
    const report = analyzeCoverage({
      rootDir: root,
      manifest,
      testFiles: scanned,
      config: {},
    });

    const strictPages = evaluateCoverageCheck(
      root,
      report,
      { requireNewUiPages: true },
      { base: "HEAD~1", ui: true },
    );
    assert.deepEqual(
      strictPages.violations.map((v) => v.target),
      ["admin/src/invoice/page.tsx"],
    );
    const check = evaluateCoverageCheck(root, report, {}, { base: "HEAD~1" });
    assert.equal(check.passed, false);
    for (const id of ["http:billing:GET /billing/webhooks", "billing.refund"]) {
      assert.ok(
        check.violations.some((v) => v.code === "NEW_OPERATION_UNTESTED" && v.target === id),
      );
    }
    assert.ok(
      !check.violations.some(
        (v) =>
          v.target === "Query.stripeAccount" || v.target === "http:billing:POST /billing/webhooks",
      ),
    );
    assert.equal(
      check.violations.some(
        (v) => v.code === "NEW_OPERATION_UNSPECIFIED" && v.target === "Mutation.invoiceRefund",
      ),
      true,
    );
    assert.equal(
      check.violations.some(
        (v) => v.code === "NEW_OPERATION_UNTESTED" && v.target === "Mutation.invoiceRefund",
      ),
      true,
    );
    // Existing Mutation.invoiceCreate from base must NOT trigger the new-operation gate.
    assert.equal(
      check.violations.some((v) => v.target === "Mutation.invoiceCreate"),
      false,
    );
    assert.equal(
      check.violations.some(
        (v) => v.code === "LAYOUT" && v.target === "e2e/tests/v.1/migration/new-misplaced.spec.ts",
      ),
      true,
    );
  });
});

describe("coverage evidence and failure handling", () => {
  it("SC-tc2l rejects incomplete discovery and prevents group or empty tests from claiming coverage", async () => {
    const root = createSampleProject();
    write(
      root,
      "services/billing/docs/extra.openapi.yaml",
      "openapi: 3.1.0\npaths:\n  /billing/retries:\n    post: {tags: [Webhooks]}\n",
    );
    write(
      root,
      "e2e/tests/services/billing/http/webhooks.spec.ts",
      'test("webhook",async()=>{ await run(); });',
    );
    write(
      root,
      "e2e/tests/services/billing/graphql/queries/invoice.spec.ts",
      'test("SC-bl2a",async()=>{});',
    );
    const manifest = await discoverSurfaceManifest(root);
    const report = analyzeCoverage({
      rootDir: root,
      config: {},
      testFiles: scanProjectTests(root),
      manifest,
    });
    assert.equal(report.totals.linkedScenarios.covered, 0);
    assert.equal(report.totals.linkedOperations.covered, 0);
    assert.equal(report.totals.byKind.http.total, 2);
    assert.equal(evaluateCoverageCheck(root, report, {}, { minHttp: 100 }).passed, false);
    write(root, "services/invalid/src/service.ts", "export default defineService({ ...dynamic });");
    await assert.rejects(discoverSurfaceManifest(root), /Spread|Expected/);
  });
  it("SC-tc2m separates topology and revision, keeps failed and incidental calls out of passed coverage", async () => {
    const root = createSampleProject();
    const file = "e2e/tests/services/billing/graphql/queries/invoice.spec.ts";
    write(root, file, 'test("SC-bl2a",async()=>{await check();});');
    const manifest = await discoverSurfaceManifest(root);
    const input = { rootDir: root, manifest, testFiles: scanProjectTests(root), config: {} };
    const runtimeReport: RuntimeCoverageReport = {
      version: 2,
      generatedAt: new Date().toISOString(),
      revision: "one",
      fingerprint: "a",
      topology: "distributed",
      runId: "A",
      complete: false,
      tests: [
        {
          runId: "A",
          file,
          title: "SC-bl2a",
          status: "failed",
          scenarios: ["SC-bl2a"],
          surfaces: [],
          aspects: [],
          executions: [{ kind: "graphql:admin", operation: "Query.invoice", status: "ok" }],
        },
      ],
    };
    assert.throws(
      () => mergeRuntimeReports([runtimeReport, { ...runtimeReport, revision: "two" }]),
      /revisions/,
    );
    assert.throws(
      () => mergeRuntimeReports([runtimeReport, { ...runtimeReport, topology: "monolith" }]),
      /topologies/,
    );
    const failed = analyzeCoverage({ ...input, runtimeReport });
    assert.equal(failed.totals.executedOperations.covered, 1);
    assert.equal(failed.totals.operations.covered, 0);
    assert.equal(evaluateCoverageCheck(root, failed, {}).passed, false);
    const test = runtimeReport.tests[0]!;
    test.status = "passed";
    test.executions.push({
      kind: "graphql:admin",
      operation: "Mutation.invoiceCreate",
      status: "ok",
    });
    const passed = analyzeCoverage({ ...input, runtimeReport });
    assert.equal(passed.totals.executedOperations.covered, 2);
    assert.equal(passed.totals.passedOperations.covered, 1);
    assert.equal(passed.totals.scenarios.covered, 1);
    test.executions = [];
    const misaligned = analyzeCoverage({ ...input, runtimeReport });
    assert.equal(misaligned.totals.scenarios.covered, 0);
    assert.equal(
      evaluateCoverageCheck(root, misaligned, {}).violations[0]?.code,
      "RUNTIME_ALIGNMENT",
    );
  });
});

describe("migration checks", () => {
  it("SC-tc2n expands literal variants without reading dynamic input and inherits group annotations", () => {
    const file = "e2e/tests/platform/access.spec.ts";
    const source = [
      'test.describe("access", { annotation: [{type:"zaytra:aspect",description:"validation"}] }, () => {',
      "for (const allowed of [true, false] as const) {",
      '  test(allowed ? "SC-bl2a allowed" : "SC-bl2b denied", async () => { check(); });',
      "}",
      "for (const [service, port] of Object.entries({sales: 1, billing: 2})) {",
      "  test(`${service} on ${port}`, async () => { check(); });",
      "}",
      'for (const id of ["SC-bl2a", "SC-bl2b"]) {',
      '  zaytraTest({sc:id,title:"replay"}, async () => { check(); });',
      "}",
      'for (const id of []) test("SC-fake unreachable", async () => { check(); });',
      "});",
    ].join("\n");
    const result = scanTestSource(source, file, file, "e2e");
    assert.deepEqual(
      result.tests.map((t) => t.title),
      [
        "SC-bl2a allowed",
        "SC-bl2b denied",
        "sales on 1",
        "billing on 2",
        "SC-bl2a replay",
        "SC-bl2b replay",
      ],
    );
    assert.deepEqual(
      result.tests.map((t) => t.scenarios),
      [["SC-bl2a"], ["SC-bl2b"], [], [], ["SC-bl2a"], ["SC-bl2b"]],
    );
    assert.ok(result.tests.every((t) => t.aspects[0] === "validation"));
  });

  it("SC-tc2o enforces metadata without treating platform contracts as public operations", async () => {
    const root = createSampleProject();
    write(
      root,
      "e2e/tests/services/billing/http/webhooks.spec.ts",
      'test("webhook",async()=>{ check(); });',
    );
    write(
      root,
      "e2e/tests/platform/control.spec.ts",
      'zaytraTest({sc:"SC-bl2a",title:"contract",aspect:"validation"},async()=>{ check(); });',
    );
    const manifest = await discoverSurfaceManifest(root);
    const analyze = () =>
      analyzeCoverage({ rootDir: root, manifest, config: {}, testFiles: scanProjectTests(root) });
    const report = analyze();
    assert.equal(evaluateCoverageCheck(root, report, {}).passed, true);
    const strict = evaluateCoverageCheck(root, report, { strictMetadata: true });
    assert.equal(strict.violations.filter((v) => v.code === "METADATA").length, 3);
    write(
      root,
      "e2e/tests/services/billing/http/webhooks.spec.ts",
      'zaytraTest({title:"bad",sc:"SC-bl2a",aspect:"typo",surface:"missing"},async()=>{ check(); });',
    );
    const errors = evaluateCoverageCheck(root, analyze(), {}).violations;
    assert.equal(errors.length, 2);
    assert.ok(errors.some((v) => v.message.includes("Unknown aspect")));
    assert.ok(errors.some((v) => v.message.includes("Unknown operation")));
  });

  it("SC-tc2p keeps evidence per mode and rejects missing, skipped or partial runs", async () => {
    const root = createSampleProject();
    const file = "e2e/tests/platform/schedules.spec.ts";
    write(root, file, 'test("cron",async()=>{check();});');
    const manifest = await discoverSurfaceManifest(root);
    const testFiles = scanProjectTests(root);
    const config = {
      requiredModes: { [file]: ["schedule", "schedule+retained"] },
      requireComplete: true,
    };
    const run = (mode: string, runId: string): RuntimeCoverageReport => ({
      version: 2,
      runId,
      generatedAt: "2026-01-01T10:00:00.000Z",
      revision: "a",
      topology: "distributed",
      fingerprint: "f",
      complete: false,
      tests: [
        {
          file,
          mode,
          runId,
          title: "cron",
          status: "passed",
          scenarios: [],
          surfaces: [],
          aspects: [],
          executions: [],
        },
      ],
    });
    const check = (runtimeReport?: RuntimeCoverageReport) =>
      evaluateCoverageCheck(
        root,
        analyzeCoverage({ rootDir: root, manifest, config, testFiles, runtimeReport }),
        config,
      );
    const active = run("schedule", "1");
    assert.equal(check().passed, false);
    assert.equal(check({ ...active, complete: true }).passed, false);
    const merged = mergeRuntimeReports([
      active,
      run("schedule+retained", "2"),
      run("schedule", "3"),
    ]);
    assert.deepEqual(merged.tests.map((test) => test.runId).sort(), ["2", "3"]);
    assert.equal(check(merged).passed, false);
    assert.equal(check({ ...merged, complete: true }).passed, true);
    const claimed = analyzeCoverage({
      rootDir: root,
      manifest,
      config,
      testFiles,
      runtimeReport: { ...active, complete: true },
    });
    assert.equal(claimed.runtime?.complete, false);
    const skipped = merged.tests.map((test) => ({ ...test, status: "skipped" as const }));
    assert.equal(missingRuntimeTests(testFiles, skipped, config).length, 2);
    assert.deepEqual(missingRuntimeTests(testFiles, skipped, config, { includeSkipped: true }), []);
    assert.equal(
      missingRuntimeTests(testFiles, skipped.slice(1), config, { includeSkipped: true }).length,
      1,
    );
    assert.equal(check({ ...merged, complete: true, tests: skipped }).passed, false);
    assert.equal(
      check({ ...merged, complete: true, tests: [merged.tests[0]!, merged.tests[0]!] }).passed,
      false,
    );
  });
});

describe("UI requirements", () => {
  const file = "e2e/tests/services/billing/browser/invoice.spec.ts";
  it("SC-tc2s links source tags only to active browser cases and checks each mode", async () => {
    const root = createSampleProject();
    write(
      root,
      "admin/src/page.tsx",
      `/**
 * @e2eScope Invoices
 * @e2e SC-bl2a
 * @e2e UI-f001 — Display the invoice
 */
"use client";
const example = "/** @e2e UI-junk — example */";`,
    );
    write(
      root,
      "apps/stripe-app/src/form.tsx",
      `import {} from "./api";
/** @e2e UI-f002 — Reset invoice */
export function Form() {}`,
    );
    write(root, "packages/forms/src/form.test.ts", "/** @e2e UI-junk — ignore */");
    write(
      root,
      "e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts",
      'zaytraTest({sc:"SC-bl2a",title:"api"}, async()=>{await submit()});',
    );
    const config = { requiredModes: { [file]: ["default", "recovery"] } };
    const manifest = await discoverSurfaceManifest(root);
    const analyze = (runtimeReport?: RuntimeCoverageReport) =>
      analyzeCoverage({
        rootDir: root,
        manifest,
        config,
        testFiles: scanProjectTests(root),
        runtimeReport,
      });
    write(
      root,
      file,
      `zaytraTest.skip({ui:"UI-f001",title:"skip"},async()=>{await submit()});
    zaytraTest({ui:"UI-f002",title:"empty"},async()=>{});`,
    );
    const missing = analyze();
    assert.equal(missing.totals.linkedUi.covered, 0);
    assert.equal(missing.totals.ui.total, 3);
    assert.equal(missing.ui.items[0]?.scope, "Invoices");
    assert.equal(missing.ui.items[0]?.line, 3);
    assert.equal(missing.ui.items[2]?.scope, "Form");
    assert.equal(
      evaluateCoverageCheck(root, missing, config).violations.some((v) => v.target === "UI links"),
      true,
    );
    write(
      root,
      file,
      'zaytraTest({sc:"SC-bl2a",ui:["UI-f001","UI-f002"],title:"open",aspect:"happy-path"},async()=>{await submit()});',
    );
    const linked = analyze();
    assert.equal(linked.totals.linkedUi.covered, 3);
    assert.equal(linked.totals.ui.covered, 0);
    assert.equal(evaluateCoverageCheck(root, linked, config, { ui: true }).passed, true);
    const result = {
      file,
      title: "SC-bl2a open",
      runId: "id",
      status: "passed" as const,
      ui: ["UI-f001", "UI-f002"],
      scenarios: ["SC-bl2a"],
      executions: [],
      aspects: [],
      surfaces: [],
    };
    const run: RuntimeCoverageReport = {
      version: 2,
      runId: "id",
      revision: "r",
      fingerprint: "f",
      generatedAt: new Date().toISOString(),
      complete: false,
      topology: "local",
      tests: [result],
    };
    for (const other of [
      { title: "different" },
      { file: "api.spec.ts" },
      { status: "failed" as const },
      { status: "skipped" as const },
      { mode: "default" },
    ]) {
      const partial = analyze({
        ...run,
        tests: [result, { ...result, mode: "recovery", ...other }],
      });
      assert.equal(partial.totals.ui.covered, 0);
      assert.equal(evaluateCoverageCheck(root, partial, config, { ui: true }).passed, false);
    }
    assert.equal(
      analyze({ ...run, tests: [result, { ...result, mode: "recovery", ui: [] }] }).totals.ui
        .covered,
      1,
    );
    assert.equal(
      analyze({ ...run, tests: [result, { ...result, mode: "recovery" }] }).totals.ui.covered,
      3,
    );
  });

  it("SC-tc2u gates UI links and passing coverage with unrounded percentages", async () => {
    const root = createSampleProject();
    write(root, "zaytra.testing.yml", "thresholds: { ui: 80 }");
    const config = loadTestingConfig(root);
    const report = analyzeCoverage({
      rootDir: root,
      manifest: await discoverSurfaceManifest(root),
      config,
      testFiles: [],
    });
    const four = computeRatio(4, 5, 0);
    const below = computeRatio(1999, 2500, 0);
    assert.equal(below.percentage, 80);
    for (const ui of [true, false]) {
      const linked = { ...report, totals: { ...report.totals, linkedUi: four } };
      assert.ok(evaluateCoverageCheck(root, linked, config, { ui }).passed);
      assert.ok(!evaluateCoverageCheck(root, linked, config, { ui, minUi: 81 }).passed);
      const unlinked = { ...linked, totals: { ...linked.totals, linkedUi: below } };
      assert.equal(
        evaluateCoverageCheck(root, unlinked, config, { ui }).violations[0]?.target,
        "UI links",
      );
      const runtime = {
        ...linked,
        hasRuntimeReport: true,
        totals: { ...linked.totals, ui: below },
      };
      assert.equal(
        evaluateCoverageCheck(root, runtime, config, { ui }).violations[0]?.target,
        "UI browser runs",
      );
      assert.ok(
        evaluateCoverageCheck(
          root,
          { ...runtime, totals: { ...runtime.totals, ui: four } },
          config,
          { ui },
        ).passed,
      );
    }
    write(root, "zaytra.testing.yml", "thresholds: { ui: 101 }");
    assert.throws(() => loadTestingConfig(root), /thresholds.ui/);
  });

  it("SC-tc2t rejects duplicates, invalid declarations and dangling browser links", async () => {
    const root = createSampleProject();
    write(
      root,
      "packages/forms/src/form.ts",
      `/**
 * @e2e UI-f001 — First
 * @e2e UI-f001 — Second
 * @e2e SC-bl9z
 * @e2e SC-zzzz
 * @e2e UI-f003
 * @e2eIgnore
 */
export const Form = () => null;`,
    );
    write(
      root,
      "admin/src/page.tsx",
      "/** @e2eIgnore Redirect only */\nexport default () => null;",
    );
    write(root, file, 'zaytraTest({ui:"UI-f004",title:"open"},async()=>{await submit()});');
    const report = analyzeCoverage({
      rootDir: root,
      manifest: await discoverSurfaceManifest(root),
      config: {},
      testFiles: scanProjectTests(root),
    });
    assert.equal(report.ui.ignored[0]?.reason, "Redirect only");
    assert.deepEqual(report.ui.undeclaredPages, []);
    const check = evaluateCoverageCheck(root, report, {}, { ui: true });
    assert.equal(check.passed, false);
    for (const value of [
      "duplicate UI-f001",
      "SC-bl9z",
      "SC-zzzz",
      "UI-f003",
      "@e2eIgnore",
      "UI-f004",
    ]) {
      assert.ok(
        report.ui.issues.some((issue) => issue.includes(value)),
        value,
      );
    }
  });
});
