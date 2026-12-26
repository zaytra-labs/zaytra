/**
 * Development mode: builds units, starts bootstrap, and rebuilds with a restart on changes.
 *
 * In the framework monorepo bootstrap is built from `services/bootstrap`, and a change in the shared SDL
 * rebuilds all subgraphs. In a client project bootstrap is taken from the `zaytra` package together with its
 * platform manifest, and client units are built into `.zaytra/build/`.
 */

import { analyzeService, isGeneratedService } from "../service-generation/analyze.js";
import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { ADMIN_DEV_ENV, PLATFORM_MANIFEST_ENV } from "@zaytra/service-config/platform";
import { writeUnitsManifest } from "../platform-manifest.js";
import { getProject, type Project } from "../project.js";
import { discoverProjectUnits, type ProjectUnit } from "../project-units.js";
import {
  APP_MANIFEST_FILE,
  MIGRATIONS_DIR,
  hasAdminSubgraph,
  sharedSchemaFiles,
} from "../unit-conventions.js";
import { bootstrapDir, buildBootstrap, buildProjectUnit, buildUnits } from "./build-services.js";
import { ChildSupervisor } from "./child-supervisor.js";

const BUILD_OPTIONS = { quiet: true, detectCircularImports: false } as const;
const SOURCE_FILE = /\.(ts|js|json|graphql)$/;

// Repeated watcher events share the same in-flight build.
const rebuilding = new Map<string, Promise<boolean>>();
const pendingRebuilds = new Map<string, () => Promise<boolean>>();
const rebuildTimers = new Map<string, NodeJS.Timeout>();
let restartTimeout: NodeJS.Timeout | null = null;
let bootstrapLifecycle = Promise.resolve();
let activeRuntimeName: string | undefined;
let shuttingDown = false;

/** Signals that stop `zaytra dev`; each one stops bootstrap before the CLI exits. */
const SHUTDOWN_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/** How long bootstrap may take to stop gracefully before it is killed. */
const BOOTSTRAP_STOP_TIMEOUT_MS = 10_000;
const bootstrap = new ChildSupervisor(BOOTSTRAP_STOP_TIMEOUT_MS);

function isWatchedSource(filename: string | null): filename is string {
  return (
    !!filename &&
    !filename.split(/[\\/]/).some((part) => part === "generated" || part === "__generated__") &&
    !filename.endsWith(".test.ts") &&
    !filename.endsWith(".spec.ts") &&
    SOURCE_FILE.test(filename)
  );
}

async function rebuild(key: string, task: () => Promise<boolean>): Promise<boolean> {
  const active = rebuilding.get(key);
  if (active) {
    pendingRebuilds.set(key, task);
    return active;
  }
  const build = (async () => {
    let next: (() => Promise<boolean>) | undefined = task;
    let result = false;
    while (next) {
      pendingRebuilds.delete(key);
      result = await next();
      next = pendingRebuilds.get(key);
    }
    return result;
  })();
  rebuilding.set(key, build);
  try {
    return await build;
  } finally {
    rebuilding.delete(key);
  }
}

/** A unit is rebuilt together with the manifest: migrations or a subgraph may have appeared in it. */
function rebuildUnit(unit: ProjectUnit, project: Project): Promise<boolean> {
  return rebuild(`${unit.kind}:${unit.name}`, async () => {
    const result = await buildProjectUnit(unit, BUILD_OPTIONS, project);
    if (!result.success) {
      return false;
    }
    try {
      await writeUnitsManifest(project);
      return true;
    } catch (error) {
      // Keep watching so a corrected declaration can be rebuilt without restarting dev.
      console.error(`Failed to update the manifest for ${unit.name}:`, error);
      return false;
    }
  });
}

function scheduleRebuild(key: string, task: () => Promise<boolean>) {
  clearTimeout(rebuildTimers.get(key));
  rebuildTimers.set(
    key,
    setTimeout(async () => {
      rebuildTimers.delete(key);
      if (await task()) {
        scheduleRestart();
      } else if (restartTimeout) {
        // A previous successful edit may still have a restart queued.
        clearTimeout(restartTimeout);
        restartTimeout = null;
      }
    }, 150),
  );
}

/**
 * Stops bootstrap on every way out of `zaytra dev`: a shutdown signal, or an exit for any other
 * reason, where the child can no longer be awaited and only gets SIGTERM. Without it a SIGTERM or
 * SIGHUP to the CLI would leave bootstrap running with its ports taken.
 */
function stopBootstrapOnExit(): void {
  for (const signal of SHUTDOWN_SIGNALS) {
    process.on(signal, () => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;
      void bootstrap.stop().finally(() => process.exit());
    });
  }
  process.on("exit", () => bootstrap.signalOnExit());
}

/** Bootstrap of the monorepo or from the `zaytra` package; the working directory is the project root with `.env`. */
function bootstrapCommand(project: Project): { entry: string; env: NodeJS.ProcessEnv } {
  if (project.packageDir) {
    return {
      entry: join(project.packageDir, "dist", "bootstrap", "main.js"),
      env: { [PLATFORM_MANIFEST_ENV]: project.platformManifest },
    };
  }
  return { entry: join(bootstrapDir(project), "dist", "main.js"), env: {} };
}

async function restartBootstrap(project: Project): Promise<void> {
  await bootstrap.stop();
  if (shuttingDown) {
    return;
  }

  console.log("\n🚀 Starting bootstrap...\n");

  const { entry, env } = bootstrapCommand(project);
  const child = spawn(process.execPath, ["--enable-source-maps", entry], {
    cwd: project.root,
    stdio: "inherit",
    env: {
      ...process.env,
      ...env,
      // The `apps` service reads the `zaytra admin dev` dev descriptors, if present.
      [ADMIN_DEV_ENV]: "1",
      ...(activeRuntimeName ? { ZAYTRA_RUNTIME: activeRuntimeName } : {}),
    },
  });
  bootstrap.attach(child);
}

let currentProject: Project;

function enqueueBootstrapRestart(): Promise<void> {
  const restart = bootstrapLifecycle.then(() => restartBootstrap(currentProject));
  bootstrapLifecycle = restart.catch((error) => {
    console.error("Failed to restart bootstrap:", error);
  });
  return restart;
}

function scheduleRestart() {
  if (restartTimeout) {
    clearTimeout(restartTimeout);
  }

  restartTimeout = setTimeout(() => {
    // Don't restart if any build is in progress
    if (rebuilding.size > 0 || rebuildTimers.size > 0) {
      scheduleRestart();
      return;
    }
    void enqueueBootstrapRestart();
  }, 500);
}

function watchUnit(unit: ProjectUnit, project: Project) {
  const key = `${unit.kind}:${unit.name}`;
  const srcDir = join(unit.path, "src");
  if (existsSync(srcDir)) {
    watch(srcDir, { recursive: true }, (_event, filename) => {
      if (isWatchedSource(filename)) {
        scheduleRebuild(key, () => rebuildUnit(unit, project));
      }
    });
  }
  if (existsSync(join(unit.path, MIGRATIONS_DIR))) {
    watch(join(unit.path, MIGRATIONS_DIR), { recursive: true }, () =>
      scheduleRebuild(key, () => rebuildUnit(unit, project)),
    );
  }
  if (isGeneratedService(unit)) {
    for (const directory of new Set(
      analyzeService(unit).externalSdl.map((file) => dirname(file)),
    )) {
      watch(directory, (_event, filename) => {
        if (filename?.endsWith(".graphql") || filename?.endsWith(".gql")) {
          scheduleRebuild(key, () => rebuildUnit(unit, project));
        }
      });
    }
  }
  if (unit.kind === "app") {
    // Watch the parent directory so editor atomic-save/rename operations do not
    // invalidate a watcher attached directly to the manifest inode.
    watch(unit.path, { recursive: false }, (_event, filename) => {
      if (filename === APP_MANIFEST_FILE) {
        scheduleRebuild(key, () => rebuildUnit(unit, project));
      }
    });
  }
}

/** Monorepo: the shared SDL is copied into each subgraph, bootstrap is built from sources. */
function watchFramework(project: Project, units: readonly ProjectUnit[]) {
  for (const directory of new Set(sharedSchemaFiles(project).map((file) => dirname(file)))) {
    watch(directory, { recursive: false }, (_event, filename) => {
      if (!filename?.endsWith(".graphql")) {
        return;
      }
      scheduleRebuild("shared-schema", async () => {
        const results = await Promise.all(
          units
            .filter((unit) => hasAdminSubgraph(unit.path))
            .map((unit) => rebuildUnit(unit, project)),
        );
        return results.some(Boolean);
      });
    });
  }

  watch(join(bootstrapDir(project), "src"), { recursive: true }, (_event, filename) => {
    if (isWatchedSource(filename)) {
      scheduleRebuild("bootstrap", () =>
        rebuild("bootstrap", async () => (await buildBootstrap(BUILD_OPTIONS, project)).success),
      );
    }
  });
}

export async function runDev(runtimeName?: string) {
  activeRuntimeName = runtimeName;
  stopBootstrapOnExit();
  const project = getProject();
  currentProject = project;
  const units = discoverProjectUnits(project);

  const startTime = Date.now();
  const results = await buildUnits(units, true, BUILD_OPTIONS);
  if (project.framework) {
    results.push(await buildBootstrap(BUILD_OPTIONS, project));
  }
  const failed = results.filter((result) => !result.success);
  if (failed.length > 0) {
    console.error(`❌ Build failed: ${failed.map((result) => result.name).join(", ")}`);
    process.exitCode = 1;
    return;
  }
  await writeUnitsManifest(project);
  console.log(`✓ Built ${results.length} unit(s) (${Date.now() - startTime}ms)\n`);

  await enqueueBootstrapRestart();

  for (const unit of units) {
    watchUnit(unit, project);
  }
  if (project.framework) {
    watchFramework(project, units);
  }

  console.log("👀 Watching for changes...\n");
}
