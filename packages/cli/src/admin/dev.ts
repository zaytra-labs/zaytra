import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { Watching } from "@rspack/core";
import type { BuiltAdminExtensionInput } from "@zaytra/service-config/platform";
import {
  builtEntry,
  formatStatsErrors,
  prepareAdminModule,
  type AdminBuildContext,
} from "./build.js";
import { ADMIN_BUILD_DIR, adminExtensionsDevFile, adminManifestUrl } from "./conventions.js";
import { discoverAdminModules } from "./discovery.js";
import { createExtensionsManifest, writeExtensionsManifest } from "./extensions-manifest.js";

const CONTENT_TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/**
 * The dev server serves `.zaytra/build/admin/`: the shell loads the remote from another origin, so
 * CORS is open and caching is disabled — after a rebuild, reloading the page gets the new code.
 */
export function createAdminAssetServer(root: string): Server {
  return createServer((request, response) => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Cache-Control", "no-store");
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    const file = normalize(join(root, pathname));
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      response.statusCode = 404;
      response.end("Not found");
      return;
    }
    response.setHeader("Content-Type", CONTENT_TYPES[extname(file)] ?? "application/octet-stream");
    createReadStream(file).pipe(response);
  });
}

export interface AdminDevOptions {
  readonly port: number;
  /** Origin under which the browser sees the dev server; defaults to `http://localhost:<port>`. */
  readonly origin?: string;
  readonly log: (message: string) => void;
  readonly error: (message: string) => void;
}

export interface AdminDevSession {
  readonly origin: string;
  /** The first build of all modules has finished and `extensions.dev.json` has been written. */
  readonly ready: Promise<void>;
  close(): Promise<void>;
}

/**
 * `zaytra admin dev`: rspack watch on each module in dev mode, serving builds with CORS and
 * `extensions.dev.json` with dev descriptors (the dev server's `manifestUrl`). The build's `extensions.json` is not
 * touched; the dev file is read by the `apps` service and the shell when `ZAYTRA_ADMIN_DEV=1`, and the shell allows
 * its remote's origin without an entry in `admin.asset_origins`. `contentHash` is recomputed
 * after each build; the file is rewritten only when the hash changed. File names in dev
 * are stable, so a code edit does not change the hash — only `exposes`, shared and new
 * chunks.
 */
export async function startAdminDev(
  context: AdminBuildContext,
  options: AdminDevOptions,
): Promise<AdminDevSession> {
  const sources = discoverAdminModules({ root: context.root, framework: context.framework });
  if (sources.length === 0) {
    throw new Error(
      "No admin modules found: add admin/<module>/extension.ts or apps/<code>/admin/extension.ts",
    );
  }
  const prepared = await Promise.all(
    sources.map((source) => prepareAdminModule(source, context, "development")),
  );

  const server = createAdminAssetServer(join(context.buildDir, ADMIN_BUILD_DIR));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : options.port;
  const origin = (options.origin ?? `http://localhost:${port}`).replace(/\/$/, "");

  const { rspack } = await import("@rspack/core");
  const entries = new Map<string, BuiltAdminExtensionInput>();
  const extensionsFile = adminExtensionsDevFile(context.buildDir);
  let markReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    markReady = resolve;
  });
  const writeManifest = () => {
    if (entries.size === prepared.length) {
      writeExtensionsManifest(extensionsFile, createExtensionsManifest([...entries.values()]));
      markReady();
    }
  };

  const watchings: Watching[] = prepared.map((module) => {
    const name = module.module.source.module;
    const compiler = rspack(module.rspackConfig);
    return compiler.watch({ aggregateTimeout: 200 }, (error, stats) => {
      if (error || !stats || stats.hasErrors()) {
        options.error(`${name}: ${error?.message ?? formatStatsErrors(stats)}`);
        return;
      }
      const entry = builtEntry(module, adminManifestUrl(name, origin));
      const previous = entries.get(name);
      entries.set(name, entry);
      if (previous?.remote.contentHash !== entry.remote.contentHash) {
        writeManifest();
        if (previous) {
          options.log(
            `${name}: mf-manifest.json changed; restart the API (zaytra dev) so adminExtensions returns the new contentHash`,
          );
        }
      }
      options.log(`${name}: built, reload the page`);
    });
  });

  return {
    origin,
    ready,
    async close() {
      await Promise.all(
        watchings.map(
          (watching) => new Promise<void>((resolve) => watching.close(() => resolve())),
        ),
      );
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
