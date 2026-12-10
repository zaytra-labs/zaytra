#!/usr/bin/env node
/**
 * `zaytra-runtime`: the platform launcher from the `zaytra` package. Runs at the project root (where
 * `zaytra.yml` or the file from `CONFIG_FILE` is); the mode is selected by `ZAYTRA_MODE`
 * (`all`, `backend`, `gateways`, `admin`, `edge`). Process code is taken from the package's `dist/`:
 * bootstrap with the platform manifest, the gateway with the compiled config, and the admin shell.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { request as httpsRequest } from "node:https";
import { createRequire } from "node:module";
import { connect as connectTcp, type Socket } from "node:net";
import { dirname, join, resolve } from "node:path";
import { connect as connectTls } from "node:tls";
import type { Duplex } from "node:stream";
import { getConfig, resolveConfigPath, resolveProjectRoot } from "@zaytra/service-config";
import { isAdminModulePath, serveAdminModule } from "./admin-modules.js";
import { loadProjectEnv } from "./project-env.js";
import {
  PLATFORM_MANIFEST_ENV,
  PLATFORM_MANIFEST_FILE,
  PROJECT_BUILD_DIR,
} from "@zaytra/service-config/platform";

const require = createRequire(import.meta.url);
/** Root of the installed `zaytra` package: the self-reference works from any file of the package. */
const packageRoot = dirname(require.resolve("zaytra/package.json"));
const distDir = join(packageRoot, "dist");

loadProjectEnv();
const config = getConfig();
const projectRoot = resolveProjectRoot();
/** The project's built admin modules (`zaytra admin build`), served by ingress (D12). */
const adminModulesDir = join(projectRoot, PROJECT_BUILD_DIR, "admin");
const mode = process.env.ZAYTRA_MODE ?? "all";
const validModes = new Set(["all", "backend", "gateways", "admin", "edge"]);
if (!validModes.has(mode)) {
  throw new Error(`Unsupported ZAYTRA_MODE: ${mode}`);
}
if ((mode === "all" || mode === "gateways" || mode === "edge") && !config.gateway) {
  throw new Error(`ZAYTRA_MODE=${mode} requires gateway configuration`);
}

const children = new Map<string, ChildProcess>();
let stopping = false;
let exitCode = 0;
let ingress: Server | undefined;

/** One JSON line per event so Loki keeps launcher failures next to application logs. */
function logEvent(level: string, message: string, fields: Record<string, unknown> = {}) {
  process.stderr.write(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      message,
      service: "distribution",
      environment: process.env.ZAYTRA_ENVIRONMENT,
      version: process.env.ZAYTRA_VERSION,
      ...fields,
    }) + "\n",
  );
}

// Stack traces of bundled services point at TypeScript sources instead of dist bundles.
const nodeOptions = /(^|\s)--enable-source-maps(\s|$)/.test(process.env.NODE_OPTIONS ?? "")
  ? process.env.NODE_OPTIONS
  : `${process.env.NODE_OPTIONS ?? ""} --enable-source-maps`.trim();

function start(
  name: string,
  command: string,
  args: readonly string[],
  environment: NodeJS.ProcessEnv = {},
): ChildProcess {
  const child = spawn(command, args, {
    cwd: process.cwd(),
    stdio: "inherit",
    env: { ...process.env, NODE_OPTIONS: nodeOptions, ...environment },
  });
  children.set(name, child);
  child.once("exit", (code, signal) => {
    children.delete(name);
    if (stopping) {
      return;
    }
    logEvent("fatal", "Process exited unexpectedly", {
      process: name,
      exit_code: code,
      signal,
    });
    exitCode = code || 1;
    void shutdown();
  });
  child.once("error", (error) => {
    logEvent("fatal", "Process failed to start", {
      process: name,
      error: {
        type: error.name,
        message: error.message,
        code: (error as NodeJS.ErrnoException).code,
        stack: error.stack,
      },
    });
    exitCode = 1;
    void shutdown();
  });
  return child;
}

function startBackend() {
  start("backend", process.execPath, [join(distDir, "bootstrap", "main.js")], {
    [PLATFORM_MANIFEST_ENV]: join(distDir, PLATFORM_MANIFEST_FILE),
  });
}

/** Project supergraph: `ZAYTRA_SUPERGRAPH` or `.zaytra/build/supergraph-admin.graphql`. */
function supergraphPath(): string {
  const configured = process.env.ZAYTRA_SUPERGRAPH;
  const path = configured
    ? resolve(projectRoot, configured)
    : join(projectRoot, PROJECT_BUILD_DIR, "supergraph-admin.graphql");
  if (!existsSync(path)) {
    throw new Error(`Supergraph is missing: ${path}`);
  }
  return path;
}

function hiveGatewayBin(): string {
  const manifest = require.resolve("@graphql-hive/gateway/package.json");
  const { bin } = require(manifest) as { bin: Record<string, string> };
  return join(dirname(manifest), bin["hive-gateway"]!);
}

function startGateways(supergraph: string) {
  const gateway = config.gateway!;
  start(
    "gateway-admin",
    process.execPath,
    [
      hiveGatewayBin(),
      "supergraph",
      supergraph,
      "-p",
      String(gateway.admin.port),
      "-c",
      join(distDir, "gateway", "gateway-admin.config.js"),
    ],
    {
      ZAYTRA_ADMIN_HEALTH_PORT: "4101",
      ZAYTRA_OBSERVABILITY_PORT: "4101",
      ZAYTRA_GATEWAY_CALLBACK_HOST: "127.0.0.1",
      // Admin context resolver address from zaytra.yml, if the environment does not set it explicitly.
      ...(gateway.admin.access_resolver_url && !process.env.ADMIN_CONTEXT_RESOLVER_URL
        ? { ADMIN_CONTEXT_RESOLVER_URL: gateway.admin.access_resolver_url }
        : {}),
    },
  );
}

/** The admin shell is built in the monorepo and placed in the package's `dist/admin-shell/` (Next standalone). */
function standaloneServer(): string {
  const server = join(distDir, "admin-shell", "server.js");
  if (!existsSync(server)) {
    throw new Error(`Admin shell is missing: ${server}`);
  }
  return server;
}

function startAdmin(server: string) {
  const admin = config.admin!;
  start("admin", process.execPath, [server], {
    HOSTNAME: admin.server.host,
    PORT: String(admin.server.port),
    // The Next server does `chdir` into its directory; the shell reads the same zaytra.yml as the launcher.
    CONFIG_FILE: resolveConfigPath(),
  });
  ingress = createIngress();
}

function proxyHttp(request: IncomingMessage, response: ServerResponse, target: string) {
  const upstream = new URL(request.url ?? "/", target);
  const send = upstream.protocol === "https:" ? httpsRequest : httpRequest;
  const outgoing = send(
    upstream,
    {
      method: request.method,
      headers: request.headers,
    },
    (incoming) => {
      response.writeHead(incoming.statusCode ?? 502, incoming.statusMessage, incoming.headers);
      incoming.pipe(response);
    },
  );
  outgoing.once("error", (error) => {
    logEvent("error", "Upstream proxy failed", {
      method: request.method,
      path: upstream.pathname,
      upstream: upstream.host,
      headers_sent: response.headersSent,
      error: {
        type: error.name,
        message: error.message,
        code: (error as NodeJS.ErrnoException).code,
      },
    });
    if (response.headersSent) {
      response.destroy(error);
      return;
    }
    response.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    response.end("Upstream unavailable\n");
  });
  request.pipe(outgoing);
}

function proxyUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, target: string) {
  const upstream = new URL(request.url ?? "/", target);
  const port = Number(upstream.port || (upstream.protocol === "https:" ? 443 : 80));
  const onConnect = () => {
    const requestLine = `${request.method ?? "GET"} ${upstream.pathname}${upstream.search} HTTP/${request.httpVersion}\r\n`;
    const headers = request.rawHeaders
      .reduce<string[]>((lines, value, index, values) => {
        if (index % 2 === 0) {
          lines.push(`${value}: ${values[index + 1]}`);
        }
        return lines;
      }, [])
      .join("\r\n");
    upstreamSocket.write(`${requestLine}${headers}\r\n\r\n`);
    if (head.length > 0) {
      upstreamSocket.write(head);
    }
    socket.pipe(upstreamSocket).pipe(socket);
  };
  const upstreamSocket =
    upstream.protocol === "https:"
      ? connectTls({ host: upstream.hostname, port }, onConnect)
      : connectTcp({ host: upstream.hostname, port }, onConnect);
  upstreamSocket.once("error", () => socket.destroy());
  socket.once("error", () => upstreamSocket.destroy());
}

function targetFor(pathname: string): string {
  const admin = config.admin!;
  if (
    pathname === admin.graphql.public_path ||
    pathname.startsWith(`${admin.graphql.public_path}/`)
  ) {
    return admin.graphql.upstream_url;
  }
  return `http://127.0.0.1:${admin.server.port}`;
}

async function portReady(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket: Socket = connectTcp({ host: "127.0.0.1", port });
    const done = (ready: boolean) => {
      socket.destroy();
      resolve(ready);
    };
    socket.setTimeout(500);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function ready() {
  if ([...children.values()].some((child) => child.exitCode !== null)) {
    return false;
  }
  const ports = [config.admin!.server.port];
  if (mode === "all" || mode === "edge") {
    ports.push(config.gateway!.admin.port);
  }
  if (mode === "all") {
    ports.push(config.runtimes[config.global.runtime]!.health_port);
  }
  const states = await Promise.all(ports.map(portReady));
  return states.every(Boolean);
}

function createIngress() {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    if (pathname === "/live") {
      response.writeHead(204).end();
      return;
    }
    if (pathname === "/ready") {
      response.writeHead((await ready()) ? 204 : 503).end();
      return;
    }
    if (isAdminModulePath(pathname)) {
      serveAdminModule(adminModulesDir, request, response, pathname);
      return;
    }
    proxyHttp(request, response, targetFor(pathname));
  });
  server.on("upgrade", (request, socket, head) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    proxyUpgrade(request, socket, head, targetFor(pathname));
  });
  const { ingress: address } = config.admin!;
  server.listen(address.port, address.host, () => {
    console.log(`[distribution] Admin is available at http://${address.host}:${address.port}`);
  });
  server.once("error", (error) => {
    console.error("[distribution] ingress failed:", error);
    exitCode = 1;
    void shutdown();
  });
  return server;
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

async function shutdown() {
  if (stopping) {
    return;
  }
  stopping = true;
  const server = ingress;
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  for (const [name, child] of children) {
    if (name !== "backend") {
      child.kill("SIGTERM");
    }
  }
  await Promise.all(
    [...children.entries()]
      .filter(([name]) => name !== "backend")
      .map(([, child]) => waitForExit(child, 5000)),
  );

  const backend = children.get("backend");
  if (backend) {
    backend.kill("SIGTERM");
    await waitForExit(backend, config.workflows?.drain_timeout_ms ?? 30000);
  }

  for (const child of children.values()) {
    child.kill("SIGKILL");
  }
  process.exit(exitCode);
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());

// Process paths are checked before the first one starts: an error leaves no running children.
const adminServer =
  (mode === "all" || mode === "admin" || mode === "edge") && config.admin?.enabled
    ? standaloneServer()
    : undefined;
const gatewaySupergraph =
  mode === "all" || mode === "gateways" || mode === "edge" ? supergraphPath() : undefined;

if (mode === "all" || mode === "backend") {
  startBackend();
}
if (gatewaySupergraph) {
  startGateways(gatewaySupergraph);
}
if (adminServer) {
  startAdmin(adminServer);
}

if (children.size === 0 && !ingress) {
  throw new Error(`ZAYTRA_MODE=${mode} did not enable any process`);
}
