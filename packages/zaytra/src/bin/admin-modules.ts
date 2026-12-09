/**
 * Serving the project's built admin modules (D12): ingress serves
 * `/_zaytra/admin/modules/<module>/**` from `.zaytra/build/admin/<module>/`, i.e. from the shell origin.
 */
import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { ADMIN_MODULES_PUBLIC_PATH } from "@zaytra/admin-contract/descriptor";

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
    return statSync(file).isFile() ? file : undefined;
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

export function serveAdminModule(
  modulesDir: string,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
): void {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  const file = resolveAdminModuleFile(modulesDir, pathname);
  if (!file) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
    return;
  }
  response.writeHead(200, {
    "content-type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
    "content-length": statSync(file).size,
    "cache-control": cacheControlFor(file),
    "x-content-type-options": "nosniff",
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(file).pipe(response);
}
