import { CacheSession } from "@zaytra/cache";
import "reflect-metadata";
import { afterEach, describe, expect, it } from "@jest/globals";
import { setServiceDeclarations, type RuntimeRole } from "@zaytra/service-config";
import {
  Action,
  Policy,
  WORKFLOW_EXECUTION_SCOPE,
  Workflow,
  ValidationError,
  contributions,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { PlatformEventHandler } from "@zaytra/service-runtime/platform";
import { ServiceActions, ServiceEventHandlers, ServiceWorkflow, UseCase } from "../bases.js";
import { defineService, service, type ServiceDefinition } from "../definition.js";
import { ServiceHost, orderByDependencies } from "../runtime.js";
import { emptyDeclaration, fakeBroker, testConfig } from "./helpers.js";

const adminCall = {
  correlationId: "corr-1",
  adminContext: {
    organizationId: "org-1",
    user: { id: "user-1" },
    project: { id: "project-1" },
  },
} as unknown as BrokerCallContext;

function host(definition: ServiceDefinition, roles: readonly RuntimeRole[] = ["api", "worker"]) {
  const broker = fakeBroker(definition.name);
  const runtime = new ServiceHost(definition, {
    broker,
    config: testConfig({ demo: { limit: 3 } }),
    roles: [...roles],
    declaration: emptyDeclaration(definition.name) as never,
  });
  return { broker, runtime };
}

afterEach(() => setServiceDeclarations([]));

describe("orderByDependencies", () => {
  it("creates dependencies first", () => {
    const create = () => ({});
    expect(
      orderByDependencies(
        [
          ["mailer", { create, dependsOn: ["templates"] }],
          ["templates", { create }],
        ],
        "demo",
      ),
    ).toEqual(["templates", "mailer"]);
  });

  it("reports a cycle", () => {
    const create = () => ({});
    expect(() =>
      orderByDependencies(
        [
          ["a", { create, dependsOn: ["b"] }],
          ["b", { create, dependsOn: ["a"] }],
        ],
        "demo",
      ),
    ).toThrow('Service "demo" has a service cycle: a -> b -> a');
  });
});

describe("ServiceHost", () => {
  it("closes initialized services when a later factory fails", async () => {
    const closed: string[] = [];
    const { runtime } = host(
      defineService({
        name: "demo",
        options: {
          services: {
            client: {
              phase: "infra",
              create: () => ({}),
              close: () => {
                closed.push("client");
              },
            },
            domain: {
              create: () => {
                throw new Error("domain failed");
              },
            },
          },
        },
      }),
    );
    await expect(runtime.initialize()).rejects.toThrow("domain failed");
    expect(closed).toEqual(["client"]);
    await runtime.close();
    expect(closed).toEqual(["client"]);
  });

  it("continues shutdown when a server or onStop hook fails", async () => {
    const closed: string[] = [];
    const runtime = new ServiceHost(
      defineService({
        name: "demo",
        options: {
          services: {
            client: {
              create: () => ({}),
              close: () => {
                closed.push("client");
              },
            },
          },
          lifecycle: {
            onStop: {
              run: () => {
                closed.push("onStop");
                throw new Error("hook failed");
              },
            },
          },
        },
      }),
      {
        broker: fakeBroker("demo"),
        config: testConfig(),
        roles: ["api"],
        declaration: emptyDeclaration("demo"),
      },
      [
        async () => ({
          close: () => {
            closed.push("server");
            throw new Error("server failed");
          },
        }),
      ],
    );
    await runtime.initialize();
    await runtime.startServers();
    await expect(runtime.close()).rejects.toThrow("shutdown failed");
    expect(closed).toEqual(["server", "onStop", "client"]);
  });
  it("registers a workflow under the configName used by enqueue and recovery", async () => {
    class ConfiguredDemoWorkflow extends ServiceWorkflow {
      @Workflow("demo.configured", { configName: "configured-demo" })
      async run() {}
    }
    let registered: any;
    const broker = Object.assign(fakeBroker("demo"), {
      getWorkflowRegistry: () => ({
        register: (_name: string, value: unknown) => {
          registered = value;
        },
        deregister: () => {},
      }),
    });
    const runtime = new ServiceHost(
      defineService({
        name: "demo",
        options: {},
        workflows: [{ name: "demo.configured", load: async () => ConfiguredDemoWorkflow }],
      }),
      {
        broker,
        config: testConfig(),
        roles: ["api"],
        declaration: {
          ...emptyDeclaration("demo"),
          workflows: [
            {
              name: "demo.configured",
              className: "ConfiguredDemoWorkflow",
              configName: "configured-demo",
              execution: "direct",
              group: "api",
              policies: [],
            },
          ],
        },
      },
    );
    await runtime.initialize();
    expect(registered.instance.name).toBe("configured-demo");
    await runtime.close();
  });
  it("creates services by phase, starts them and closes them in reverse order", async () => {
    const events: string[] = [];
    const tracked = (
      name: string,
      phase: "infra" | "domain",
      roles?: readonly ("api" | "worker")[],
    ) =>
      service({
        phase,
        ...(roles ? { roles } : {}),
        create: ({ repos }) => {
          events.push(`create:${name}:${Object.keys(repos).join(",")}`);
          return { name };
        },
        start: () => void events.push(`start:${name}`),
        close: () => void events.push(`close:${name}`),
      });
    class ItemsRepository {}
    const { runtime } = host(
      defineService({
        name: "demo",
        options: {
          services: {
            domainService: tracked("domainService", "domain"),
            client: tracked("client", "infra"),
            workerOnly: tracked("workerOnly", "domain", ["worker"]),
          },
          lifecycle: {
            onStart: { run: () => void events.push("onStart") },
            onStop: { run: () => void events.push("onStop") },
            onReady: { roles: ["scheduler"], run: () => void events.push("onReady") },
          },
        },
        repositories: { items: ItemsRepository },
      }),
      ["api"],
    );
    await runtime.initialize();
    await runtime.ready();
    await runtime.close();
    expect(events).toEqual([
      "create:client:",
      "start:client",
      "create:domainService:items",
      "start:domainService",
      "onStart",
      "onStop",
      "close:domainService",
      "close:client",
    ]);
    expect(runtime.config).toEqual({ limit: 3 });
  });

  it("runs an action in the service context and the use case inside it", async () => {
    class Describe extends UseCase<{ suffix: string }, string> {
      async execute(input: { suffix: string }) {
        return `${this.ctx.scope.projectId}:${this.ctx.user?.id}:${this.ctx.tenant}:${input.suffix}`;
      }
    }
    class DemoActions extends ServiceActions {
      @Action("describe")
      async describe(params: { suffix: string }) {
        return this.useCase(Describe, params);
      }
    }
    const { broker, runtime } = host(
      defineService({
        name: "demo",
        options: { context: { action: (base) => ({ tenant: base.scope.organizationId }) } },
        actions: [DemoActions],
      }),
    );
    await runtime.initialize();
    await expect(broker.actions.get("demo.describe")!({ suffix: "x" }, adminCall)).resolves.toBe(
      "project-1:user-1:org-1:x",
    );
  });

  it("turns use case errors into a result only when it declares errors: result", async () => {
    class Fails extends UseCase<void, { ok: boolean; message?: string }> {
      static override errors = "result" as const;
      async execute(): Promise<{ ok: boolean }> {
        throw new ValidationError([{ message: "bad input" }] as never);
      }
      protected override handleError(error: unknown) {
        return { ok: false, message: (error as Error).message };
      }
    }
    class Throws extends UseCase<void, never> {
      async execute(): Promise<never> {
        throw new Error("boom");
      }
    }
    const { runtime } = host(defineService({ name: "demo", options: {} }));
    await runtime.initialize();
    await expect(runtime.runUseCase(Fails, undefined)).resolves.toMatchObject({ ok: false });
    await expect(runtime.runUseCase(Throws, undefined)).rejects.toThrow("boom");
  });

  it("creates loaders per context on first access", async () => {
    let created = 0;
    const { runtime } = host(
      defineService({
        name: "demo",
        options: {},
        loaders: { items: ({ ctx }) => ({ id: ++created, requestId: ctx.requestId }) },
      }),
    );
    await runtime.initialize();
    const first = runtime.createContext("graphql", { requestId: "r-1" });
    const second = runtime.createContext("graphql", { requestId: "r-2" });
    expect(created).toBe(0);
    expect(first.loaders.items).toEqual({ id: 1, requestId: "r-1" });
    expect(first.loaders.items).toBe(first.loaders.items);
    expect(second.loaders.items).toEqual({ id: 2, requestId: "r-2" });
  });

  it("starts a workflow by its short name with the admin context of the request", async () => {
    const { broker, runtime } = host(defineService({ name: "demo", options: {} }));
    await runtime.initialize();
    const context = runtime.createContext("graphql", {
      adminContext: adminCall.adminContext as never,
    });
    const idempotency = { requestId: "r-1" } as never;
    await context.workflows.export({ id: 1 }, { idempotency });
    expect(broker.calls).toEqual([
      {
        method: "runWorkflow",
        args: ["demo.export", { id: 1 }, idempotency, { adminContext: adminCall.adminContext }],
      },
    ]);
  });

  it("subscribes a handler to event types contributed by every service at registration", async () => {
    class AuditHandlers extends ServiceEventHandlers {
      @PlatformEventHandler(contributions("auditedEvents"), { emptyList: "skip" })
      async record() {
        return { service: this.ctx.service };
      }
    }
    const definition = defineService({ name: "demo", options: {}, handlers: [AuditHandlers] });
    setServiceDeclarations([
      { ...emptyDeclaration("a"), contributions: { auditedEvents: ["b.created", "a.created"] } },
      { ...emptyDeclaration("b"), contributions: { auditedEvents: ["a.created"] } },
    ] as never);
    const { broker, runtime } = host(definition);
    await runtime.initialize();
    expect([...broker.actions.keys()]).toEqual(["demo.a.created", "demo.b.created"]);
    await expect(
      broker.actions.get("demo.a.created")!({ event: { context: {} } }, {} as BrokerCallContext),
    ).resolves.toEqual({ service: "demo" });

    setServiceDeclarations([]);
    const empty = host(definition);
    await empty.runtime.initialize();
    expect(empty.broker.actions.size).toBe(0);
  });

  describe("workflow declaration parity", () => {
    function workflowHost(Workflow: new () => object, policies: unknown[]) {
      const broker = Object.assign(fakeBroker("demo"), {
        getWorkflowRegistry: () => ({ register: () => {}, deregister: () => {} }),
      });
      return new ServiceHost(
        defineService({
          name: "demo",
          options: {},
          workflows: [{ name: "demo.guarded", load: async () => Workflow as never }],
        }),
        {
          broker,
          config: testConfig(),
          roles: ["api"],
          declaration: {
            ...emptyDeclaration("demo"),
            workflows: [
              {
                name: "demo.guarded",
                className: "Renamed",
                execution: "direct",
                group: "api",
                policies: policies as never,
              },
            ],
          },
        },
      );
    }

    it("refuses a workflow whose @Policy is missing from the generated declaration", async () => {
      class GuardedWorkflow extends ServiceWorkflow {
        @Workflow("guarded")
        @Policy({ resource: "demo.items", action: "write", organizationPath: "organizationId" })
        async run() {}
      }
      await expect(workflowHost(GuardedWorkflow, []).initialize()).rejects.toThrow(
        "Workflow demo.guarded does not match its generated declaration (policies)",
      );
    });

    it("accepts a matching declaration regardless of the bundled class name", async () => {
      class GuardedWorkflow extends ServiceWorkflow {
        @Workflow("guarded")
        @Policy({ resource: "demo.items", action: "write", organizationPath: "organizationId" })
        async run() {}
      }
      const runtime = workflowHost(GuardedWorkflow, [
        { organizationPath: "organizationId", action: "write", resource: "demo.items" },
      ]);
      await runtime.initialize();
      await runtime.close();
    });
  });

  describe("workflow context", () => {
    async function scopedWorkflow(hook?: (base: any, source: any) => Record<string, unknown>) {
      let instance: any;
      class ScopedWorkflow extends ServiceWorkflow {
        @Workflow("scoped")
        async run() {}
      }
      const broker = Object.assign(fakeBroker("demo"), {
        getWorkflowRegistry: () => ({
          register: (_name: string, value: { instance: unknown }) => {
            instance = value.instance;
          },
          deregister: () => {},
        }),
      });
      const runtime = new ServiceHost(
        defineService({
          name: "demo",
          options: hook ? { context: { workflow: hook } } : {},
          workflows: [{ name: "demo.scoped", load: async () => ScopedWorkflow }],
        }),
        {
          broker,
          config: testConfig(),
          roles: ["worker"],
          declaration: {
            ...emptyDeclaration("demo"),
            workflows: [
              {
                name: "demo.scoped",
                className: "ScopedWorkflow",
                execution: "direct",
                group: "api",
                policies: [],
              },
            ],
          },
        },
      );
      await runtime.initialize();
      const run = (args: unknown[]) =>
        instance[WORKFLOW_EXECUTION_SCOPE](args, async () => runtime.contexts.require());
      return { runtime, instance, run, broker };
    }

    const session = {
      subject: "user-1",
      sessionId: "session",
      mode: "TENANT",
      admittedAt: 5000,
      grant: {
        id: "018f8f6d-7980-7000-9000-000000000001",
        scopes: ["openid"],
        expiresAt: 60000,
        expirySource: "grant",
      },
    } as const;

    it("SC-m0a3 passes the original execution to a child on a generated service", async () => {
      const { runtime, run, broker } = await scopedWorkflow();
      const organization = { organizationId: "org-1", projectId: "project-1" };
      const execution = {
        callerService: "other",
        scope: { kind: "organization", instanceId: "test", ...organization },
        authorization: { ...session, kind: "tenant", ...organization },
      };
      const context = await run([{ context: { requestId: "req-1" } }, execution]);
      expect(context).toMatchObject({
        service: "demo",
        kind: "workflow",
        requestId: "req-1",
        requestTimestamp: 5000,
        scope: { instanceId: "test", ...organization },
        user: { id: "user-1" },
        execution,
      });
      const idempotency = { source: "workflow", workflowId: "parent", stepId: "child" };
      await context.workflows.child.start({}, { idempotency });
      expect(broker.calls.at(-1)).toEqual({
        method: "startWorkflow",
        args: ["demo.child", {}, idempotency, { workflowContext: execution }],
      });
      expect(() =>
        context.workflows.child.start({}, { idempotency, adminContext: adminCall.adminContext }),
      ).toThrow("cannot override");
      await runtime.close();
    });

    it("SC-m0d1 never restores user authority from the business input", async () => {
      const { runtime, run } = await scopedWorkflow();
      const input = {
        context: { organizationId: "org-2", projectId: "project-2", userId: "user-2" },
      };
      await expect(run([input])).rejects.toThrow("verified workflow execution");
      const execution = {
        callerService: "demo",
        scope: {
          kind: "organization",
          instanceId: "test",
          organizationId: "org-2",
          projectId: "project-2",
        },
      };
      const context = await run([input, execution]);
      expect(context.scope).toEqual({
        instanceId: "test",
        organizationId: "org-2",
        projectId: "project-2",
      });
      expect(context.user).toBeUndefined();
      await runtime.close();
    });

    it("SC-m0d1 restores an account cache for the body and compensation, then releases it", async () => {
      const { runtime, instance } = await scopedWorkflow();
      const execution = {
        callerService: "demo",
        scope: { kind: "instance", instanceId: "test" },
        authorization: { ...session, kind: "account" },
      };
      const outer = new CacheSession({
        organizationId: "old",
        projectId: "old-project",
        user: "other",
      });
      await CacheSession.run(async () => {
        for (const phase of ["run", "compensate"]) {
          await instance[WORKFLOW_EXECUTION_SCOPE]([{}, execution], async () => {
            expect(runtime.contexts.require().execution).toBe(execution);
            expect(CacheSession.current()?.context).toEqual({ instanceId: "test", user: "user-1" });
            return phase;
          });
          expect(CacheSession.current()).toBe(outer);
        }
      }, outer);
      await runtime.close();
    });
    it("passes input, execution and instance to the workflow hook and merges its fields", async () => {
      const seen: any[] = [];
      const { runtime, instance, run } = await scopedWorkflow((base, source) => {
        seen.push({ base, source });
        return { deferred: [] };
      });
      const input = { context: { organizationId: "org-3" } };
      const execution = {
        callerService: "demo",
        scope: { kind: "organization", instanceId: "test", organizationId: "org-3" },
        authorization: { ...session, kind: "tenant", organizationId: "org-3", subject: "user-3" },
      };
      const context = await run([input, execution]);
      expect(context.deferred).toEqual([]);
      expect(seen[0].source).toEqual({ input, execution, instance });
      expect(seen[0].base).toBe(context);
      expect(context.execution).toBe(execution);
      await runtime.close();
    });
  });

  it("refuses a dependency that is not created for the runtime roles", async () => {
    const { runtime } = host(
      defineService({
        name: "demo",
        options: {
          services: {
            transport: service({ roles: ["api"], create: () => ({}) }),
            mailer: service({ dependsOn: ["transport"], create: () => ({}) }),
          },
        },
      }),
      ["worker"],
    );
    await expect(runtime.initialize()).rejects.toThrow(
      'factory "mailer" depends on transport, which is not created in phase "domain" for roles worker',
    );
  });

  it("does not run onStop when onStart never completed", async () => {
    const events: string[] = [];
    const { runtime } = host(
      defineService({
        name: "demo",
        options: {
          lifecycle: {
            onStart: {
              run: () => {
                throw new Error("start failed");
              },
            },
            onStop: { run: () => void events.push("onStop") },
          },
        },
      }),
    );
    await expect(runtime.initialize()).rejects.toThrow("start failed");
    expect(events).toEqual([]);
  });

  it("builds an event handler context from the event when there is no admin context", async () => {
    class Handlers extends ServiceEventHandlers {
      @PlatformEventHandler(["demo.created"])
      async created() {
        return { requestId: this.ctx.requestId, user: this.ctx.user, scope: this.ctx.scope };
      }
    }
    const { broker, runtime } = host(
      defineService({ name: "demo", options: {}, handlers: [Handlers] }),
    );
    await runtime.initialize();
    await expect(
      broker.actions.get("demo.demo.created")!(
        { event: { context: { organizationId: "org-1", userId: "user-1", correlationId: "c-1" } } },
        {} as BrokerCallContext,
      ),
    ).resolves.toEqual({
      requestId: "c-1",
      user: { id: "user-1" },
      scope: { organizationId: "org-1" },
    });
  });

  it("stops schedules before shutdown and does not restart them", async () => {
    const { runtime } = host(defineService({ name: "demo", options: {} }), ["scheduler"]);
    await runtime.initialize();
    await runtime.stopSchedules();
    await runtime.ready();
    expect((runtime as unknown as { schedules?: unknown }).schedules).toBeUndefined();
    await runtime.close();
  });

  it("does not treat the workflow launcher map as a thenable", async () => {
    const { runtime } = host(defineService({ name: "demo", options: {} }));
    await runtime.initialize();
    const context = runtime.createContext("graphql", {});
    expect((context.workflows as Record<string, unknown>).then).toBeUndefined();
  });

  it("refuses an object of the service created with new", () => {
    class Lonely extends UseCase<void, void> {
      async execute() {
        return this.ctx as never;
      }
    }
    expect(() => new Lonely()).not.toThrow();
    expect(() => (new Lonely() as unknown as { ctx: unknown }).ctx).toThrow(
      "Lonely must be created by the service platform, not with new",
    );
  });
});
