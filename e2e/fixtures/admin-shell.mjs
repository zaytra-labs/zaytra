import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { resolve } from "node:path";
import { stringify } from "yaml";

export const OPS_ROUTES = "ops-routes.json";

/**
 * Two independent standalone processes with a single browser origin and shared cookie keys. The Ops
 * console is the same server on its own hostname.
 */
export async function startAdmin({ config, env, directory, start, ready }) {
  const { admin } = config;
  const auth = { ...admin.auth, client_ip_header: "x-forwarded-for" };
  const root = resolve("admin/.next/standalone/admin");
  const server = resolve(root, "server.js");
  if (!existsSync(server))
    throw new Error("Run yarn --cwd admin build:runtime before the Admin browser test");
  // Only public runtime configuration and the client secrets of both hosts reach Next.
  // The nearest package.json defines the shell project root. Keep developer .env files
  // outside the test project so only the credentials created by this run are used.
  const project = resolve(directory, "shell");
  mkdirSync(project, { recursive: true });
  writeFileSync(resolve(project, "package.json"), JSON.stringify({ private: true }));
  const path = resolve(project, "shell.yml");
  writeFileSync(
    path,
    stringify({
      global: { environment: "development" },
      admin: { ...admin, auth, enabled: true },
    }),
  );
  // The Ops gateway reads the owning service of every root next to the project configuration.
  cpSync(resolve(directory, OPS_ROUTES), resolve(project, ".zaytra/build", OPS_ROUTES));
  const ports = [admin.server.port, admin.server.port + 1];
  const cookieKeys = () => JSON.stringify({ test: randomBytes(32).toString("base64") });
  const adminKeys = cookieKeys();
  const opsKeys = cookieKeys();
  await Promise.all(
    ports.map(async (port, index) => {
      const child = start(
        "admin-" + index,
        [server],
        {
          PORT: String(port),
          HOSTNAME: "127.0.0.1",
          CONFIG_FILE: path,
          NEXT_TELEMETRY_DISABLED: "1",
          ZAYTRA_ADMIN_INGRESS: "1",
          ADMIN_AUTH_CLIENT_SECRET: env.ADMIN_AUTH_CLIENT_SECRET,
          ADMIN_AUTH_COOKIE_KEYS: adminKeys,
          ADMIN_AUTH_ACTIVE_COOKIE_KID: "test",
          OPS_AUTH_CLIENT_SECRET: env.OPS_AUTH_CLIENT_SECRET,
          OPS_GATEWAY_TOKEN: env.OPS_GATEWAY_TOKEN,
          OPS_AUTH_COOKIE_KEYS: opsKeys,
          OPS_AUTH_ACTIVE_COOKIE_KID: "test",
        },
        {},
      );
      await ready("http://127.0.0.1:" + port + "/sign-in", child);
    }),
  );
  let next = 0;
  const ingress = createServer((req, res) => {
    const incoming = req.url ?? "/";
    if (!incoming.startsWith("/") || incoming.startsWith("//")) return res.writeHead(400).end();
    const pathname = incoming.split("?")[0];
    const api = pathname.startsWith("/api/auth");
    const replica = api ? next++ % ports.length : 0;
    let port = ports[replica];
    if (pathname === admin.graphql.public_path) {
      port = config.gateway.admin.port;
    } else if (pathname.startsWith("/billing/recovery/")) {
      port = config.services.billing.webhook.port;
    }
    const proxy = request(
      {
        host: "127.0.0.1",
        port,
        path: incoming,
        method: req.method,
        headers: {
          ...req.headers,
          "x-zaytra-client-ip": req.socket.remoteAddress,
          // The ingress appends the peer it observed to the value that a client may have forged.
          "x-forwarded-for":
            "192.0.2.77, " + (req.headers["x-test-client-ip"] ?? req.socket.remoteAddress),
        },
      },
      (response) => {
        res.writeHead(response.statusCode ?? 502, {
          ...response.headers,
          ...(api ? { "x-test-replica": String(replica) } : {}),
        });
        response.pipe(res);
      },
    );
    proxy.once("error", () => res.writeHead(502).end());
    req.pipe(proxy);
  });
  await new Promise((accept, reject) =>
    ingress.once("error", reject).listen(admin.ingress.port, "127.0.0.1", accept),
  );
  return ingress;
}
