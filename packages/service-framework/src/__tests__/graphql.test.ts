import "reflect-metadata";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { UseCase } from "../bases.js";
import { defineService } from "../definition.js";
import { startAdminGraphqlServer } from "../graphql/server.js";
import { ServiceHost } from "../runtime.js";
import { emptyDeclaration, fakeBroker, testConfig } from "./helpers.js";

const schemaDirectory = mkdtempSync(join(tmpdir(), "service-framework-schema-"));
writeFileSync(join(schemaDirectory, "schema.graphql"), "type Query { whoami: String }\n");

const claims = {
  organizationId: "org-1",
  user: { id: "user-1" },
  project: { id: "project-1", organizationId: "org-1", name: "demo" },
};
const verifier = {
  verify: (token: string) =>
    token === "second"
      ? { ...claims, user: { id: "user-2" }, project: { ...claims.project, id: "project-2" } }
      : claims,
} as never;

class WhoAmI extends UseCase<void, string> {
  static override readOnly = true;
  async execute() {
    return `${this.ctx.kind}:${this.ctx.scope.projectId}:${this.ctx.user?.id}:${this.ctx.extra}`;
  }
}

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) {
    await close();
  }
});

async function start(options: Parameters<typeof startAdminGraphqlServer>[1]["options"] = {}) {
  const definition = defineService({
    name: "demo",
    options: {
      context: {
        graphql: async () => {
          await new Promise((resolve) => setTimeout(resolve, 1));
          return { extra: "hooked" };
        },
      },
    },
  });
  const runtime = new ServiceHost(definition, {
    broker: fakeBroker("demo"),
    config: testConfig(),
    roles: ["api"],
    declaration: emptyDeclaration("demo") as never,
  });
  await runtime.initialize();
  const server = await startAdminGraphqlServer(runtime, {
    port: 0,
    host: "127.0.0.1",
    schemaDirectory,
    global: { environment: "test" },
    options,
    resolvers: { resolvers: { Query: { whoami: () => runtime.runUseCase(WhoAmI, undefined) } } },
    extensions: {},
    verifier,
  });
  closers.push(() => server.close() as Promise<void>);
  return server.app;
}

const query = (headers: Record<string, string> = { "x-zaytra-admin-context": "signed" }) => ({
  method: "POST" as const,
  url: "/graphql",
  headers: { "content-type": "application/json", ...headers },
  payload: { query: "{ whoami }" },
});

describe("startAdminGraphqlServer", () => {
  it("isolates simultaneous requests across asynchronous context hooks", async () => {
    const app = await start();
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        app.inject(query({ "x-zaytra-admin-context": index % 2 ? "second" : "signed" })),
      ),
    );
    responses.forEach((response, index) => {
      const suffix = index % 2 ? "2" : "1";
      expect(response.json()).toEqual({
        data: { whoami: `graphql:project-${suffix}:user-${suffix}:hooked` },
      });
    });
  });
  it("builds the service context from the verified admin context and the hook", async () => {
    const app = await start();
    const response = await app.inject(query());
    expect(response.json()).toEqual({ data: { whoami: "graphql:project-1:user-1:hooked" } });
  });

  it("requires the admin context by default", async () => {
    const app = await start();
    const response = await app.inject(query({}));
    expect(response.statusCode).toBe(401);
  });

  it("serves health and reports an unhealthy service", async () => {
    const healthy = await start();
    expect((await healthy.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    const unhealthy = await start({ health: () => false });
    expect((await unhealthy.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(503);
  });
});
