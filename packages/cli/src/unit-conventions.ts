import { analyzeService, isGeneratedService } from "./service-generation/analyze.js";
import { hash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { getProject, importSourceModule, type Project } from "./project.js";
import type { ProjectUnit, ProjectUnitKind } from "./project-units.js";

/**
 * Fixed structure of a service and an App. The CLI derives from it the build, codegen, assets, subgraph
 * export and migrations; a unit has no build configuration files of its own.
 */
export const SERVICE_ENTRY = "src/runtime.ts";
export const SERVICE_DECLARATION = "src/runtime-declaration.ts";
export const APP_ENTRY = "src/index.ts";
export const APP_MANIFEST_FILE = "app.manifest.ts";
export const ADMIN_GRAPHQL_DIR = "src/api/graphql-admin";
export const ADMIN_SCHEMA_DIR = `${ADMIN_GRAPHQL_DIR}/schema`;
export const ADMIN_GENERATED_DIR = `${ADMIN_GRAPHQL_DIR}/generated`;
export const FILTERS_CODEGEN_FILE = `${ADMIN_GRAPHQL_DIR}/filters.codegen.ts`;
export const GENERATED_FILTERS_FILE = `${ADMIN_SCHEMA_DIR}/__generated__/filters.graphql`;
export const OPENAPI_FILE = "src/api/openapi.ts";
export const MIGRATIONS_DIR = "migrations";

/** Directories of a built unit relative to its build directory. */
export const DIST_SCHEMA_DIR = "schema";
export const DIST_SHARED_SCHEMA_DIR = `${DIST_SCHEMA_DIR}/__shared__`;
export const DIST_MIGRATIONS_DIR = "migrations";

/** Unit entry source. */
export function unitEntrySource(unit: ProjectUnit): string {
  return isGeneratedService(unit)
    ? join(unit.path, "src/generated/runtime.ts")
    : join(unit.path, unit.kind === "app" ? APP_ENTRY : SERVICE_ENTRY);
}

/** Name of the built entry: bootstrap loads a service's `runtime.js`, the `apps` service loads an App's `index.js`. */
export function unitEntryFile(kind: ProjectUnitKind): string {
  return kind === "app" ? "index.js" : "runtime.js";
}

/**
 * Unit build directory: the unit's `dist/` in the framework monorepo, `.zaytra/build/services/<name>/` and
 * `.zaytra/build/apps/<code>/` in a client project.
 */
export function unitBuildDir(unit: ProjectUnit, project: Project = getProject()): string {
  return project.framework
    ? join(unit.path, "dist")
    : join(project.buildDir, unit.kind === "app" ? "apps" : "services", unit.name);
}

/** A unit publishes an Admin subgraph when it has an SDL directory. */
export function hasAdminSubgraph(unitPath: string): boolean {
  return existsSync(join(unitPath, ADMIN_SCHEMA_DIR));
}

function graphqlFiles(directory: string): string[] {
  return readdirSync(directory)
    .filter((file) => file.endsWith(".graphql"))
    .sort()
    .map((file) => join(directory, file));
}

/**
 * Shared SDL attached to each subgraph: scalars, `Node`, `UserError`, `PageInfo` and
 * reference enums. In the monorepo it is taken from the source packages, on the client side from `dist/graphql/`
 * of the `zaytra` package. Local copies of these definitions in units are forbidden.
 */
export function sharedSchemaFiles(project: Project = getProject()): string[] {
  if (project.packageDir) {
    return graphqlFiles(join(project.packageDir, "dist", "graphql"));
  }
  return [
    join(project.root, "packages", "graphql-admin-foundation", "graphql", "foundation.graphql"),
    ...graphqlFiles(join(project.root, "packages", "reference-data", "graphql")),
  ];
}

/** Codegen, subgraph export and runtime assets must include the same additional SDL files. */
export function adminSchemaSources(unit: ProjectUnit, project: Project) {
  const shared = hasAdminSubgraph(unit.path) ? sharedSchemaFiles(project) : [];
  const external =
    unit.kind === "service" && existsSync(join(unit.path, "src/service.ts"))
      ? analyzeService(unit).externalSdl
      : [];
  const localDirectory = join(unit.path, ADMIN_SCHEMA_DIR) + sep;
  return {
    shared,
    external: [...new Set(external)].filter(
      (file) =>
        !shared.includes(file) && !(file.startsWith(localDirectory) && file.endsWith(".graphql")),
    ),
  };
}

/** Unit migration journal schema: the service name (`-` → `_`) or `app_<code>` for an App. */
export function migrationsSchemaName(unit: { kind: ProjectUnitKind; name: string }): string {
  const name = unit.name.replace(/-/g, "_");
  return unit.kind === "app" ? `app_${name}` : name;
}

/** Read build metadata without executing generated customer services. */
export async function readUnitDeclaration(unit: ProjectUnit) {
  if (isGeneratedService(unit)) {
    return analyzeService(unit);
  }
  const declarationPath = join(unit.path, SERVICE_DECLARATION);
  if (unit.kind === "app" || !existsSync(declarationPath)) {
    return undefined;
  }
  // Dev reuses the process across edits. Reload changed declarations without reloading dependencies.
  const revision = hash("sha256", readFileSync(declarationPath));
  const module = await importSourceModule<{
    runtimeDeclaration?: import("@zaytra/service-config/platform").PlatformServiceDeclaration;
  }>(declarationPath, revision);
  const declaration = module.runtimeDeclaration;
  if (!declaration) {
    return undefined;
  }
  return {
    declaration,
    workflows: declaration.workflows.map(({ name, className }) => ({
      name: className,
      workflow: name,
      file: declarationPath,
    })),
  };
}
