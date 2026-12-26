import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveProjectRoot } from "@zaytra/service-config";
import {
  PLATFORM_MANIFEST_FILE,
  PROJECT_BUILD_DIR,
  PROJECT_MANIFEST_FILE,
} from "@zaytra/service-config/platform";

/**
 * The project in which the CLI is running. The root is the directory of the configuration file (`CONFIG_FILE`,
 * `zaytra.yml` by default), as in bootstrap.
 *
 * The framework monorepo (with `packages/zaytra` at the root) builds the platform: its `services/` and
 * `apps/` are platform units, the manifest is `.zaytra/build/platform.json`. In a client project
 * the platform is taken from the installed `zaytra` package (`dist/platform.json`), and `services/` and
 * `apps/` are client units that are built into `.zaytra/build/` with the `project.json` manifest.
 */
export interface Project {
  readonly root: string;
  readonly framework: boolean;
  readonly buildDir: string;
  /** Platform manifest: built in the monorepo or from the `zaytra` package. */
  readonly platformManifest: string;
  /** Manifest of client units; not written in the framework monorepo. */
  readonly projectManifest: string;
  /** Directory of the installed `zaytra` package; absent in the framework monorepo. */
  readonly packageDir?: string;
}

let current: Project | undefined;

function resolveInstalledPackage(root: string): string {
  try {
    return dirname(createRequire(join(root, "package.json")).resolve("zaytra/package.json"));
  } catch {
    throw new Error(`Package "zaytra" is not installed in ${root}; add it to package.json`);
  }
}

export function getProject(): Project {
  if (current) {
    return current;
  }
  const root = resolveProjectRoot();
  const framework = existsSync(join(root, "packages", "zaytra", "package.json"));
  const buildDir = join(root, PROJECT_BUILD_DIR);
  const packageDir = framework ? undefined : resolveInstalledPackage(root);
  current = Object.freeze({
    root,
    framework,
    buildDir,
    platformManifest: packageDir
      ? join(packageDir, "dist", PLATFORM_MANIFEST_FILE)
      : join(buildDir, PLATFORM_MANIFEST_FILE),
    projectManifest: join(buildDir, PROJECT_MANIFEST_FILE),
    ...(packageDir ? { packageDir } : {}),
  });
  return current;
}

/**
 * Project supergraph; read by `zaytra gateway` and the `zaytra-runtime` launcher. Stands that run side
 * by side on one machine have different subgraph addresses, so each names a file of its own.
 */
export function supergraphPath(project: Project = getProject()): string {
  return process.env.ZAYTRA_SUPERGRAPH_FILE ?? join(project.buildDir, "supergraph-admin.graphql");
}

/**
 * Public core subpaths that the CLI imports itself or writes into generated code. In
 * the framework monorepo code imports internal packages, on the client side `zaytra/*` (D1).
 */
const KERNEL_PACKAGES = {
  "app-sdk": "@zaytra/app-sdk",
  drizzle: "@zaytra/drizzle-query",
  "reference-data": "@zaytra/reference-data",
} as const;

export type KernelSubpath = keyof typeof KERNEL_PACKAGES;

export function kernelSpecifier(subpath: KernelSubpath, project = getProject()): string {
  return project.framework ? KERNEL_PACKAGES[subpath] : `zaytra/${subpath}`;
}

/**
 * A core module of the same instance as the project code uses: on the client side from the installed `zaytra`
 * (its exports declare only the `import` condition, so the path is taken from the exports map), in
 * the monorepo the built internal package.
 */
export async function importKernel<T>(subpath: KernelSubpath, project = getProject()): Promise<T> {
  if (!project.packageDir) {
    const specifier: string = KERNEL_PACKAGES[subpath];
    return (await import(specifier)) as T;
  }
  const manifest = JSON.parse(readFileSync(join(project.packageDir, "package.json"), "utf8")) as {
    exports: Record<string, string | { import?: string }>;
  };
  const target = manifest.exports[`./${subpath}`];
  const file = typeof target === "string" ? target : target?.import;
  if (!file) {
    throw new Error(`Package "zaytra" does not export "./${subpath}"`);
  }
  return (await import(pathToFileURL(join(project.packageDir, file)).href)) as T;
}

let typeScriptLoader: Promise<void> | undefined;

/** The CLI from monorepo sources already runs under tsx; the built CLI registers its loader itself. */
function runsUnderTsx(): boolean {
  return [...process.execArgv, process.env.NODE_OPTIONS ?? ""].some((argument) =>
    /[\\/]tsx[\\/]dist[\\/]/.test(argument),
  );
}

/**
 * A project TypeScript module (`app.manifest.ts`, `filters.codegen.ts`, `src/api/openapi.ts`,
 * runtime declaration): the source is loaded via the global tsx loader, `.js` imports
 * resolve to `.ts`. The loader is shared with the rest of the process, so core modules that
 * the source imports are loaded once (their registration side effects are not repeated).
 */
export async function importSourceModule<T>(file: string, revision?: string): Promise<T> {
  typeScriptLoader ??= runsUnderTsx()
    ? Promise.resolve()
    : import("tsx/esm/api").then(({ register }) => {
        register();
      });
  await typeScriptLoader;
  const url = pathToFileURL(file);
  if (revision) {
    url.searchParams.set("revision", revision);
  }
  return (await import(url.href)) as T;
}

/** Manifest of the installed `zaytra` package; undefined in the framework monorepo. */
export function installedPackageManifest(
  project = getProject(),
): { version: string; dependencies?: Record<string, string> } | undefined {
  if (!project.packageDir) {
    return undefined;
  }
  return JSON.parse(readFileSync(join(project.packageDir, "package.json"), "utf8")) as {
    version: string;
    dependencies?: Record<string, string>;
  };
}
