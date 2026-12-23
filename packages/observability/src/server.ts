import { createServer, type Server } from "node:http";

export interface ObservabilityServerOptions {
  port: number;
  host?: string;
  isLive?: () => boolean;
  isReady: () => boolean | Promise<boolean>;
  exposition?: () => Promise<{ contentType: string; body: string } | undefined>;
}

export function createHealthHandler(
  options: ObservabilityServerOptions,
): import("node:http").RequestListener {
  return async (request, response) => {
    try {
      const path = request.url?.split("?")[0];
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { allow: "GET, HEAD" }).end();
      } else if (path === "/live") {
        response.writeHead(options.isLive?.() === false ? 503 : 204).end();
      } else if (path === "/ready") {
        response.writeHead((await options.isReady()) ? 204 : 503).end();
      } else if (path === "/metrics") {
        const exposition = await options.exposition?.();
        if (!exposition) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, {
          "content-type": exposition.contentType,
          "cache-control": "no-store",
        });
        response.end(request.method === "HEAD" ? undefined : exposition.body);
      } else {
        response.writeHead(404).end();
      }
    } catch {
      response.writeHead(503).end();
    }
  };
}
export async function startObservabilityServer(
  options: ObservabilityServerOptions,
): Promise<Server> {
  const server = createServer(createHealthHandler(options));
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  await new Promise<void>((resolve, reject) => {
    const fail = (error: Error) => {
      server.close();
      reject(error);
    };
    server.once("error", fail);
    server.listen(options.port, options.host ?? "0.0.0.0", () => {
      server.off("error", fail);
      resolve();
    });
  });
  return server;
}
export async function closeObservabilityServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}
