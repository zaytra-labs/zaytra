/**
 * Serving the project's built admin modules (D12): ingress serves
 * `/_zaytra/admin/modules/<module>/**` from `.zaytra/build/admin/<module>/`, i.e. from the shell origin.
 */
import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import {
  cacheControlFor,
  CONTENT_TYPES,
  resolveAdminModuleFile,
} from "@zaytra/service-config/admin-shell";
export {
  cacheControlFor,
  isAdminModulePath,
  resolveAdminModuleFile,
} from "@zaytra/service-config/admin-shell";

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
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    ...(extname(file) === ".svg"
      ? { "content-security-policy": "default-src 'none'; sandbox" }
      : {}),
    "content-type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
    "content-length": size,
    "cache-control": cacheControlFor(file),
    "x-content-type-options": "nosniff",
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const source = createReadStream(file);
  source.once("error", () => response.destroy());
  response.once("close", () => source.destroy());
  source.pipe(response);
}
