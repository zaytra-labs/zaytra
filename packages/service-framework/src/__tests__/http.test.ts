import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it } from "@jest/globals";
import type { FastifyInstance } from "fastify";
import { defineService, type ServiceDefinition } from "../definition.js";
import { serviceServerStarters, serviceListenerPorts } from "../http.js";
import { ServiceHost } from "../runtime.js";
import { emptyDeclaration, fakeBroker, testConfig } from "./helpers.js";

const directory = mkdtempSync(join(tmpdir(), "framework-http-"));
writeFileSync(join(directory, "schema.graphql"), "type Query { ping: String }");
const hosts: ServiceHost[] = [];
const originalKeys = process.env.ADMIN_CONTEXT_PUBLIC_KEYS;
afterEach(async () => {
  for (const host of hosts.splice(0)) {
    await host.close();
  }
  if (originalKeys === undefined) {
    delete process.env.ADMIN_CONTEXT_PUBLIC_KEYS;
  } else {
    process.env.ADMIN_CONTEXT_PUBLIC_KEYS = originalKeys;
  }
});
async function start(
  definition: ServiceDefinition,
  roles: ("api" | "worker")[] = ["api"],
  config = {},
) {
  const host = new ServiceHost(
    definition,
    {
      broker: fakeBroker(definition.name),
      config: testConfig({ [definition.name]: config }),
      roles,
      declaration: emptyDeclaration(definition.name),
    },
    serviceServerStarters(definition, {
      global: { environment: "development" },
      schemaDirectory: directory,
    }),
  );
  hosts.push(host);
  await host.initialize();
  await host.startServers();
  return host;
}

describe("HTTP listeners", () => {
  it("reports only enabled non-ephemeral listeners for bootstrap port conflict checks", () => {
    const definition = defineService({
      name: "demo",
      options: {
        http: {
          ingress: { port: { config: "public_http.port" }, roles: ["api"] },
          metrics: { port: "metrics", roles: "all" },
          optional: { port: "optional", roles: "all", optional: true },
        },
      },
    });
    const config = { public_http: { port: 1000 }, ports: { metrics: 2000 } };
    expect(serviceListenerPorts(definition, config, ["api"])).toEqual([
      { name: "ingress", port: 1000 },
      { name: "metrics", port: 2000 },
    ]);
    expect(serviceListenerPorts(definition, config, ["worker"])).toEqual([
      { name: "metrics", port: 2000 },
    ]);
    expect(serviceListenerPorts(definition, {}, ["api"])).toEqual([]);
  });
  it("mounts ordered plugins and admin GraphQL on one listener, preserves health/readiness", async () => {
    process.env.ADMIN_CONTEXT_PUBLIC_KEYS = JSON.stringify({
      test: generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" }),
    });
    let app!: FastifyInstance;
    let ready = false;
    const order: number[] = [];
    await start(
      defineService({
        name: "demo",
        options: {
          graphql: { admin: { mount: "public", requireAuth: false, requireProject: false } },
          http: {
            public: {
              port: "public",
              roles: ["api"],
              host: "127.0.0.1",
              logger: false,
              health: false,
              readiness: () => ready,
              plugins: [
                async (instance) => {
                  app = instance;
                  order.push(1);
                  instance.get("/healthz", async () => ({ custom: true }));
                },
                async (instance) => {
                  order.push(2);
                  instance.get("/oauth", async () => "oauth");
                },
              ],
            },
          },
        },
        graphql: { admin: { resolvers: { Query: { ping: () => "pong" } } } },
      }),
    );
    expect(order).toEqual([1, 2]);
    expect(app.server.listening).toBe(true);
    expect((await app.inject({ method: "GET", url: "/healthz" })).json()).toEqual({ custom: true });
    expect((await app.inject({ method: "GET", url: "/readyz" })).statusCode).toBe(503);
    ready = true;
    expect((await app.inject({ method: "GET", url: "/readyz" })).statusCode).toBe(200);
    expect(
      (
        await app.inject({ method: "POST", url: "/graphql", payload: { query: "{ ping }" } })
      ).json(),
    ).toEqual({ data: { ping: "pong" } });
    await hosts[0]!.close();
    expect(app.server.listening).toBe(false);
  });

  it("SC-y5r1: starts metrics in a worker role, but skips API-only and unconfigured optional listeners", async () => {
    let app!: FastifyInstance;
    let failed = false;
    let apiStarted = false;
    const host = await start(
      defineService({
        name: "demo",
        options: {
          http: {
            metrics: {
              port: "metrics",
              roles: "all",
              host: "127.0.0.1",
              logger: false,
              health: async () => {
                if (failed) {
                  throw new Error("DB down");
                }
                return { rows: [1] };
              },
              plugins: [
                async (instance) => {
                  app = instance;
                  instance.get("/metrics", async () => "counter 1");
                },
              ],
            },
            optional: {
              port: "absent",
              roles: "all",
              optional: true,
              server: async () => {
                throw new Error("must not start");
              },
            },
            api: {
              port: "api",
              roles: ["api"],
              server: async () => {
                apiStarted = true;
                return { close() {} };
              },
            },
          },
        },
      }),
      ["worker"],
    );
    expect(apiStarted).toBe(false);
    expect((await app.inject({ method: "GET", url: "/metrics" })).body).toBe("counter 1");
    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    failed = true;
    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(503);
    await host.close();
    expect(app.server.listening).toBe(false);
  });

  it("passes custom-path ports to custom servers and closes them before services", async () => {
    const events: string[] = [];
    const host = await start(
      defineService({
        name: "demo",
        options: {
          services: {
            host: {
              create: () => ({}),
              close: () => {
                events.push("service");
              },
            },
          },
          http: {
            ingress: {
              port: { config: "public_http.port" },
              roles: ["api"],
              server: async ({ port, extensions }) => {
                expect(port).toBe(12345);
                expect(extensions).toBeDefined();
                return {
                  close: () => {
                    events.push("server");
                  },
                };
              },
            },
          },
        },
      }),
      ["api"],
      { public_http: { port: 12345 } },
    );
    await host.close();
    expect(events).toEqual(["server", "service"]);
  });

  it("SC-v8n3: shutdown closes the listener and the resources of every service", async () => {
    const apps: FastifyInstance[] = [];
    const released: string[] = [];
    const runtime = await Promise.all(
      ["iam", "media", "notifications"].map((name) =>
        start(
          defineService({
            name,
            options: {
              services: { pool: { create: () => ({}), close: () => void released.push(name) } },
              http: {
                public: {
                  port: "public",
                  roles: ["api"],
                  host: "127.0.0.1",
                  logger: false,
                  plugins: [async (instance) => void apps.push(instance)],
                },
              },
            },
          }),
        ),
      ),
    );
    expect(apps.map(({ server }) => server.listening)).toEqual([true, true, true]);
    await Promise.all(runtime.map((host) => host.close()));
    expect(apps.map(({ server }) => server.listening)).toEqual([false, false, false]);
    expect(released.sort()).toEqual(["iam", "media", "notifications"]);
  });
});
