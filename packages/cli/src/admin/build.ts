import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { ADMIN_SHARED_VERSIONS } from "@zaytra/admin-contract";
import type { Configuration, Stats } from "@rspack/core";
import type { BuiltAdminExtensionInput } from "@zaytra/service-config/platform";
import { loadAdminModule, type ResolvedAdminModule } from "./config.js";
import {
  ADMIN_BUILD_DIR,
  adminExtensionsFile,
  adminManifestUrl,
  adminModuleOutputDir,
  MF_MANIFEST_FILE,
} from "./conventions.js";
import { discoverAdminModules, type AdminModuleSource } from "./discovery.js";
import {
  builtExtensionEntry,
  computeContentHash,
  createExtensionsManifest,
  normalizeMfManifest,
  writeExtensionsManifest,
} from "./extensions-manifest.js";
import { discoverAdminLocales, writeLocalesModule } from "./locales.js";
import { createAdminRemoteConfig, type AdminBuildMode } from "./rspack-config.js";

/** Project in which modules are built: root, build directory and known owners. */
export interface AdminBuildContext {
  readonly root: string;
  readonly buildDir: string;
  readonly framework: boolean;
  /** CLI service directory (`.zaytra/admin`): temporary module config and the catalogs module. */
  readonly workDir: string;
  /** Platform and project services: the owner of `admin/<module>/` must be among them. */
  readonly services: ReadonlySet<string>;
  /** Platform and project Apps. */
  readonly apps: ReadonlySet<string>;
}

/** Module prepared for the build: validated config, languages and rspack config. */
export interface PreparedAdminModule {
  readonly module: ResolvedAdminModule;
  readonly locales: readonly string[];
  readonly outputDir: string;
  readonly rspackConfig: Configuration;
}

function assertKnownOwner(module: ResolvedAdminModule, context: AdminBuildContext): void {
  const { owner, source } = module;
  const known = owner.kind === "service" ? context.services : context.apps;
  if (!known.has(owner.code)) {
    throw new Error(
      owner.kind === "service"
        ? `${source.configFile}: service "${owner.code}" is not a service of the platform or the project`
        : `${source.configFile}: apps/${owner.code}/ is not an App (apps/${owner.code}/app.manifest.ts is missing)`,
    );
  }
}

/**
 * `react/jsx-runtime` is bundled into the remote (the `react` shared key does not cover the
 * subpath), and the elements it creates are rendered by the shell React. The element format is stable within a major,
 * so the project's `react` major must match the shell React major.
 */
export function assertProjectReact(moduleDir: string): void {
  const shellVersion = ADMIN_SHARED_VERSIONS.react;
  let manifestFile: string;
  try {
    manifestFile = createRequire(join(moduleDir, "package.json")).resolve("react/package.json");
  } catch {
    throw new Error(
      `react is not installed for ${moduleDir}; admin modules need react@^${shellVersion} (the version of the admin shell)`,
    );
  }
  const { version } = JSON.parse(readFileSync(manifestFile, "utf8")) as { version: string };
  if (version.split(".")[0] !== shellVersion.split(".")[0]) {
    throw new Error(
      `react@${version} of the project does not match react@${shellVersion} of the admin shell; install react@^${shellVersion}`,
    );
  }
}

export async function prepareAdminModule(
  source: AdminModuleSource,
  context: AdminBuildContext,
  mode: AdminBuildMode,
): Promise<PreparedAdminModule> {
  const workDir = join(context.workDir, source.module);
  const module = await loadAdminModule(source, workDir);
  assertKnownOwner(module, context);
  assertProjectReact(source.dir);
  const locales = discoverAdminLocales(source.dir);
  const outputDir = adminModuleOutputDir(context.buildDir, source.module);
  return {
    module,
    locales: locales.map(({ locale }) => locale),
    outputDir,
    rspackConfig: await createAdminRemoteConfig({
      module,
      outputDir,
      mode,
      ...(locales.length > 0 ? { localesEntry: writeLocalesModule(workDir, locales) } : {}),
    }),
  };
}

export function formatStatsErrors(stats: Stats | undefined): string {
  const errors = stats?.toJson({ all: false, errors: true }).errors ?? [];
  return errors.map((error) => error.message).join("\n");
}

/** A single rspack build; compilation errors become an exception with the error text. */
export async function compile(config: Configuration): Promise<Stats> {
  const { rspack } = await import("@rspack/core");
  const compiler = rspack(config);
  try {
    return await new Promise<Stats>((resolve, reject) => {
      compiler.run((error, stats) => {
        if (error) {
          reject(error);
        } else if (!stats || stats.hasErrors()) {
          reject(new Error(formatStatsErrors(stats) || "rspack build failed"));
        } else {
          resolve(stats);
        }
      });
    });
  } finally {
    await new Promise<void>((resolve) => compiler.close(() => resolve()));
  }
}

/** The module's `extensions.json` entry, from its built manifest. */
export function builtEntry(
  prepared: PreparedAdminModule,
  manifestUrl: string,
): BuiltAdminExtensionInput {
  const manifestFile = join(prepared.outputDir, MF_MANIFEST_FILE);
  if (!existsSync(manifestFile)) {
    throw new Error(`rspack did not emit ${manifestFile}`);
  }
  normalizeMfManifest(manifestFile);
  return builtExtensionEntry(
    prepared.module,
    { manifestUrl, contentHash: computeContentHash(manifestFile) },
    prepared.locales,
  );
}

/** Files listed by `mf-manifest.json`: `remoteEntry`, JS and CSS chunks. */
function manifestFiles(manifest: unknown, files = new Set<string>()): Set<string> {
  if (typeof manifest === "string") {
    if (/\.(?:js|css)$/.test(manifest) && !/^[a-z]+:/i.test(manifest)) {
      files.add(manifest.replace(/^\.?\//, ""));
    }
  } else if (Array.isArray(manifest)) {
    manifest.forEach((value) => manifestFiles(value, files));
  } else if (manifest && typeof manifest === "object") {
    Object.values(manifest).forEach((value) => manifestFiles(value, files));
  }
  return files;
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

/**
 * Before a production build, keeps in the remote directory only the files of the current (soon
 * previous) build: what its manifest lists and the assets its chunks reference. The new
 * build writes files alongside, so after rollout two generations are available rather than all past ones.
 * Without a manifest the directory is cleared entirely.
 */
export function pruneRemoteOutput(outputDir: string): void {
  if (!existsSync(outputDir)) {
    return;
  }
  const manifestFile = join(outputDir, MF_MANIFEST_FILE);
  if (!existsSync(manifestFile)) {
    rmSync(outputDir, { recursive: true, force: true });
    return;
  }
  const keep = manifestFiles(JSON.parse(readFileSync(manifestFile, "utf8")));
  for (const file of Array.from(keep)) {
    const path = join(outputDir, file);
    if (!existsSync(path)) {
      continue;
    }
    for (const [asset] of readFileSync(path, "utf8").matchAll(/assets\/[\w.-]+/g)) {
      keep.add(asset);
    }
  }
  keep.add(MF_MANIFEST_FILE);
  keep.add("mf-stats.json");
  for (const file of listFiles(outputDir)) {
    if (!keep.has(file.split("\\").join("/"))) {
      rmSync(join(outputDir, file), { force: true });
    }
  }
}

/** Deletes built remotes of modules that no longer exist in the project. */
function removeStaleOutputs(buildDir: string, modules: readonly string[]): void {
  const dir = join(buildDir, ADMIN_BUILD_DIR);
  if (!existsSync(dir)) {
    return;
  }
  const current = new Set(modules);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && !current.has(entry.name)) {
      rmSync(join(dir, entry.name), { recursive: true, force: true });
    }
  }
}

export interface AdminBuildResult {
  readonly extensionsFile: string;
  readonly entries: readonly BuiltAdminExtensionInput[];
}

/**
 * `zaytra admin build`: each module is built into `.zaytra/build/admin/<module>/`, then
 * `extensions.json` is written with all project modules. An unchanged module is rebuilt:
 * rspack with `[contenthash]` yields the same manifest and the same `contentHash`.
 */
export async function buildAdminModules(
  context: AdminBuildContext,
  log: (message: string) => void = () => {},
): Promise<AdminBuildResult> {
  const sources = discoverAdminModules({ root: context.root, framework: context.framework });
  const entries: BuiltAdminExtensionInput[] = [];
  for (const source of sources) {
    const prepared = await prepareAdminModule(source, context, "production");
    pruneRemoteOutput(prepared.outputDir);
    await compile(prepared.rspackConfig);
    entries.push(builtEntry(prepared, adminManifestUrl(source.module)));
    log(`${source.module} → ${prepared.outputDir}`);
  }
  const manifest = createExtensionsManifest(entries);
  removeStaleOutputs(
    context.buildDir,
    sources.map(({ module }) => module),
  );
  const extensionsFile = adminExtensionsFile(context.buildDir);
  writeExtensionsManifest(extensionsFile, manifest);
  return { extensionsFile, entries };
}

/** Unit names from the platform manifest, if it has been built. */
export function platformUnitNames(manifestFile: string): { services: string[]; apps: string[] } {
  if (!existsSync(manifestFile)) {
    return { services: [], apps: [] };
  }
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as {
    services?: Record<string, unknown>;
    apps?: Record<string, unknown>;
  };
  return {
    services: Object.keys(manifest.services ?? {}),
    apps: Object.keys(manifest.apps ?? {}),
  };
}
