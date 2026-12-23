/**
 * Builds services and Apps by the fixed structure: the entry, the build directory and assets (SDL with the shared
 * SDL, migrations) are derived from the unit directory; a unit has no build configuration files.
 *
 * In the framework monorepo a unit is built into its own `dist/`, internal packages are resolved from
 * sources (`source`). In a client project a unit is built into `.zaytra/build/<kind>/<name>/`;
 * `zaytra`, `zaytra/*`, peer singletons and project dependencies stay external.
 */

import { generateService, copyServiceDeclaration } from "../service-generation/generate.js";
import { isGeneratedService } from "../service-generation/analyze.js";
import { build, type Plugin } from "esbuild";
import { builtinModules } from "node:module";
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { glob } from "glob";
import { getProject, type Project } from "../project.js";
import { assertAppManifestCode, type ProjectUnit } from "../project-units.js";
import {
  ADMIN_SCHEMA_DIR,
  DIST_MIGRATIONS_DIR,
  DIST_SCHEMA_DIR,
  DIST_SHARED_SCHEMA_DIR,
  MIGRATIONS_DIR,
  adminSchemaSources,
  hasAdminSubgraph,
  unitBuildDir,
  unitEntryFile,
  unitEntrySource,
} from "../unit-conventions.js";

interface AssetConfig {
  include: string;
  outDir: string;
}

export interface BuildResult {
  name: string;
  success: boolean;
  duration?: number;
  error?: string;
}

export interface BuildOptions {
  quiet?: boolean;
  detectCircularImports?: boolean;
}

/** Built unit entry. */
export function builtEntryPath(unit: ProjectUnit, project: Project = getProject()): string {
  return join(unitBuildDir(unit, project), unitEntryFile(unit.kind));
}

/** Unit assets by convention: SDL with the shared SDL and migrations preserving `domains/<NNNN_name>/`. */
function conventionAssets(unitPath: string): AssetConfig[] {
  return [
    ...(existsSync(join(unitPath, "src/api/graphql-ops/schema"))
      ? [{ include: "src/api/graphql-ops/schema/**/*.graphql", outDir: "schema-ops" }]
      : []),
    ...(hasAdminSubgraph(unitPath)
      ? [{ include: `${ADMIN_SCHEMA_DIR}/**/*.graphql`, outDir: DIST_SCHEMA_DIR }]
      : []),
    ...(existsSync(join(unitPath, MIGRATIONS_DIR))
      ? [{ include: `${MIGRATIONS_DIR}/**/*`, outDir: DIST_MIGRATIONS_DIR }]
      : []),
  ];
}

/**
 * Copies unit assets into its build directory: the unit's `dist/` in the monorepo,
 * `dist/services/<name>/` and `dist/apps/<code>/` of the `zaytra` package, or the client's `.zaytra/build/...`.
 */
export async function copyUnitAssets(
  unit: ProjectUnit,
  targetDir: string,
  quiet?: boolean,
  project: Project = getProject(),
) {
  const unitPath = unit.path;
  for (const asset of conventionAssets(unitPath)) {
    const baseDir = join(unitPath, asset.include.slice(0, asset.include.indexOf("/**")));
    const outDir = join(targetDir, asset.outDir);
    const files = await glob(join(unitPath, asset.include), { nodir: true });

    for (const file of files) {
      const destPath = join(outDir, relative(baseDir, file));
      mkdirSync(dirname(destPath), { recursive: true });
      copyFileSync(file, destPath);
    }

    if (!quiet) {
      console.log(`    📄 Copied ${files.length} files → ${relative(project.root, outDir)}`);
    }
  }

  const { shared, external } = adminSchemaSources(unit, project);
  for (const [index, file] of external.entries()) {
    const destination = join(
      targetDir,
      DIST_SCHEMA_DIR,
      "__external__",
      `${index}-${basename(file).replace(/\.gql$/, ".graphql")}`,
    );
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(file, destination);
  }
  if (shared.length > 0) {
    const sharedDir = join(targetDir, DIST_SHARED_SCHEMA_DIR);
    mkdirSync(sharedDir, { recursive: true });
    for (const file of shared) {
      copyFileSync(file, join(sharedDir, basename(file)));
    }
  }
}

const RESOLVING = Symbol("zaytra-resolving");

function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

interface ExternalImport {
  readonly name: string;
  readonly importer: string;
}

/**
 * Client bare imports are external; tsconfig `paths` aliases that lead to project sources
 * are bundled in. Therefore packages from `node_modules`, including platform singleton libraries
 * (`@nestjs/*`, `graphql`, `drizzle-orm`), do not end up in the bundle. Each external package
 * is recorded for the dependency check.
 */
function clientResolvePlugin(project: Project, externals: ExternalImport[]): Plugin {
  // esbuild resolves symlinks, including the macOS /tmp -> /private/tmp alias.
  const root = realpathSync(project.root);
  return {
    name: "zaytra-client-resolve",
    setup(build) {
      build.onResolve({ filter: /^[^./]/ }, async (args) => {
        if (args.kind === "entry-point" || args.pluginData === RESOLVING) {
          return undefined;
        }
        if (!args.path.startsWith("node:") && !builtinModules.includes(packageName(args.path))) {
          const resolved = await build.resolve(args.path, {
            importer: args.importer,
            resolveDir: args.resolveDir,
            kind: args.kind,
            pluginData: RESOLVING,
          });
          if (
            resolved.errors.length === 0 &&
            resolved.path.startsWith(`${root}/`) &&
            !resolved.path.includes("/node_modules/")
          ) {
            return { path: resolved.path };
          }
          externals.push({ name: packageName(args.path), importer: args.importer });
        }
        return { path: args.path, external: true };
      });
    },
  };
}

/** Peer dependencies of `zaytra`: the client imports them itself, the instance is shared with the platform. */
function zaytraPeers(project: Project): Set<string> {
  const manifest = JSON.parse(readFileSync(join(project.packageDir!, "package.json"), "utf8")) as {
    peerDependencies?: Record<string, string>;
  };
  return new Set(Object.keys(manifest.peerDependencies ?? {}));
}

function projectDependencies(project: Project): Set<string> {
  const manifest = JSON.parse(readFileSync(join(project.root, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  return new Set(Object.keys(manifest.dependencies ?? {}));
}

/** The package is installed in the project's `node_modules` or higher up the directory tree. */
function isInstalled(project: Project, name: string): boolean {
  for (let directory = project.root; ; directory = dirname(directory)) {
    if (existsSync(join(directory, "node_modules", name, "package.json"))) {
      return true;
    }
    if (dirname(directory) === directory) {
      return false;
    }
  }
}

/**
 * Client build errors: internal framework packages instead of `zaytra/*`, undeclared
 * dependencies and `zaytra` peer dependencies that the package manager did not install (npm and pnpm
 * install peers themselves, Yarn does not).
 */
function clientBundleErrors(project: Project, externals: readonly ExternalImport[]): string[] {
  const dependencies = projectDependencies(project);
  const peers = zaytraPeers(project);
  const errors = new Set<string>();
  for (const { name, importer } of externals) {
    const from = relative(project.root, importer);
    if (name.startsWith("@zaytra/") || name.startsWith("@dbos-inc/")) {
      errors.add(`${from}: import "${name}" is internal to the framework; use zaytra/* subpaths`);
    } else if (dependencies.has(name)) {
      continue;
    } else if (!peers.has(name)) {
      errors.add(`${from}: package "${name}" is not listed in package.json dependencies`);
    } else if (!isInstalled(project, name)) {
      errors.add(
        `${from}: package "${name}" is a peer dependency of zaytra and is not installed; add it to package.json dependencies`,
      );
    }
  }
  return [...errors];
}

/** Builds a service or App into the build directory and copies its assets. */
export async function buildProjectUnit(
  unit: ProjectUnit,
  options?: BuildOptions,
  project: Project = getProject(),
): Promise<BuildResult> {
  const startTime = Date.now();
  const quiet = options?.quiet;
  const entryPath = unitEntrySource(unit);
  const outDir = unitBuildDir(unit, project);
  const outFile = builtEntryPath(unit, project);

  if (!quiet) {
    console.log(`\n📦 Building ${unit.name}...`);
  }
  if (!isGeneratedService(unit) && !existsSync(entryPath)) {
    console.log(`  ❌ Entry point not found: ${relative(project.root, entryPath)}`);
    return { name: unit.name, success: false, error: "Entry point not found" };
  }

  try {
    if (unit.kind === "app") {
      await assertAppManifestCode(unit);
    }
    rmSync(outDir, { recursive: true, force: true });
    generateService(unit, project);
    if (isGeneratedService(unit)) {
      const { generateServiceGraphql } = await import("./codegen.js");
      await generateServiceGraphql(unit, project);
    }
    await bundleEntry(entryPath, outFile, options, project);
    if (!quiet) {
      console.log(`  ✅ Built ${relative(project.root, outFile)}`);
    }
    await copyUnitAssets(unit, outDir, quiet, project);
    copyServiceDeclaration(unit, outDir, project);

    const duration = Date.now() - startTime;
    if (!quiet) {
      console.log(`  ⏱️  ${duration}ms`);
    }
    return { name: unit.name, success: true, duration };
  } catch (error: any) {
    console.log(`  ❌ Build failed: ${error.message}`);
    return { name: unit.name, success: false, error: error.message };
  }
}

async function bundleEntry(
  entryPath: string,
  outFile: string,
  options: BuildOptions | undefined,
  project: Project,
): Promise<void> {
  // Packages are built before project units, so defer resolving this workspace package until
  // its dist output exists. A static import makes a clean checkout fail while the CLI loads.
  const { addJsExtensionPlugin, detectCircularImportsPlugin } =
    await import("@zaytra/service-build-tools/esbuild");
  const plugins = [
    addJsExtensionPlugin,
    ...(options?.detectCircularImports === false ? [] : [detectCircularImportsPlugin]),
  ];
  const common = {
    entryPoints: [entryPath],
    platform: "node" as const,
    bundle: true,
    format: "esm" as const,
    ...(entryPath.endsWith("/src/generated/runtime.ts")
      ? {
          outdir: dirname(outFile),
          entryNames: "runtime",
          chunkNames: "chunks/[name]-[hash]",
          splitting: true,
        }
      : { outfile: outFile }),
    sourcemap: true,
    minify: false,
    logLevel: "warning" as const,
  };

  if (project.framework) {
    await build({ ...common, packages: "external", conditions: ["source"], plugins });
    return;
  }

  const externals: ExternalImport[] = [];
  await build({ ...common, plugins: [clientResolvePlugin(project, externals), ...plugins] });
  const errors = clientBundleErrors(project, externals);
  if (errors.length > 0) {
    rmSync(outFile, { force: true });
    throw new Error(`invalid imports:\n    - ${errors.join("\n    - ")}`);
  }
}

/** Framework monorepo bootstrap: the platform's executable entry, not a registry unit. */
export const BOOTSTRAP_NAME = "bootstrap";

export function bootstrapDir(project: Project = getProject()): string {
  return join(project.root, "services", BOOTSTRAP_NAME);
}

export async function buildBootstrap(
  options?: BuildOptions,
  project: Project = getProject(),
): Promise<BuildResult> {
  const startTime = Date.now();
  const directory = bootstrapDir(project);
  if (!options?.quiet) {
    console.log(`\n📦 Building ${BOOTSTRAP_NAME}...`);
  }
  try {
    rmSync(join(directory, "dist"), { recursive: true, force: true });
    await bundleEntry(
      join(directory, "src", "main.ts"),
      join(directory, "dist", "main.js"),
      options,
      project,
    );
    return { name: BOOTSTRAP_NAME, success: true, duration: Date.now() - startTime };
  } catch (error: any) {
    console.log(`  ❌ Build failed: ${error.message}`);
    return { name: BOOTSTRAP_NAME, success: false, error: error.message };
  }
}

/** Apps before services: this way manifest errors are visible before the platform build. */
export async function buildUnits(
  units: readonly ProjectUnit[],
  parallel: boolean = false,
  options?: BuildOptions,
): Promise<BuildResult[]> {
  const results: BuildResult[] = [];
  for (const kind of ["app", "service"] as const) {
    const group = units.filter((unit) => unit.kind === kind);
    if (parallel) {
      results.push(...(await Promise.all(group.map((unit) => buildProjectUnit(unit, options)))));
    } else {
      for (const unit of group) {
        results.push(await buildProjectUnit(unit, options));
      }
    }
  }
  return results;
}

/**
 * Print build summary
 */
export function printSummary(results: BuildResult[]) {
  console.log("\n" + "═".repeat(50));

  const successful = results.filter((r) => r.success);
  const failed = results.filter((r) => !r.success);

  if (successful.length > 0) {
    const totalTime = successful.reduce((sum, r) => sum + (r.duration || 0), 0);
    console.log(`\n✅ Built ${successful.length} unit(s) in ${totalTime}ms`);
    successful.forEach((r) => console.log(`   • ${r.name} (${r.duration}ms)`));
  }

  if (failed.length > 0) {
    console.log(`\n❌ Failed to build ${failed.length} unit(s):`);
    failed.forEach((r) => console.log(`   • ${r.name}: ${r.error}`));
    process.exitCode = 1;
  }
}
