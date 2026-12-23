import { z } from "zod";
import type { SpecStatus } from "../specs/canonical.js";

export const SURFACE_KINDS = [
  "graphql:admin:query",
  "graphql:admin:mutation",
  "graphql:admin:subscription",
  "graphql:ops:query",
  "graphql:ops:mutation",
  "workflow",
  "schedule",
  "http",
  "app:capability",
] as const;

export type SurfaceKind = (typeof SURFACE_KINDS)[number];

export const TEST_ASPECTS = [
  "happy-path",
  "auth-unauthenticated",
  "auth-forbidden",
  "tenant-isolation",
  "validation",
  "idempotency",
  "error",
  "recovery",
] as const;

export type TestAspect = (typeof TEST_ASPECTS)[number];

export type UnitKind = "service" | "app";

export interface SurfaceOperation {
  /** Canonical surface identifier (for example `Mutation.projectCreate`, `iam.projectCreate`). */
  readonly id: string;
  /** Alternative identifiers recognized in spec `api:` entries and test annotations. */
  readonly aliases: readonly string[];
  readonly kind: SurfaceKind;
  readonly unitKind: UnitKind;
  readonly unitName: string;
  /** Short name of the operation (GraphQL field name, workflow local name, schedule or route). */
  readonly name: string;
  /** Optional grouping key (OpenAPI tag for HTTP routes, capability key for Apps). */
  readonly group?: string;
  /** Source file where the operation is declared, relative to the project root. */
  readonly sourceFile: string;
  /** Canonical E2E test file path relative to the project root. */
  readonly canonicalTestFile: string;
  /** True when the operation is internal-only (for example a service-access-restricted workflow). */
  readonly internal?: boolean;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SpecScenarioRecord {
  readonly id: string;
  readonly title: string;
  readonly requirementId: string;
  readonly specId: string;
  readonly specTitle: string;
  readonly specPath: string;
  readonly specStatus?: SpecStatus;
  readonly service?: string;
  readonly retired: boolean;
}

export interface CanonicalSpecSummary {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly path: string;
  readonly status?: SpecStatus;
  readonly service?: string;
  readonly api: readonly string[];
  readonly tags: readonly string[];
  readonly requirementCount: number;
  readonly scenarioIds: readonly string[];
  readonly retired: boolean;
}

export interface DiscoveredUnitSummary {
  readonly kind: UnitKind;
  readonly name: string;
  readonly path: string;
}

export interface SurfaceManifest {
  readonly version: 1;
  readonly units: readonly DiscoveredUnitSummary[];
  readonly operations: readonly SurfaceOperation[];
  readonly specs: readonly CanonicalSpecSummary[];
  readonly scenarios: readonly SpecScenarioRecord[];
}

export type TestLayer = "e2e" | "unit";

export type LayoutClassification =
  | {
      readonly status: "canonical";
      readonly scope: "service" | "app" | "platform";
      readonly unitName?: string;
      readonly category?: string;
      readonly slug: string;
    }
  | {
      readonly status: "legacy";
      readonly reason: string;
    }
  | {
      readonly status: "invalid";
      readonly reason: string;
    };

export interface ScannedTestCase {
  readonly parameterized?: boolean;
  readonly ui?: readonly string[];
  readonly empty: boolean;
  readonly title: string;
  readonly scenarios: readonly string[];
  readonly surfaces: readonly string[];
  readonly aspects: readonly string[];
  readonly tags: readonly string[];
}

export interface ScannedTestFile {
  /** Path relative to the project root (POSIX slashes). */
  readonly path: string;
  readonly layer: TestLayer;
  readonly layout?: LayoutClassification;
  readonly declaredSurfaces: readonly string[];
  readonly tests: readonly ScannedTestCase[];
  readonly skippedCount: number;
}

export const TestingIgnoreEntrySchema = z.object({
  target: z.string().trim().min(1),
  reason: z.string().trim().min(1),
});

export type TestingIgnoreEntry = z.infer<typeof TestingIgnoreEntrySchema>;

export const TestingThresholdsSchema = z
  .object({
    ui: z.number().min(0).max(100).optional(),
    scenarios: z.number().min(0).max(100).optional(),
    graphql: z.number().min(0).max(100).optional(),
    graphqlAdmin: z.number().min(0).max(100).optional(),
    graphqlOps: z.number().min(0).max(100).optional(),
    workflows: z.number().min(0).max(100).optional(),
    schedules: z.number().min(0).max(100).optional(),
    http: z.number().min(0).max(100).optional(),
    appCapabilities: z.number().min(0).max(100).optional(),
    specsForSurface: z.number().min(0).max(100).optional(),
  })
  .strict();

export type TestingThresholds = z.infer<typeof TestingThresholdsSchema>;

export const TestingConfigSchema = z
  .object({
    thresholds: TestingThresholdsSchema.optional(),
    strictLayout: z.boolean().optional(),
    strictMetadata: z.boolean().optional(),
    requireComplete: z.boolean().optional(),
    requiredModes: z.record(z.string().min(1), z.array(z.string().trim().min(1)).min(1)).optional(),
    failOnDanglingScenarios: z.boolean().optional(),
    requireNewUiPages: z.boolean().optional(),
    requireNewOperations: z.boolean().optional(),
    includeInternalWorkflows: z.boolean().optional(),
    ignore: z.array(TestingIgnoreEntrySchema).optional(),
  })
  .strict();

export type TestingConfig = z.infer<typeof TestingConfigSchema>;

export const RuntimeExecutionEventSchema = z.object({
  kind: z.enum(["graphql:admin", "graphql:ops", "http", "workflow", "schedule", "app:capability"]),
  operation: z.string().min(1),
  status: z.enum(["ok", "error"]),
  httpStatus: z.number().int().optional(),
  errorCodes: z.array(z.string()).optional(),
  userErrorCodes: z.array(z.string()).optional(),
});

export type RuntimeExecutionEvent = z.infer<typeof RuntimeExecutionEventSchema>;

export const RuntimeTestResultSchema = z.object({
  runId: z.string().min(1),
  file: z.string().min(1),
  mode: z.string().trim().min(1).optional(),
  title: z.string().min(1),
  status: z.enum(["passed", "failed", "timedOut", "skipped", "interrupted"]),
  ui: z.array(z.string()).optional(),
  scenarios: z.array(z.string()).default([]),
  surfaces: z.array(z.string()).default([]),
  aspects: z.array(z.string()).default([]),
  executions: z.array(RuntimeExecutionEventSchema).default([]),
});

export type RuntimeTestResult = z.infer<typeof RuntimeTestResultSchema>;

export const RuntimeCoverageReportSchema = z.object({
  version: z.literal(2),
  generatedAt: z.iso.datetime(),
  revision: z.string().min(1),
  fingerprint: z.string().min(1),
  topology: z.enum(["local", "monolith", "distributed"]),
  runId: z.string().min(1),
  complete: z.boolean(),
  tests: z.array(RuntimeTestResultSchema),
});

export type RuntimeCoverageReport = z.infer<typeof RuntimeCoverageReportSchema>;

export interface CoverageRatio {
  readonly covered: number;
  readonly total: number;
  readonly ignored: number;
  readonly percentage: number;
}

export interface ScenarioCoverageItem {
  readonly scenario: SpecScenarioRecord;
  readonly e2eTests: readonly string[];
  readonly unitTests: readonly string[];
  readonly linked: boolean;
  readonly covered: boolean;
  readonly ignoredReason?: string;
  readonly runtimeStatus?: "passed" | "failed" | "skipped" | "unrun";
}

export interface OperationCoverageItem {
  readonly operation: SurfaceOperation;
  readonly specIds: readonly string[];
  readonly specPaths: readonly string[];
  readonly canonicalFilePresent: boolean;
  readonly testFiles: readonly string[];
  readonly testCount: number;
  readonly aspects: readonly string[];
  readonly linked: boolean;
  readonly covered: boolean;
  readonly executed: boolean;
  readonly passed: boolean;
  readonly specified: boolean;
  readonly ignoredReason?: string;
  readonly runtime?: {
    readonly calls: number;
    readonly okCalls: number;
    readonly errorCalls: number;
    readonly userErrorCodes: readonly string[];
    readonly errorCodes: readonly string[];
    readonly httpStatuses: readonly number[];
  };
}

export interface UnitCoverageSummary {
  readonly unitKind: UnitKind | "shared";
  readonly unitName: string;
  readonly scenarios: CoverageRatio;
  readonly operations: CoverageRatio;
  readonly specifiedOperations: CoverageRatio;
  readonly byKind: Readonly<Partial<Record<SurfaceKind, CoverageRatio>>>;
}

export interface DanglingScenarioLink {
  readonly scenarioId: string;
  readonly files: readonly string[];
}

export interface LayoutIssue {
  readonly file: string;
  readonly severity: "error" | "warning";
  readonly reason: string;
}

export interface SpecStatusInsight {
  readonly specId: string;
  readonly specPath: string;
  readonly currentStatus?: SpecStatus;
  readonly suggestedAction: "ready-for-verified" | "verified-has-failures" | "verified-unrun";
  readonly details: string;
}

export interface UiScenario {
  readonly id: string;
  readonly title: string;
  readonly file: string;
  readonly line: number;
  readonly scope?: string;
}

export interface UiCoverage {
  readonly items: readonly (UiScenario & {
    readonly tests: readonly { file: string; title: string }[];
    readonly covered: boolean;
  })[];
  readonly issues: readonly string[];
  readonly undeclaredPages: readonly string[];
  readonly ignored: readonly { file: string; reason: string }[];
}

export interface CoverageReport {
  readonly ui: UiCoverage;
  readonly manifest: SurfaceManifest;
  readonly hasRuntimeReport: boolean;
  readonly runtime?: Omit<RuntimeCoverageReport, "tests">;
  readonly failures: readonly RuntimeTestResult[];
  readonly totals: {
    readonly scenarios: CoverageRatio;
    readonly ui: CoverageRatio;
    readonly linkedUi: CoverageRatio;
    readonly linkedScenarios: CoverageRatio;
    readonly linkedOperations: CoverageRatio;
    readonly executedOperations: CoverageRatio;
    readonly passedOperations: CoverageRatio;
    readonly passedScenarios: CoverageRatio;
    readonly scenariosE2e: CoverageRatio;
    readonly scenariosUnit: CoverageRatio;
    readonly operations: CoverageRatio;
    readonly specifiedOperations: CoverageRatio;
    readonly byKind: Readonly<Record<SurfaceKind, CoverageRatio>>;
  };
  readonly units: readonly UnitCoverageSummary[];
  readonly scenarios: readonly ScenarioCoverageItem[];
  readonly operations: readonly OperationCoverageItem[];
  readonly danglingScenarios: readonly DanglingScenarioLink[];
  readonly metadataIssues: readonly LayoutIssue[];
  readonly missingTests: readonly string[];
  readonly layoutIssues: readonly LayoutIssue[];
  readonly runtimeAlignmentWarnings: readonly string[];
  readonly specStatusInsights: readonly SpecStatusInsight[];
}

export interface CheckViolation {
  readonly code:
    | "UI"
    | "THRESHOLD"
    | "METADATA"
    | "INCOMPLETE_RUN"
    | "LAYOUT"
    | "DANGLING_SCENARIO"
    | "NEW_OPERATION_UNSPECIFIED"
    | "NEW_OPERATION_UNTESTED"
    | "RUNTIME_FAILURE"
    | "RUNTIME_ALIGNMENT";
  readonly message: string;
  readonly target?: string;
}

export interface CoverageCheckResult {
  readonly passed: boolean;
  readonly report: CoverageReport;
  readonly violations: readonly CheckViolation[];
  readonly warnings: readonly string[];
}
