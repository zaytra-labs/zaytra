import { describe, expect, it } from "@jest/globals";
import { Kernel } from "../Kernel.js";
import { TransactionManager, type TransactionalDatabase } from "../TransactionManager.js";
import { type ExecutionCompleted, type ExecutionStarted } from "@zaytra/workflow-runtime";
import {
  createExtendedProvider,
  installServerExtensions,
  ServiceExtensionLifecycle,
  ServiceExtensionsModule,
  SERVICE_DESCRIPTOR,
} from "./index.js";

const logger = { debug() {}, info() {}, warn() {}, error() {}, trace() {} };
describe("neutral runtime boundaries", () => {
  it("separates kernel body completion from commit and observes nested transactions once", async () => {
    const events: string[] = [];
    const observer = {
      onStart(event: ExecutionStarted) {
        events.push(`${event.boundary}:start`);
      },
      onComplete(event: ExecutionCompleted) {
        events.push(`${event.boundary}:${event.disposition ?? event.outcome}`);
      },
    };
    const txManager = new TransactionManager<TransactionalDatabase<object>, object>(
      {
        async transaction<T>(fn: (tx: object) => Promise<T>) {
          const value = await fn({});
          events.push("database:commit");
          return value;
        },
      },
      { observers: [observer] },
    );
    const script = async () => txManager.run(async () => "value");
    const kernel = new Kernel(
      {},
      logger,
      { repository: { txManager } },
      { observers: [observer], operations: new Map([[script, "fixture.write"]]) },
    );
    expect(await kernel.executeScript(script, { secret: "input" })).toBe("value");
    expect(events).toEqual([
      "transaction:start",
      "kernel:start",
      "kernel:success",
      "database:commit",
      "transaction:committed",
    ]);
  });

  it("preserves rollback and commit errors when observers fail", async () => {
    const events: ExecutionCompleted[] = [];
    const original = new Error("database");
    const observer = {
      onStart() {
        throw new Error("observer");
      },
      onComplete(event: ExecutionCompleted) {
        events.push(event);
        throw new Error("observer");
      },
    };
    const manager = new TransactionManager<TransactionalDatabase<object>, object>(
      {
        async transaction<T>(fn: (tx: object) => Promise<T>) {
          return fn({});
        },
      },
      { observers: [observer] },
    );
    await expect(
      manager.run(async () => {
        throw original;
      }),
    ).rejects.toBe(original);
    expect(events.map((e) => e.disposition)).toEqual(["rolled-back"]);
    const commitFailure = new TransactionManager<TransactionalDatabase<object>, object>(
      {
        async transaction<T>(fn: (tx: object) => Promise<T>) {
          await fn({});
          throw original;
        },
      },
      { observers: [observer] },
    );
    await expect(commitFailure.run(async () => 42)).rejects.toBe(original);
    expect(events[1]?.disposition).toBe("unknown");
    expect(manager.isInTransaction()).toBe(false);
  });

  it("does not report an externally owned transaction as committed", async () => {
    const events: ExecutionCompleted[] = [];
    const manager = new TransactionManager<TransactionalDatabase<object>, object>(
      {
        async transaction<T>(fn: (tx: object) => Promise<T>) {
          return fn({});
        },
      },
      {
        observers: [
          {
            onComplete(e) {
              events.push(e);
            },
          },
        ],
      },
    );
    expect(await manager.runWithExistingTransaction({}, () => manager.run(async () => 7))).toBe(7);
    expect(events).toEqual([]);
  });

  it("attaches, starts, stops, and disposes once with ordered async cleanup", async () => {
    const calls: string[] = [];
    const descriptor = {
      service: "fixture",
      runtime: "test",
      roles: ["api"],
      operations: ["read"],
    };
    const extension = {
      attach() {
        calls.push("attach");
      },
      async start() {
        calls.push("start");
      },
      async stop() {
        await Promise.resolve();
        calls.push("stop");
      },
      dispose() {
        calls.push("dispose");
      },
    };
    const lifecycle = new ServiceExtensionLifecycle(descriptor, [extension, extension]);
    await Promise.all([lifecycle.onModuleInit(), lifecycle.onModuleInit()]);
    await Promise.all([lifecycle.onApplicationShutdown(), lifecycle.onApplicationShutdown()]);
    await lifecycle.onModuleInit();
    expect(calls).toEqual(["attach", "start", "stop", "dispose"]);
    const module = ServiceExtensionsModule.forFeature(descriptor);
    const provider = module.providers?.find(
      (p) => typeof p === "object" && "provide" in p && p.provide === SERVICE_DESCRIPTOR,
    );
    expect(provider).toHaveProperty("useValue.service", "fixture");
  });

  it("decorates explicit provider interfaces without modifying the original client", async () => {
    const client = {
      async read() {
        return 42;
      },
    };
    expect(createExtendedProvider(client, { service: "fixture", dependency: "provider" })).toBe(
      client,
    );
    const wrapped = createExtendedProvider(client, { service: "fixture", dependency: "provider" }, [
      {
        decorate(inner, descriptor) {
          expect(Object.isFrozen(descriptor)).toBe(true);
          return { read: () => inner.read() };
        },
      },
    ]);
    expect(wrapped).not.toBe(client);
    expect(await wrapped.read()).toBe(42);
  });

  it("installs empty and duplicate server plugin lists safely", async () => {
    const server = { hooks: [] as string[] };
    const install = async (app: typeof server) => {
      app.hooks.push("request");
    };
    await installServerExtensions(server);
    await Promise.all([
      installServerExtensions(server, [install, install]),
      installServerExtensions(server, [install]),
    ]);
    expect(server.hooks).toEqual(["request"]);
  });
});
