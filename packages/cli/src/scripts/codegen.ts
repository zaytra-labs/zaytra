#!/usr/bin/env tsx

/**
 * GraphQL codegen by unit structure.
 *
 * For each service and App with the `src/api/graphql-admin/schema/` directory:
 * 1. `filters.codegen.ts` (if present) is turned into `schema/__generated__/filters.graphql`;
 * 2. the shared SDL and the unit SDL produce `src/api/graphql-admin/generated/{types,schemas}.ts`.
 *
 * The configuration is the same for all units; a unit has no `codegen.ts` of its own.
 */

import { generateProjectServices } from "../service-generation/generate.js";
import { isGeneratedService } from "../service-generation/analyze.js";
import { generate } from "@graphql-codegen/cli";
import type { Types } from "@graphql-codegen/plugin-helpers";
import type { GraphQLFilterDefinition } from "@zaytra/drizzle-query";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import {
  getProject,
  importKernel,
  importSourceModule,
  kernelSpecifier,
  type Project,
} from "../project.js";
import { discoverProjectUnits, type ProjectUnit } from "../project-units.js";
import {
  ADMIN_GENERATED_DIR,
  ADMIN_SCHEMA_DIR,
  FILTERS_CODEGEN_FILE,
  GENERATED_FILTERS_FILE,
  adminSchemaSources,
  hasAdminSubgraph,
} from "../unit-conventions.js";

// A subgraph returns the same temporal strings that clients receive.
const scalars = {
  BigInt: "string",
  DateTime: "string",
  CalendarDate: "string",
  LocalDateTime: "string",
  Decimal: "string",
  Email: "string",
  JSON: "Record<string, unknown>",
  URL: "string",
  // Multipart upload (graphql-upload-minimal): the resolver receives a file promise.
  Upload: {
    input: 'Promise<import("graphql-upload-minimal").FileUpload>',
    output: "never",
  },
};

const scalarSchemas = {
  BigInt: "z.string()",
  DateTime: "temporal.instantSchema",
  CalendarDate: "temporal.calendarDateSchema",
  LocalDateTime: "temporal.localDateTimeSchema",
  Decimal: "z.string()",
  Email: "z.string().email()",
  JSON: "z.record(z.string(), z.unknown())",
  URL: "z.string().url()",
  Upload: 'z.custom<Promise<import("graphql-upload-minimal").FileUpload>>()',
};

/**
 * Reference SDL enums map to the package values, not to generated copies: on the client side
 * `zaytra/reference-data`, in the monorepo `@zaytra/reference-data` (D1).
 */
function enumValues(project = getProject()): Record<string, string> {
  return { LocaleCode: `${kernelSpecifier("reference-data", project)}#LocaleCode` };
}

/**
 * `useTypeImports` (needed for the client project's `verbatimModuleSyntax`) makes the import of external enums
 * type-only, and `types.ts` re-exports them for `schemas.ts`, where `z.enum` needs the enum object.
 * The import of external enums is turned back into a regular one.
 */
function restoreEnumValueImports(typesFile: string, project: Project): void {
  let source = readFileSync(typesFile, "utf8");
  for (const [name, target] of Object.entries(enumValues(project))) {
    const [specifier] = target.split("#");
    source = source.replace(
      `import type { ${name} } from '${specifier}';`,
      `import { ${name} } from '${specifier}';`,
    );
  }
  source = source.replaceAll("../../../generated/service.js", "#service");
  writeFileSync(typesFile, source);
}

/**
 * The `zodv4` preset of `graphql-codegen-typescript-validation-schema` annotates input schemas as
 * `z.ZodObject<Properties<T>>`, which does not accept nested `z.lazy(...).nullish()` fields with zod
 * 4. The annotation is replaced with `z.ZodType<T>`: callers only parse with these schemas.
 */
function annotateValidationSchemas(schemasFile: string, project: Project): void {
  const source = readFileSync(schemasFile, "utf8")
    .replace(/\ntype Properties<T> = \{\n[^}]*\};\n/, "\n")
    .replace(/z\.ZodObject<Properties<(types\.\w+)>>/g, "z.ZodType<$1>");
  const helpers = source.includes("temporal.")
    ? `import * as temporal from '${kernelSpecifier("drizzle", project)}'\n`
    : "";
  writeFileSync(schemasFile, helpers + source);
}

/** Resolvers context: a service has its own `ServiceContext`, an App has the Apps host context. */
function contextType(kind: ProjectUnit["kind"], project: Project): string {
  return kind === "app"
    ? `${kernelSpecifier("app-sdk", project)}#AppGraphQLHandlerContext`
    : "../../../context/types.js#ServiceContext";
}

export function codegenConfig(
  unit: ProjectUnit,
  project = getProject(),
): Types.Config & { cwd: string } {
  const { shared, external } = adminSchemaSources(unit, project);
  const schema = [...shared, ...external, join(unit.path, ADMIN_SCHEMA_DIR, "**/*.graphql")];

  return {
    cwd: unit.path,
    overwrite: true,
    silent: true,
    schema,
    generates: {
      [join(unit.path, ADMIN_GENERATED_DIR, "types.ts")]: {
        plugins: ["typescript", "typescript-resolvers"],
        config: {
          useIndexSignature: true,
          useTypeImports: true,
          federation: true,
          contextType: isGeneratedService(unit)
            ? "../../../generated/service.js#ServiceContext"
            : contextType(unit.kind, project),
          avoidOptionals: {
            field: true,
            inputValue: false,
            object: false,
            defaultValue: false,
          },
          scalars,
          defaultScalarType: "string",
          enumValues: enumValues(project),
        },
      },
      [join(unit.path, ADMIN_GENERATED_DIR, "schemas.ts")]: {
        plugins: ["graphql-codegen-typescript-validation-schema"],
        config: {
          schema: "zodv4",
          importFrom: "./types.js",
          // A namespace import is a value: `verbatimModuleSyntax` does not require splitting types and enums.
          schemaNamespacedImportName: "types",
          withObjectType: false,
          directives: {
            constraint: {
              minLength: "min",
              maxLength: "max",
              pattern: "regex",
            },
          },
          scalarSchemas,
          defaultScalarTypeSchema: "z.string()",
          enumValues: enumValues(project),
        },
      },
    },
  };
}

async function generateFilters(unit: ProjectUnit, project: Project): Promise<void> {
  const source = join(unit.path, FILTERS_CODEGEN_FILE);
  if (!existsSync(source)) {
    return;
  }

  // The same drizzle-query instance that the project's `filters.codegen.ts` imports.
  const { renderGraphQLFilters } = await importKernel<typeof import("@zaytra/drizzle-query")>(
    "drizzle",
    project,
  );
  const module = await importSourceModule<{ default?: readonly GraphQLFilterDefinition[] }>(source);
  if (!Array.isArray(module.default)) {
    throw new Error(`${FILTERS_CODEGEN_FILE} must default-export defineGraphQLFilters([...])`);
  }

  const output = join(unit.path, GENERATED_FILTERS_FILE);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, renderGraphQLFilters(module.default), "utf-8");
}

interface CodegenResult {
  unit: string;
  success: boolean;
  error?: string;
}

async function runCodegenForUnit(
  unit: ProjectUnit,
  project = getProject(),
): Promise<CodegenResult> {
  try {
    if (
      unit.kind === "service" &&
      existsSync(join(unit.path, "src/api/graphql-ops/schema")) &&
      isGeneratedService(unit)
    ) {
      const dir = join(unit.path, "src/api/graphql-ops");
      await generate(
        {
          cwd: unit.path,
          silent: true,
          overwrite: true,
          schema: join(dir, "schema/**/*.graphql"),
          generates: {
            [join(dir, "generated/types.ts")]: {
              plugins: ["typescript", "typescript-resolvers"],
              config: {
                useTypeImports: true,
                federation: true,
                useIndexSignature: true,
                contextType: "../../../generated/service.js#ServiceContext",
              },
            },
          },
        },
        true,
      );
    }
    if (!hasAdminSubgraph(unit.path)) {
      return { unit: unit.name, success: true };
    }
    await generateFilters(unit, project);
    await generate(codegenConfig(unit, project), true);
    restoreEnumValueImports(join(unit.path, ADMIN_GENERATED_DIR, "types.ts"), project);
    annotateValidationSchemas(join(unit.path, ADMIN_GENERATED_DIR, "schemas.ts"), project);
    return { unit: unit.name, success: true };
  } catch (error: any) {
    return { unit: unit.name, success: false, error: error.message ?? String(error) };
  }
}

export async function runCodegen(target?: string) {
  const project = getProject();
  console.log("🔧 Generating GraphQL TypeScript types\n");

  generateProjectServices(getProject(), target ? [target] : undefined);
  const units = discoverProjectUnits(getProject()).filter(
    (unit) =>
      hasAdminSubgraph(unit.path) || existsSync(join(unit.path, "src/api/graphql-ops/schema")),
  );
  const selected = target ? units.filter((unit) => unit.name === target) : units;

  if (
    target &&
    selected.length === 0 &&
    !discoverProjectUnits().some((unit) => unit.name === target && isGeneratedService(unit))
  ) {
    console.error(`❌ Unknown unit: ${target}`);
    console.log(`   Available: ${units.map((unit) => unit.name).join(", ")}`);
    process.exitCode = 1;
    return;
  }

  let success = 0;
  let failed = 0;

  for (const unit of selected) {
    const result = await runCodegenForUnit(unit, project);

    if (result.success) {
      console.log(`✅ ${result.unit}`);
      success++;
    } else {
      console.error(`❌ ${result.unit}: ${result.error}`);
      failed++;
    }
  }

  console.log(`\n${success} generated, ${failed} failed`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

/** New-format services generate GraphQL types before bundling and type checking. */
export async function generateServiceGraphql(
  unit: ProjectUnit,
  project = getProject(),
): Promise<void> {
  if (
    !isGeneratedService(unit) ||
    (!hasAdminSubgraph(unit.path) && !existsSync(join(unit.path, "src/api/graphql-ops/schema")))
  ) {
    return;
  }
  const result = await runCodegenForUnit(unit, project);
  if (!result.success) {
    throw new Error(`${unit.name}: ${result.error}`);
  }
}
