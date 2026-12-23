import { realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { ADMIN_MODULES_PUBLIC_PATH } from "@zaytra/admin-contract/descriptor";

export const CONTENT_TYPES: Record<string, string> = {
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

export function isAdminModulePath(pathname: string): boolean {
  return pathname.startsWith(`${ADMIN_MODULES_PUBLIC_PATH}/`);
}

/**
 * The module file for the request path, or `undefined` if there is no such file or the path escapes the module
 * directory. The path is checked after decoding: the URL parser does not normalize an encoded `/` (`%2F`),
 * so `..` and empty segments are rejected explicitly, and the file must lie inside
 * `<module>/`, not at the root of the modules directory (where `extensions.json` is).
 */
export function resolveAdminModuleFile(modulesDir: string, pathname: string): string | undefined {
  if (!isAdminModulePath(pathname)) {
    return;
  }
  let relative: string;
  try {
    relative = decodeURIComponent(pathname.slice(ADMIN_MODULES_PUBLIC_PATH.length + 1));
  } catch {
    return undefined;
  }
  const segments = relative.split("/");
  if (
    segments.length < 2 ||
    segments.some(
      (segment) =>
        segment === "" ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("\0"),
    )
  ) {
    return undefined;
  }
  const moduleDir = resolve(modulesDir, segments[0]!);
  const file = resolve(moduleDir, ...segments.slice(1));
  if (!file.startsWith(`${moduleDir}${sep}`)) {
    return undefined;
  }
  try {
    const root = join(realpathSync(modulesDir), segments[0]!);
    const canonical = realpathSync(file);
    if (!canonical.startsWith(root + sep) || canonical !== join(root, ...segments.slice(1))) {
      return;
    }
    return statSync(canonical).isFile() ? canonical : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Chunk and `remoteEntry` names contain a content hash, so they are cached forever; the manifest
 * is re-read on every load: its hash is the descriptor's `contentHash`.
 */
export function cacheControlFor(file: string): string {
  return file.endsWith(`${sep}mf-manifest.json`) || file.endsWith(`${sep}mf-stats.json`)
    ? "no-cache"
    : "public, max-age=31536000, immutable";
}
