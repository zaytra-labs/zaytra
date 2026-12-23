import { existsSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { globSync } from "glob";
import {
  Kind,
  parse as parseGraphql,
  print as printGraphql,
  type ObjectTypeDefinitionNode,
  type ObjectTypeExtensionNode,
} from "graphql";
import ts from "typescript";
import { parse as parseYaml } from "yaml";
import { discoverUnitsInRoot } from "../project-units.js";
import { nestWorkflows, appOperations } from "./declarations.js";
import { analyzeService, isGeneratedService } from "../service-generation/analyze.js";
import { loadCanonicalSpecs, PROJECT_LAYER } from "../specs/canonical.js";
import { ADMIN_SCHEMA_DIR, APP_MANIFEST_FILE, SERVICE_DECLARATION } from "../unit-conventions.js";
import { canonicalTestPath } from "./layout.js";
import type {
  CanonicalSpecSummary,
  DiscoveredUnitSummary,
  SpecScenarioRecord,
  SurfaceKind,
  SurfaceManifest,
  SurfaceOperation,
} from "./types.js";

const OPS_SCHEMA_DIR = "src/api/graphql-ops/schema";
const IGNORED_GRAPHQL_FIELDS = new Set(["_empty", "_entities", "_service"]);
const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);

export interface DiscoverSurfaceOptions {
  readonly service?: string;
}

function toPosix(path: string): string {
  return path.replaceAll("\\", "/");
}

function graphqlSurfaceKind(
  surface: "admin" | "ops",
  rootType: "Query" | "Mutation" | "Subscription",
): SurfaceKind | undefined {
  if (surface === "admin") {
    if (rootType === "Query") {
      return "graphql:admin:query";
    }
    if (rootType === "Mutation") {
      return "graphql:admin:mutation";
    }
    return "graphql:admin:subscription";
  }
  if (rootType === "Query") {
    return "graphql:ops:query";
  }
  if (rootType === "Mutation") {
    return "graphql:ops:mutation";
  }
  return undefined;
}

function collectGraphqlOperations(
  rootDir: string,
  unit: DiscoveredUnitSummary,
  schemaSubdir: string,
  surface: "admin" | "ops",
): SurfaceOperation[] {
  const schemaDir = join(unit.path, schemaSubdir);
  if (!existsSync(schemaDir)) {
    return [];
  }
  const files = globSync("**/*.graphql", {
    cwd: schemaDir,
    absolute: true,
    nodir: true,
  }).toSorted();

  return graphqlOperations(
    rootDir,
    unit,
    surface,
    files.map((file) => ({ file, document: parseGraphql(readFileSync(file, "utf8")) })),
  );
}
export function graphqlOperations(
  rootDir: string,
  unit: DiscoveredUnitSummary,
  surface: "admin" | "ops",
  documents: { file: string; document: ReturnType<typeof parseGraphql> }[],
) {
  const seen = new Set<string>();
  const operations: SurfaceOperation[] = [];
  const leaves = new Set(["String", "Boolean", "ID", "Float", "Int"]);
  for (const { document } of documents) {
    for (const def of document.definitions) {
      if (def.kind === Kind.SCALAR_TYPE_DEFINITION || def.kind === Kind.ENUM_TYPE_DEFINITION) {
        leaves.add(def.name.value);
      }
    }
  }
  for (const { file, document } of documents) {
    for (const definition of document.definitions) {
      if (
        definition.kind !== Kind.OBJECT_TYPE_DEFINITION &&
        definition.kind !== Kind.OBJECT_TYPE_EXTENSION
      ) {
        continue;
      }
      const typeDef = definition as ObjectTypeDefinitionNode | ObjectTypeExtensionNode;
      const typeName = typeDef.name.value;
      if (typeName !== "Query" && typeName !== "Mutation" && typeName !== "Subscription") {
        continue;
      }
      const kind = graphqlSurfaceKind(surface, typeName);
      if (!kind) {
        continue;
      }
      for (const field of typeDef.fields ?? []) {
        const fieldName = field.name.value;
        if (IGNORED_GRAPHQL_FIELDS.has(fieldName) || fieldName.startsWith("__")) {
          continue;
        }
        const id = surface === "ops" ? `ops:${typeName}.${fieldName}` : `${typeName}.${fieldName}`;
        if (seen.has(id)) {
          throw new Error("Duplicate operation " + id + " in " + file);
        }
        seen.add(id);

        const aliases = new Set<string>([`${typeName}.${fieldName}`, `${unit.name}.${fieldName}`]);
        if (surface === "ops") {
          aliases.add(`graphql:ops:${typeName}.${fieldName}`);
        } else {
          aliases.add(`graphql:admin:${typeName}.${fieldName}`);
        }
        aliases.delete(id);

        const args = (field.arguments ?? []).map((arg) => ({
          name: arg.name.value,
          type: printGraphql(arg.type),
        }));
        const returnType = printGraphql(field.type);

        operations.push({
          id,
          aliases: [...aliases].toSorted(),
          kind,
          unitKind: unit.kind,
          unitName: unit.name,
          name: fieldName,
          sourceFile: toPosix(relative(rootDir, file)),
          canonicalTestFile: canonicalTestPath({
            kind,
            unitKind: unit.kind,
            unitName: unit.name,
            name: fieldName,
          }),
          metadata: {
            surface,
            rootType: typeName,
            args,
            returnType,
            leaf: leaves.has(returnType.replace(/[[\]!]/g, "")),
          },
        });
      }
    }
  }

  return operations;
}

interface RawWorkflowInfo {
  readonly name: string;
  readonly className?: string;
  readonly execution?: string;
  readonly queue?: string;
  readonly authorization?: string;
  readonly commandRecovery?: string;
  readonly serviceAccess?: unknown;
}

function localWorkflowName(fullName: string, unitName: string): string {
  const prefix = `${unitName}.`;
  if (fullName.startsWith(prefix)) {
    return fullName.slice(prefix.length);
  }
  const appPrefix = `apps.${unitName}.`;
  if (fullName.startsWith(appPrefix)) {
    return fullName.slice(appPrefix.length);
  }
  const parts = fullName.split(".");
  return parts.at(-1) ?? fullName;
}

export function isInternalOnlyWorkflow(workflow: RawWorkflowInfo): boolean {
  const hasServiceAccess = workflow.serviceAccess !== undefined && workflow.serviceAccess !== null;
  const hasExternalAuth =
    workflow.authorization === "account" ||
    workflow.authorization === "operator" ||
    workflow.authorization === "tenant";
  return hasServiceAccess && !hasExternalAuth;
}

function collectWorkflowAndCapabilityOperations(
  rootDir: string,
  unit: DiscoveredUnitSummary,
): {
  workflows: SurfaceOperation[];
  schedules: SurfaceOperation[];
  capabilities: SurfaceOperation[];
} {
  const workflows: SurfaceOperation[] = [];
  const schedules: SurfaceOperation[] = [];
  const capabilities: SurfaceOperation[] = [];

  if (unit.kind === "service") {
    if (isGeneratedService(unit)) {
      const analysis = analyzeService(unit);
      const componentByWorkflow = new Map(
        analysis.workflows.map((entry) => [entry.workflow, entry.file]),
      );
      for (const workflow of analysis.declaration.workflows) {
        const shortName = localWorkflowName(workflow.name, unit.name);
        const sourceFile = toPosix(
          relative(
            rootDir,
            componentByWorkflow.get(workflow.name) ?? join(unit.path, "src/service.ts"),
          ),
        );
        workflows.push({
          id: workflow.name,
          aliases: [`workflow:${workflow.name}`],
          kind: "workflow",
          unitKind: "service",
          unitName: unit.name,
          name: shortName,
          sourceFile,
          canonicalTestFile: canonicalTestPath({
            kind: "workflow",
            unitKind: "service",
            unitName: unit.name,
            name: shortName,
          }),
          internal: isInternalOnlyWorkflow(workflow),
          metadata: {
            className: workflow.className,
            execution: workflow.execution,
            queue: "queue" in workflow ? workflow.queue : undefined,
            authorization: workflow.authorization,
          },
        });
      }
      for (const schedule of analysis.components.schedules) {
        const id = `schedule:${unit.name}.${schedule.key}`;
        schedules.push({
          id,
          aliases: [`${unit.name}.${schedule.key}`, schedule.name],
          kind: "schedule",
          unitKind: "service",
          unitName: unit.name,
          name: schedule.key,
          sourceFile: toPosix(relative(rootDir, schedule.file)),
          canonicalTestFile: canonicalTestPath({
            kind: "schedule",
            unitKind: "service",
            unitName: unit.name,
            name: schedule.key,
          }),
          metadata: { className: schedule.name },
        });
      }
    } else {
      const declarationPath = join(unit.path, SERVICE_DECLARATION);
      if (!existsSync(declarationPath)) {
        throw new Error("Missing runtime declaration: " + declarationPath);
      }
      {
        const declared = nestWorkflows(declarationPath, readFileSync(declarationPath, "utf8"));
        const sourceFile = toPosix(relative(rootDir, declarationPath));
        for (const workflow of declared) {
          const shortName = localWorkflowName(workflow.name, unit.name);
          workflows.push({
            id: workflow.name,
            aliases: [`workflow:${workflow.name}`],
            kind: "workflow",
            unitKind: "service",
            unitName: unit.name,
            name: shortName,
            sourceFile,
            canonicalTestFile: canonicalTestPath({
              kind: "workflow",
              unitKind: "service",
              unitName: unit.name,
              name: shortName,
            }),
            internal: isInternalOnlyWorkflow(workflow),
            metadata: {
              className: workflow.className,
              execution: workflow.execution,
              queue: workflow.queue,
              authorization: workflow.authorization,
              commandRecovery: workflow.commandRecovery,
            },
          });
        }
      }
    }

    // Scan Nest @Cron(...) decorators and registerSchedule(...) calls in service sources.
    schedules.push(
      ...collectCronSchedules(rootDir, unit, new Set(schedules.map((item) => item.id))),
    );
    return { workflows, schedules, capabilities };
  }

  const manifestPath = join(unit.path, APP_MANIFEST_FILE);
  if (existsSync(manifestPath)) {
    const manifest = appOperations(manifestPath, readFileSync(manifestPath, "utf8"));
    const sourceFile = toPosix(relative(rootDir, manifestPath));

    for (const wfKey of manifest.workflows.toSorted()) {
      const id = `apps.${unit.name}.${wfKey}`;
      workflows.push({
        id,
        aliases: [`workflow:${id}`, `${unit.name}.${wfKey}`],
        kind: "workflow",
        unitKind: "app",
        unitName: unit.name,
        name: wfKey,
        sourceFile,
        canonicalTestFile: canonicalTestPath({
          kind: "workflow",
          unitKind: "app",
          unitName: unit.name,
          name: wfKey,
        }),
      });
    }

    for (const capability of manifest.capabilities ?? []) {
      const operations = capability.operations.toSorted();
      for (const opName of operations) {
        const id = `app:${unit.name}:${capability.key}.${opName}`;
        capabilities.push({
          id,
          aliases: [`${unit.name}.${capability.key}.${opName}`, `apps.${unit.name}.${opName}`],
          kind: "app:capability",
          unitKind: "app",
          unitName: unit.name,
          name: opName,
          group: capability.key,
          sourceFile,
          canonicalTestFile: canonicalTestPath({
            kind: "app:capability",
            unitKind: "app",
            unitName: unit.name,
            name: opName,
            group: capability.key,
          }),
        });
      }
    }
  }

  return { workflows, schedules, capabilities };
}

function collectCronSchedules(
  rootDir: string,
  unit: DiscoveredUnitSummary,
  existingIds: ReadonlySet<string>,
): SurfaceOperation[] {
  const srcDir = join(unit.path, "src");
  if (!existsSync(srcDir)) {
    return [];
  }
  const files = globSync("**/*.ts", {
    cwd: srcDir,
    absolute: true,
    nodir: true,
    ignore: ["**/*.test.ts", "**/*.spec.ts", "**/__tests__/**", "**/generated/**", "**/dist/**"],
  }).toSorted();

  return scheduleOperations(rootDir, unit, existingIds, files, (file) =>
    readFileSync(file, "utf8"),
  );
}
export function scheduleOperations(
  rootDir: string,
  unit: DiscoveredUnitSummary,
  existingIds: ReadonlySet<string>,
  files: string[],
  read: (file: string) => string,
) {
  const seen = new Set(existingIds);
  const results: SurfaceOperation[] = [];

  for (const file of files) {
    const content = read(file);
    if (!content.includes("@Cron") && !content.includes("registerSchedule")) {
      continue;
    }
    const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
    const relFile = toPosix(relative(rootDir, file));

    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node)) {
        const className = node.name?.text ?? basename(file, ".ts");
        for (const member of node.members) {
          if (!ts.isMethodDeclaration(member)) {
            continue;
          }
          const decorators = ts.getDecorators(member) ?? [];
          for (const decorator of decorators) {
            if (!ts.isCallExpression(decorator.expression)) {
              continue;
            }
            const expr = decorator.expression.expression;
            if (!ts.isIdentifier(expr) || expr.text !== "Cron") {
              continue;
            }
            const methodName = ts.isIdentifier(member.name) ? member.name.text : "run";
            const shortName =
              methodName === "run" || methodName === "handle" ? className : methodName;
            const id = `schedule:${unit.name}.${shortName}`;
            if (seen.has(id)) {
              continue;
            }
            seen.add(id);
            const expressionArg = decorator.expression.arguments[0];
            const cronExpression =
              expressionArg && ts.isStringLiteralLike(expressionArg)
                ? expressionArg.text
                : undefined;
            results.push({
              id,
              aliases: [`${unit.name}.${shortName}`, `${className}.${methodName}`],
              kind: "schedule",
              unitKind: unit.kind,
              unitName: unit.name,
              name: shortName,
              sourceFile: relFile,
              canonicalTestFile: canonicalTestPath({
                kind: "schedule",
                unitKind: unit.kind,
                unitName: unit.name,
                name: shortName,
              }),
              metadata: {
                className,
                methodName,
                ...(cronExpression ? { cron: cronExpression } : {}),
              },
            });
          }
        }
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "registerSchedule" &&
        node.arguments[0] &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        const scheduleName = node.arguments[0].text;
        const id = `schedule:${unit.name}.${scheduleName}`;
        if (!seen.has(id)) {
          seen.add(id);
          results.push({
            id,
            aliases: [`${unit.name}.${scheduleName}`],
            kind: "schedule",
            unitKind: unit.kind,
            unitName: unit.name,
            name: scheduleName,
            sourceFile: relFile,
            canonicalTestFile: canonicalTestPath({
              kind: "schedule",
              unitKind: unit.kind,
              unitName: unit.name,
              name: scheduleName,
            }),
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  return results;
}

function collectHttpOperations(rootDir: string, unit: DiscoveredUnitSummary): SurfaceOperation[] {
  const candidates = globSync("{docs,src/api}/**/*.openapi.{yaml,yml}", {
    cwd: unit.path,
    absolute: true,
    nodir: true,
    ignore: ["**/*.overrides.yaml", "**/*.overrides.yml"],
  }).toSorted();

  return httpOperations(rootDir, unit, candidates, (file) => readFileSync(file, "utf8"));
}
export function httpOperations(
  rootDir: string,
  unit: DiscoveredUnitSummary,
  candidates: string[],
  read: (file: string) => string,
) {
  const seen = new Set<string>();
  const operations: SurfaceOperation[] = [];
  for (const file of candidates) {
    const parsed = parseYaml(read(file)) as {
      paths?: Record<
        string,
        Record<string, { operationId?: string; tags?: string[]; summary?: string }>
      >;
    } | null;
    if (!parsed?.paths || typeof parsed.paths !== "object" || Array.isArray(parsed.paths)) {
      throw new Error("Missing OpenAPI paths: " + file);
    }
    const sourceFile = toPosix(relative(rootDir, file));
    for (const [routePath, pathItem] of Object.entries(parsed.paths)) {
      if (
        !pathItem ||
        typeof pathItem !== "object" ||
        "$ref" in pathItem ||
        Array.isArray(pathItem)
      ) {
        throw new Error("Expected an inline OpenAPI path item: " + routePath + " in " + file);
      }
      for (const [method, operation] of Object.entries(pathItem)) {
        if (!HTTP_METHODS.has(method.toLowerCase())) {
          continue;
        }
        if (!operation || typeof operation !== "object" || Array.isArray(operation)) {
          throw new Error("Invalid OpenAPI operation: " + method + " " + routePath + " in " + file);
        }
        const upperMethod = method.toUpperCase();
        const id = `http:${unit.name}:${upperMethod} ${routePath}`;
        if (seen.has(id)) {
          throw new Error("Duplicate operation " + id + " in " + file);
        }
        seen.add(id);

        const group =
          Array.isArray(operation.tags) && typeof operation.tags[0] === "string"
            ? operation.tags[0]
            : (routePath.split("/").find(Boolean) ?? "http");
        const operationId =
          typeof operation.operationId === "string" ? operation.operationId : undefined;
        const aliases = [`${upperMethod} ${routePath}`];
        if (operationId) {
          aliases.push(operationId);
        }

        operations.push({
          id,
          aliases,
          kind: "http",
          unitKind: unit.kind,
          unitName: unit.name,
          name: operationId ?? `${upperMethod} ${routePath}`,
          group,
          sourceFile,
          canonicalTestFile: canonicalTestPath({
            kind: "http",
            unitKind: unit.kind,
            unitName: unit.name,
            name: operationId ?? routePath,
            group,
          }),
          metadata: {
            method: upperMethod,
            path: routePath,
            ...(operationId ? { operationId } : {}),
            tag: group,
          },
        });
      }
    }
  }

  return operations;
}

function inferSpecService(specPath: string, declaredService?: string): string | undefined {
  if (declaredService) {
    return declaredService;
  }
  const normalized = toPosix(specPath);
  const serviceMatch = normalized.match(/^specs\/canonical\/services\/([^/]+)\//);
  if (serviceMatch) {
    return serviceMatch[1];
  }
  const appMatch = normalized.match(/^specs\/canonical\/apps\/([^/]+)\//);
  if (appMatch) {
    return appMatch[1];
  }
  return undefined;
}

function collectSpecsAndScenarios(
  rootDir: string,
  filterService?: string,
): { specs: CanonicalSpecSummary[]; scenarios: SpecScenarioRecord[] } {
  if (!existsSync(join(rootDir, PROJECT_LAYER.directory))) {
    return { specs: [], scenarios: [] };
  }
  const canonicalSpecs = loadCanonicalSpecs(rootDir).filter((spec) => spec.layer === PROJECT_LAYER);

  const specs: CanonicalSpecSummary[] = [];
  const scenarios: SpecScenarioRecord[] = [];

  for (const spec of canonicalSpecs) {
    const relPath = toPosix(relative(rootDir, spec.path));
    const service = inferSpecService(relPath, spec.frontmatter.service);
    if (filterService && service !== filterService) {
      continue;
    }
    const retired = spec.frontmatter.status === "retired";
    const api = Array.isArray(spec.frontmatter.api)
      ? spec.frontmatter.api.map((entry) => String(entry).trim()).filter(Boolean)
      : [];
    const tags = Array.isArray(spec.frontmatter.tags)
      ? spec.frontmatter.tags.map((entry) => String(entry).trim()).filter(Boolean)
      : [];
    const scenarioIds = spec.requirements.flatMap((requirement) => requirement.scenarioIds);

    specs.push({
      id: spec.frontmatter.id,
      type: spec.frontmatter.type,
      title: spec.frontmatter.title,
      path: relPath,
      status: spec.frontmatter.status,
      service,
      api,
      tags,
      requirementCount: spec.requirements.length,
      scenarioIds,
      retired,
    });

    for (const requirement of spec.requirements) {
      for (const scenario of requirement.scenarios) {
        scenarios.push({
          id: scenario.id,
          title: scenario.title,
          requirementId: requirement.id,
          specId: spec.frontmatter.id,
          specTitle: spec.frontmatter.title,
          specPath: relPath,
          specStatus: spec.frontmatter.status,
          service,
          retired,
        });
      }
    }
  }

  return {
    specs: specs.toSorted((a, b) => a.path.localeCompare(b.path)),
    scenarios: scenarios.toSorted((a, b) => a.id.localeCompare(b.id)),
  };
}

/**
 * Discovers the complete surface inventory of a Zaytra project: GraphQL Admin & Ops operations,
 * workflows, schedules, OpenAPI HTTP routes, App capabilities, and canonical spec scenarios.
 */
export async function discoverSurfaceManifest(
  rootDir: string,
  options: DiscoverSurfaceOptions = {},
): Promise<SurfaceManifest> {
  const allUnits = discoverUnitsInRoot(rootDir).filter(
    (unit) => unit.kind !== "service" || unit.name !== "bootstrap",
  );
  if (options.service && !allUnits.some((u) => u.name === options.service)) {
    throw new Error("Unknown service or App: " + options.service);
  }
  const units = options.service
    ? allUnits.filter((unit) => unit.name === options.service)
    : allUnits;

  const operations: SurfaceOperation[] = [];
  for (const unit of units) {
    operations.push(...collectGraphqlOperations(rootDir, unit, ADMIN_SCHEMA_DIR, "admin"));
    if (unit.kind === "service") {
      operations.push(...collectGraphqlOperations(rootDir, unit, OPS_SCHEMA_DIR, "ops"));
    }
    const runtimeOps = collectWorkflowAndCapabilityOperations(rootDir, unit);
    operations.push(...runtimeOps.workflows, ...runtimeOps.schedules, ...runtimeOps.capabilities);
    operations.push(...collectHttpOperations(rootDir, unit));
  }

  const orderedOperations = operations.toSorted((left, right) => {
    if (left.unitName !== right.unitName) {
      return left.unitName.localeCompare(right.unitName);
    }
    if (left.kind !== right.kind) {
      return left.kind.localeCompare(right.kind);
    }
    return left.id.localeCompare(right.id);
  });

  const { specs, scenarios } = collectSpecsAndScenarios(rootDir, options.service);

  return {
    version: 1,
    units,
    operations: orderedOperations,
    specs,
    scenarios,
  };
}

export function selectService(manifest: SurfaceManifest, service: string): SurfaceManifest {
  const units = manifest.units.filter((unit) => unit.name === service);
  if (!units.length) {
    throw new Error("Unknown service or App: " + service);
  }
  return {
    ...manifest,
    units,
    operations: manifest.operations.filter((op) => op.unitName === service),
    specs: manifest.specs.filter((spec) => spec.service === service),
    scenarios: manifest.scenarios.filter((sc) => sc.service === service),
  };
}
