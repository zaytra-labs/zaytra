import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import {
  PlatformManifestSchema,
  ProjectManifestSchema,
  type PlatformManifest,
  type PlatformManifestUnit,
  type ProjectManifest,
} from "@zaytra/service-config/platform";
import { workflowClassRegistry } from "./service-generation/workflow-classes.js";
import { subgraphName } from "./federation-names.js";
import { getProject, type Project } from "./project.js";
import { discoverProjectUnits, type ProjectUnit } from "./project-units.js";
import { builtEntryPath } from "./scripts/build-services.js";
import {
  DIST_MIGRATIONS_DIR,
  DIST_SCHEMA_DIR,
  MIGRATIONS_DIR,
  hasAdminSubgraph,
  migrationsSchemaName,
  readUnitDeclaration,
  sharedSchemaFiles,
  unitBuildDir,
} from "./unit-conventions.js";

/** Built unit: source directory, entry and assets directory (`schema/`, `migrations/`). */
export interface BuiltUnit {
  readonly unit: ProjectUnit;
  readonly entry: string;
  readonly assets: string;
}

async function manifestUnits(
  units: readonly BuiltUnit[],
  manifestDir: string,
  platformManifest?: string,
): Promise<{
  services: Record<string, PlatformManifestUnit>;
  apps: Record<string, PlatformManifestUnit>;
}> {
  const path = (target: string) => relative(manifestDir, target).split(sep).join("/");
  // Dev builds go directly through the manifest, including services with a handwritten runtime.
  const register = workflowClassRegistry(manifestDir, platformManifest);
  const metadata = await Promise.all(units.map(({ unit }) => readUnitDeclaration(unit)));
  const entries = units.map(
    ({ unit, entry, assets }, index): [ProjectUnit, PlatformManifestUnit] => {
      const { declaration, workflows = [] } = metadata[index] ?? {};
      register(workflows);
      const workflowClasses = workflows.map(({ name }) => name).toSorted();
      return [
        unit,
        {
          entry: path(entry),
          assets: path(assets),
          ...(workflowClasses.length ? { workflowClasses } : {}),
          ...(existsSync(join(unit.path, MIGRATIONS_DIR))
            ? {
                migrations: {
                  dir: path(join(assets, DIST_MIGRATIONS_DIR)),
                  schema: migrationsSchemaName(unit),
                  database: declaration?.migrations?.database ?? "service",
                },
              }
            : {}),
          ...(unit.kind === "service" && existsSync(join(unit.path, "src/api/graphql-ops/schema"))
            ? {
                opsSubgraph: { name: unit.name + "-ops", schema: path(join(assets, "schema-ops")) },
              }
            : {}),
          ...(hasAdminSubgraph(unit.path)
            ? {
                subgraph: {
                  name: subgraphName(unit, "admin"),
                  schema: path(join(assets, DIST_SCHEMA_DIR)),
                },
              }
            : {}),
        },
      ];
    },
  );
  const byKind = (kind: ProjectUnit["kind"]) =>
    Object.fromEntries(
      entries
        .filter(([unit]) => unit.kind === kind)
        .sort(([left], [right]) => left.name.localeCompare(right.name))
        .map(([unit, entry]) => [unit.name, entry]),
    );
  return { services: byKind("service"), apps: byKind("app") };
}

/**
 * Platform manifest (D3) from the built units. The monorepo build and the `zaytra` package build write
 * it with the same code; only the entry and asset paths differ.
 */
export async function createPlatformManifest(
  units: readonly BuiltUnit[],
  manifestDir: string,
  graphqlDir: string,
): Promise<PlatformManifest> {
  return PlatformManifestSchema.parse({
    version: 1,
    graphql: relative(manifestDir, graphqlDir).split(sep).join("/"),
    ...(await manifestUnits(units, manifestDir)),
  });
}

/** Manifest of client units (`project.json`) in the platform manifest format. */
export async function createProjectManifest(
  units: readonly BuiltUnit[],
  manifestDir: string,
  platformManifest?: string,
): Promise<ProjectManifest> {
  return ProjectManifestSchema.parse({
    version: 1,
    ...(await manifestUnits(units, manifestDir, platformManifest)),
  });
}

/** Shared SDL (`foundation.graphql` and reference enums) into one directory. */
export function copySharedSchema(targetDir: string, project: Project = getProject()): void {
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  for (const file of sharedSchemaFiles(project)) {
    copyFileSync(file, join(targetDir, basename(file)));
  }
}

export function writeJsonFile(file: string, value: unknown): void {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Manifest of project units from their built entries. The framework monorepo writes
 * `.zaytra/build/platform.json` with the shared SDL in `.zaytra/build/graphql/`, a client project
 * writes `.zaytra/build/project.json`. Bootstrap and the `apps` service find units only through the manifests.
 * The manifest does not reference a missing entry. In the monorepo an unbuilt unit is an error: the `zaytra` package
 * and the image take the whole platform. On the client side built units go into the manifest, so
 * `zaytra build -s <unit>` works before the first full build; the rest are listed in
 * a warning.
 */
export async function writeUnitsManifest(project: Project = getProject()): Promise<string> {
  mkdirSync(project.buildDir, { recursive: true });
  const units = discoverProjectUnits(project).map((unit) => ({
    unit,
    entry: builtEntryPath(unit, project),
    assets: unitBuildDir(unit, project),
  }));
  const missing = units.filter(({ entry }) => !existsSync(entry));
  const missingNames = missing.map(({ unit }) => unit.name).join(", ");
  if (!project.framework) {
    if (missing.length > 0) {
      console.warn(`⚠️  Not built yet, left out of the units manifest: ${missingNames}`);
    }
    const built = units.filter((unit) => !missing.includes(unit));
    writeJsonFile(
      project.projectManifest,
      await createProjectManifest(built, project.buildDir, project.platformManifest),
    );
    return project.projectManifest;
  }
  if (missing.length > 0) {
    throw new Error(`Units are not built: ${missingNames}; run zaytra build`);
  }
  const graphqlDir = join(project.buildDir, "graphql");
  copySharedSchema(graphqlDir, project);
  writeJsonFile(
    project.platformManifest,
    await createPlatformManifest(units, project.buildDir, graphqlDir),
  );
  return project.platformManifest;
}
