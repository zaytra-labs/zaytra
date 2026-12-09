/**
 * Admin module development mode. `zaytra admin dev` writes dev descriptors with its own server URL to
 * a separate `extensions.dev.json`, not to the build's `extensions.json`: the build file goes into the image, and
 * localhost URLs must not end up there. The dev file is read only when `ZAYTRA_ADMIN_DEV=1`, which
 * `zaytra dev` sets: the `apps` service takes descriptors from it, and the shell adds the origin of their
 * remote to the allowed ones, so the dev origin does not need to be written into `admin.asset_origins`.
 *
 * A module without dependencies on the configuration loader: it is bundled into both the root entry and
 * `@zaytra/service-config/platform`, and the caller passes the project root.
 */
import fs from "node:fs";
import path from "node:path";

/** Project build directory relative to the root. */
export const PROJECT_BUILD_DIR = ".zaytra/build";
/** Built admin modules relative to the build directory. */
export const ADMIN_EXTENSIONS_FILE = "admin/extensions.json";
/** `zaytra admin dev` dev descriptors relative to the build directory. */
export const ADMIN_EXTENSIONS_DEV_FILE = "admin/extensions.dev.json";
/** Enables reading `extensions.dev.json`; set by `zaytra dev`. */
export const ADMIN_DEV_ENV = "ZAYTRA_ADMIN_DEV";

export function isAdminDevMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[ADMIN_DEV_ENV] === "1";
}

export function adminExtensionsDevPath(root: string): string {
  return path.join(root, PROJECT_BUILD_DIR, ADMIN_EXTENSIONS_DEV_FILE);
}

/**
 * Origins of the modules' dev server from `extensions.dev.json`; outside dev mode or without the file the list is empty.
 * The file schema is validated by the `apps` service; only absolute `manifestUrl` values are taken here.
 */
export function adminDevAssetOrigins(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
  if (!isAdminDevMode(env)) {
    return [];
  }
  const file = adminExtensionsDevPath(root);
  if (!fs.existsSync(file)) {
    return [];
  }
  const manifest = JSON.parse(fs.readFileSync(file, "utf8")) as {
    extensions?: { remote?: { manifestUrl?: unknown } }[];
  };
  const origins = new Set<string>();
  for (const entry of manifest.extensions ?? []) {
    const manifestUrl = entry.remote?.manifestUrl;
    const url = typeof manifestUrl === "string" ? URL.parse(manifestUrl) : null;
    if (url && /^https?:$/.test(url.protocol)) {
      origins.add(url.origin);
    }
  }
  return [...origins].sort();
}
