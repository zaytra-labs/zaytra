import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { ZaytraAuthHandler } from "./handler.js";

/**
 * Adapt the Fetch handler to Node `http`, Express or Fastify middleware:
 * `app.all("/api/auth/*", toNodeHandler(auth.handler, { origin }))`.
 *
 * `origin` is the public origin of the application; the request path is appended to it.
 */
export function toNodeHandler(handler: ZaytraAuthHandler, options: { origin: string }) {
  const origin = new URL(options.origin).origin;
  return async (request: IncomingMessage, response: ServerResponse) => {
    const target = requestUrl(origin, request.url);
    if (!target) {
      // An absolute-form or malformed request target never reaches the handler.
      response.statusCode = 400;
      response.setHeader("content-type", "application/json");
      response.setHeader("cache-control", "no-store");
      response.end(JSON.stringify({ code: "INVALID_REQUEST" }));
      return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (value === undefined) {
        continue;
      }
      for (const item of Array.isArray(value) ? value : [value]) {
        headers.append(name, item);
      }
    }
    const method = request.method ?? "GET";
    const body =
      method === "GET" || method === "HEAD"
        ? undefined
        : (Readable.toWeb(request) as unknown as ReadableStream<Uint8Array>);
    const result = await handler(
      new Request(target, {
        method,
        headers,
        body,
        ...(body ? { duplex: "half" } : {}),
      } as RequestInit),
    );
    response.statusCode = result.status;
    result.headers.forEach((value, name) => {
      if (name.toLowerCase() !== "set-cookie") {
        response.setHeader(name, value);
      }
    });
    const cookies = result.headers.getSetCookie();
    if (cookies.length) {
      response.setHeader("set-cookie", cookies);
    }
    response.end(Buffer.from(await result.arrayBuffer()));
  };
}

/** The URL of an origin-form request target (`/path?query`) on the public origin. */
function requestUrl(origin: string, target = "/") {
  if (!target.startsWith("/") || target.startsWith("//")) {
    return undefined;
  }
  try {
    const url = new URL(origin + target);
    return url.origin === origin ? url : undefined;
  } catch {
    return undefined;
  }
}
