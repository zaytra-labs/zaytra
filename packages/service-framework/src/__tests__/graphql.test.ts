import "reflect-metadata";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { ResolverError } from "@zaytra/graphql-resolver";
import { ActionRegistry, AuthorizationError, ServiceBroker } from "@zaytra/service-runtime";
import { UseCase } from "../bases.js";
import { defineService } from "../definition.js";
import { runtimeOfContext } from "../graphql/resolver.js";
import { formatAuthorizationError, startAdminGraphqlServer } from "../graphql/server.js";
import { ServiceHost } from "../runtime.js";
import { emptyDeclaration, fakeBroker, testConfig } from "./helpers.js";

const schemaDirectory = mkdtempSync(join(tmpdir(), "service-framework-schema-"));
writeFileSync(
  join(schemaDirectory, "schema.graphql"),
  "type Query { whoami: String\n  whoamiFromContext: String\n  denied: String\n  failed: String\n  missingSubject: String }\n",
);

const claims = {
  sessionId: "session-1",
  grant: {
    id: "018f8f6d-7980-7000-9000-000000000001",
    scopes: ["openid"],
    expiresAt: 4_102_444_800_000,
    expirySource: "grant" as const,
  },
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
  const broker = new ServiceBroker(new ActionRegistry(), { serviceName: "demo" }, {
    instanceId: "test",
    getDescriptor: () => ({
      declaration: {
        policies: [
          { resource: "org.projects", action: "write", organizationPath: "organizationId" },
        ],
      },
    }),
    start: () => {
      throw new Error("Denied workflow must not start");
    },
  } as never);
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
    resolvers: {
      resolvers: {
        Query: {
          whoami: () => runtime.runUseCase(WhoAmI, undefined),
          whoamiFromContext: (_parent: unknown, _args: unknown, context: never) =>
            runtimeOfContext(context).runUseCase(WhoAmI, undefined),
          missingSubject: () => {
            throw new AuthorizationError(
              [{ message: "Subject is missing", field: null, code: "UNAUTHENTICATED" }],
              "project.data",
              "write",
            );
          },
          denied: () =>
            broker.runWorkflow(
              "demo.update",
              { organizationId: claims.organizationId },
              { source: "content", resourceId: "demo", operation: "update" },
              {
                adminContext: {
                  ...claims,
                  permissions: [],
                  isOrganizationOwner: false,
                },
              },
            ),
          failed: () => {
            throw new Error("Storage failed");
          },
        },
      },
    },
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

  // Apollo Server clones the context of every operation; the runtime binding must survive it, as
  // the resolvers generated by `zaytra add service` reach the runtime through `runtimeOfContext`.
  it("binds the runtime to the context that resolvers receive", async () => {
    const app = await start();
    const response = await app.inject({
      ...query(),
      payload: { query: "{ whoamiFromContext }" },
    });
    expect(response.json()).toEqual({
      data: { whoamiFromContext: "graphql:project-1:user-1:hooked" },
    });
  });

  it("SC-f8d3 answers a policy denial with FORBIDDEN instead of an internal error", async () => {
    const app = await start();
    const response = await app.inject({ ...query(), payload: { query: "{ denied }" } });
    const [error] = response.json().errors;
    expect(error.message).toBe("Access denied: org.projects:write");
    expect(error.extensions.code).toBe("FORBIDDEN");
    expect(error.extensions.stacktrace).toBeUndefined();
  });

  it("SC-f8d5: preserves INTERNAL_SERVER_ERROR for ordinary execution errors", async () => {
    const app = await start();
    const response = await app.inject({ ...query(), payload: { query: "{ failed }" } });
    expect(response.json().errors[0].extensions.code).toBe("INTERNAL_SERVER_ERROR");
  });

  it("SC-f8d4 preserves UNAUTHENTICATED when the subject is missing", async () => {
    const app = await start({ requireAuth: false });
    const response = await app.inject({ ...query({}), payload: { query: "{ missingSubject }" } });
    const [error] = response.json().errors;
    expect(error.extensions.code).toBe("UNAUTHENTICATED");
    expect(error.extensions.stacktrace).toBeUndefined();
  });

  it("unwraps a nested resolver failure and formats a revived workflow denial as FORBIDDEN", () => {
    const revived = Object.assign(new Error("Access denied: project.data:write"), {
      name: "AuthorizationError",
      errors: [{ message: "Access denied", field: null, code: "FORBIDDEN" }],
      resource: "project.data",
      action: "write",
    });
    const formatted = formatAuthorizationError(
      { message: "Unexpected error", extensions: { code: "INTERNAL_SERVER_ERROR" } },
      {
        originalError: new ResolverError("Failed to resolve field", {
          cause: revived,
          field: "update",
          type: "Mutation",
        }),
      },
    );
    expect(formatted).toEqual({
      message: "Access denied: project.data:write",
      extensions: { code: "FORBIDDEN" },
    });
  });

  it("leaves an unrelated error named AuthorizationError as it is", () => {
    const foreign = Object.assign(new Error("token rejected by provider"), {
      name: "AuthorizationError",
    });
    const formattedError = {
      message: "Unexpected error",
      extensions: { code: "INTERNAL_SERVER_ERROR" },
    };
    expect(formatAuthorizationError(formattedError, { originalError: foreign })).toBe(
      formattedError,
    );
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
