import { buildOperationLookup, resolveOperationsForRef } from "./operation-index.js";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { canonicalQueryPath, toPascalCase } from "./layout.js";
import type { SpecScenarioRecord, SurfaceManifest, SurfaceOperation } from "./types.js";

export interface ScaffoldOptions {
  readonly force?: boolean;
  readonly dryRun?: boolean;
  readonly withQuery?: boolean;
}

export interface ScaffoldFileOutput {
  readonly path: string;
  readonly content: string;
  readonly written: boolean;
}

export interface ScaffoldResult {
  readonly operation: SurfaceOperation;
  readonly linkedSpecIds: readonly string[];
  readonly files: readonly ScaffoldFileOutput[];
}

function findMatchingOperation(
  manifest: SurfaceManifest,
  target: string,
): SurfaceOperation | undefined {
  const index = buildOperationLookup(manifest.operations);
  const direct = resolveOperationsForRef(target, index)[0];
  if (direct) {
    return direct;
  }
  const bySpec = manifest.specs.find((spec) => spec.id === target);
  if (bySpec) {
    for (const apiRef of bySpec.api) {
      const fromSpec = resolveOperationsForRef(apiRef, index, bySpec.service)[0];
      if (fromSpec) {
        return fromSpec;
      }
    }
  }
  return undefined;
}

function linkedScenariosForOperation(
  manifest: SurfaceManifest,
  operation: SurfaceOperation,
): { specIds: string[]; scenarios: SpecScenarioRecord[] } {
  const index = buildOperationLookup(manifest.operations);
  const matchedSpecs = manifest.specs.filter(
    (spec) =>
      !spec.retired &&
      spec.api.some(
        (entry) => resolveOperationsForRef(entry, index, spec.service)[0]?.id === operation.id,
      ),
  );
  const specIds = matchedSpecs.map((spec) => spec.id);
  const specIdSet = new Set(specIds);
  const scenarios = manifest.scenarios.filter(
    (scenario) => !scenario.retired && specIdSet.has(scenario.specId),
  );
  return { specIds, scenarios };
}

function testingFixtureImportPath(rootDir: string, testFilePath: string): string | undefined {
  const fixtureFile = join(rootDir, "e2e/fixtures/testing.ts");
  if (!existsSync(fixtureFile)) {
    return undefined;
  }
  const rel = relative(
    dirname(join(rootDir, testFilePath)),
    join(rootDir, "e2e/fixtures/testing.js"),
  ).replaceAll("\\", "/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

function renderSpecFile(
  rootDir: string,
  operation: SurfaceOperation,
  scenarios: readonly SpecScenarioRecord[],
): string {
  const testingImport = testingFixtureImportPath(rootDir, operation.canonicalTestFile);
  const lines: string[] = [];

  if (testingImport) {
    lines.push(`import { describeSurface, zaytraTest } from "${testingImport}";`);
  } else {
    lines.push('import { test } from "@playwright/test";');
  }
  lines.push("");

  const surfaceMeta: string[] = [
    `${operation.unitKind}: ${JSON.stringify(operation.unitName)}`,
    `surface: ${JSON.stringify(operation.id)}`,
  ];
  if (operation.kind === "workflow") {
    surfaceMeta.push(`workflows: [${JSON.stringify(operation.id)}]`);
  }

  if (testingImport) {
    lines.push(`describeSurface({ ${surfaceMeta.join(", ")} }, () => {`);
  } else {
    lines.push(
      `test.describe(${JSON.stringify(operation.id)}, { annotation: [{ type: "zaytra:surface", description: ${JSON.stringify(operation.id)} }] }, () => {`,
    );
  }

  if (scenarios.length > 0) {
    for (const scenario of scenarios) {
      const title = scenario.title || `verifies ${scenario.requirementId}`;
      if (testingImport) {
        lines.push("  zaytraTest.fixme(");
        lines.push("    {");
        lines.push(`      sc: ${JSON.stringify(scenario.id)},`);
        lines.push(`      title: ${JSON.stringify(title)},`);
        lines.push("    },");
        lines.push("    async ({}) => {");
        lines.push(`      // Arrange, act, and assert ${scenario.id} (${scenario.specPath}).`);
        lines.push('      throw new Error("Implement the scenario before enabling this test");');
        lines.push("    },");
        lines.push("  );");
      } else {
        lines.push(`  test.fixme(${JSON.stringify(`${scenario.id} ${title}`)}, async ({}) => {`);
        lines.push(`    // Arrange, act, and assert ${scenario.id} (${scenario.specPath}).`);
        lines.push('    throw new Error("Implement the scenario before enabling this test");');
        lines.push("  });");
      }
      lines.push("");
    }
  } else {
    const defaultCases: readonly { title: string; aspect: string }[] = [
      { title: `executes ${operation.id} with valid input`, aspect: "happy-path" },
      {
        title: `rejects unauthenticated access to ${operation.id}`,
        aspect: "auth-unauthenticated",
      },
      { title: `enforces tenant isolation for ${operation.id}`, aspect: "tenant-isolation" },
    ];
    for (const item of defaultCases) {
      if (testingImport) {
        lines.push("  zaytraTest.fixme(");
        lines.push("    {");
        lines.push(`      title: ${JSON.stringify(item.title)},`);
        lines.push(`      aspect: ${JSON.stringify(item.aspect)},`);
        lines.push("    },");
        lines.push("    async ({}) => {");
        lines.push("      // Link a canonical scenario ID (SC-xxxx) once specified.");
        lines.push('      throw new Error("Implement the scenario before enabling this test");');
        lines.push("    },");
        lines.push("  );");
      } else {
        lines.push(
          `  test.fixme(${JSON.stringify(item.title)}, { annotation: [{ type: "zaytra:aspect", description: ${JSON.stringify(item.aspect)} }] }, async ({}) => {`,
        );
        lines.push("    // Link a canonical scenario ID (SC-xxxx) once specified.");
        lines.push('    throw new Error("Implement the scenario before enabling this test");');
        lines.push("  });");
      }
      lines.push("");
    }
  }

  if (lines.at(-1) === "") {
    lines.pop();
  }
  lines.push("});");
  lines.push("");
  return lines.join("\n");
}

function renderGraphqlDocument(operation: SurfaceOperation): string {
  const rootType = String(operation.metadata?.rootType ?? "Query").toLowerCase();
  const opName = toPascalCase(operation.name);
  const rawArgs = (operation.metadata?.args ?? []) as readonly { name: string; type: string }[];
  const variableDecl =
    rawArgs.length > 0 ? `(${rawArgs.map((arg) => `$${arg.name}: ${arg.type}`).join(", ")})` : "";
  const argPass =
    rawArgs.length > 0 ? `(${rawArgs.map((arg) => `${arg.name}: $${arg.name}`).join(", ")})` : "";

  return [
    `${rootType} ${opName}${variableDecl} {`,
    `  ${operation.name}${argPass}${operation.metadata?.leaf ? "" : " { __typename }"}`,
    "}",
    "",
  ].join("\n");
}

/** Generates a canonical E2E test file (and optional GraphQL document) for a discovered surface. */
export function scaffoldSurfaceTest(
  rootDir: string,
  manifest: SurfaceManifest,
  target: string,
  options: ScaffoldOptions = {},
): ScaffoldResult {
  const operation = findMatchingOperation(manifest, target);
  if (!operation) {
    throw new Error(
      `Unknown surface operation or spec '${target}'. Run 'zaytra test inventory' to list discovered targets.`,
    );
  }

  const { specIds, scenarios } = linkedScenariosForOperation(manifest, operation);
  const files: ScaffoldFileOutput[] = [];

  const testContent = renderSpecFile(rootDir, operation, scenarios);
  const planned = [{ path: operation.canonicalTestFile, content: testContent }];
  if (options.withQuery && operation.kind.startsWith("graphql:")) {
    planned.push({
      path: canonicalQueryPath(operation),
      content: renderGraphqlDocument(operation),
    });
  }
  if (!options.dryRun && !options.force) {
    const conflict = planned.find((file) => existsSync(join(rootDir, file.path)));
    if (conflict) {
      throw new Error(`File already exists: ${conflict.path} (pass --force to overwrite)`);
    }
  }
  for (const file of planned) {
    if (!options.dryRun) {
      const targetPath = join(rootDir, file.path);
      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, file.content, { flag: options.force ? "w" : "wx" });
    }
    files.push({ ...file, written: !options.dryRun });
  }
  return {
    operation,
    linkedSpecIds: specIds,
    files,
  };
}
