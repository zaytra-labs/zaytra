import type { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import type { Config } from "@zaytra/service-config";
import {
  buildIdempotencyKey,
  type IdempotencyContext,
  type WorkflowRegistry,
} from "@zaytra/workflow-runtime";
import { z } from "zod";
import { AuthorizationError } from "../../decorators/Authorize.js";
import { ZodSchema } from "../../decorators/ZodSchema.js";
import { ActionRegistry } from "../ActionRegistry.js";
import { BrokerDirectory } from "../BrokerDirectory.js";
import { BrokerHttpClient } from "../BrokerHttpClient.js";
import { BrokerHttpServer } from "../BrokerHttpServer.js";
import { BrokerManifestStore } from "../BrokerManifestStore.js";
import {
  BROKER_ACTION_PATH,
  BROKER_MANIFEST_PATH,
  BROKER_READINESS_PATH,
} from "../BrokerRuntimeTypes.js";
import { BrokerRuntimeRouter } from "../BrokerRuntimeRouter.js";
import { ServiceBroker } from "../ServiceBroker.js";
import { KernelError } from "../../types.js";

type Placement = Pick<Config["runtimes"][string], "services" | "roles">;

const servers: BrokerHttpServer[] = [];
const token = (runtime: string) => `${runtime}-secret`;

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.onModuleDestroy()));
});

/** Starts every API runtime of the placement on its own port, as separate processes would. */
async function start<Runtime extends string>(
  placement: Record<Runtime, Placement>,
  shutdownTimeoutMs = 1_000,
  workflows: WorkflowRegistry | null = null,
) {
  const names = Object.keys(placement) as Runtime[];
  const shared = {
    services: Object.fromEntries(names.flatMap((n) => placement[n].services.map((s) => [s, {}]))),
    runtimes: Object.fromEntries(
      names.map((name) => [
        name,
        {
          ...placement[name],
          health_port: 8081,
          provenance: [],
          ...(placement[name].roles.includes("api")
            ? { broker: { base_url: "http://127.0.0.1:1" } }
            : {}),
        },
      ]),
    ) as Config["runtimes"],
  };
  const authTokens = Object.fromEntries(names.map((name) => [name, token(name)]));
  const runtime = async (name: Runtime) => {
    const config: Config = {
      ...shared,
      global: { environment: "development", log_level: "debug", runtime: name, instance: "test" },
    };
    const options = { config, authToken: token(name), authTokens, requestTimeoutMs: 5_000 };
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const router = new BrokerRuntimeRouter(
      options,
      new BrokerHttpClient(options),
      new BrokerManifestStore(),
    );
    const server = new BrokerHttpServer(
      { ...options, listenHost: "127.0.0.1", listenPort: 0, shutdownTimeoutMs },
      directory,
      registry,
      workflows,
    );
    if (placement[name].roles.includes("api")) {
      await server.onApplicationBootstrap();
      server.markReady();
      servers.push(server);
      const { port } = server.address() as AddressInfo;
      shared.runtimes[name]!.broker!.base_url = `http://127.0.0.1:${port}`;
    }
    const brokers = Object.fromEntries(
      placement[name].services.map((serviceName) => [
        serviceName,
        new ServiceBroker(registry, { serviceName }, workflows, router, directory),
      ]),
    ) as Record<string, ServiceBroker>;
    return {
      brokers,
      router,
      server,
      url: () => shared.runtimes[name]!.broker!.base_url,
      /** Starts another process of this runtime and moves the shared address to it. */
      replace: () => runtime(name),
    };
  };
  const started = {} as Record<Runtime, Awaited<ReturnType<typeof runtime>>>;
  for (const name of names) {
    started[name] = await runtime(name);
  }
  return started;
}

/** Sends an envelope past the client, which would refuse to build an invalid one. */
async function post(
  url: string,
  operation: string,
  { runtime = "core", credential = token(runtime), version = 1 } = {},
) {
  const requestId = "request-id";
  const deadline = Date.now() + 5_000;
  const context = { caller: { kind: "action", service: "documents" } };
  const response = await fetch(url + BROKER_ACTION_PATH, {
    method: "POST",
    headers: {
      ...(credential ? { authorization: `Bearer ${credential}` } : {}),
      "content-type": "application/json",
      "x-zaytra-runtime": runtime,
      "x-zaytra-request-id": requestId,
      "x-zaytra-deadline": String(deadline),
    },
    body: JSON.stringify({
      version,
      requestId,
      deadline,
      payload: {
        operation,
        params: {},
        sourceService: "documents",
        context,
        requestId,
        deadline,
      },
    }),
  });
  return { status: response.status, text: await response.text() };
}

/** The durable storage that all runtimes share. A test completes the workflows as a worker would. */
function workflowStore() {
  const rows = new Map<string, { attributes: Record<string, unknown>; result?: unknown }>();
  const handle = (workflowId: string) => ({
    workflowId,
    getStatus: async () => {
      const row = rows.get(workflowId);
      return row && { status: "result" in row ? "SUCCESS" : "PENDING", attributes: row.attributes };
    },
    getResult: async () => rows.get(workflowId)!.result,
  });
  const start = jest.fn(
    async (
      operation: string,
      _params: unknown,
      idempotency: IdempotencyContext,
      _options: unknown,
      context: { callerService: string; scope: { organizationId: string } },
    ) => {
      const workflowId = buildIdempotencyKey(operation, idempotency);
      rows.set(workflowId, {
        attributes: {
          zaytraOperation: operation,
          zaytraSourceService: context.callerService,
          zaytraInstanceId: "test",
          zaytraScope: "organization",
          zaytraOrganizationId: context.scope.organizationId,
        },
        ...rows.get(workflowId),
      });
      return handle(workflowId);
    },
  );
  const registry = {
    instanceId: "test",
    getDescriptor: () => ({
      instance: {},
      metadata: { name: "process" },
      declaration: {
        policies: [],
        serviceAccess: { callers: ["documents", "media"], scope: "organization" },
      },
    }),
    start,
    retrieve: handle,
    list: () => ["media.process", "billing.process"],
  } as unknown as WorkflowRegistry;
  const complete = (workflowId: string, result: unknown) => {
    rows.get(workflowId)!.result = result;
  };
  return { registry, start, complete };
}

const processing = { source: "content", resourceId: "file-id", operation: "process" } as const;
const tenant = {
  workflowContext: { scope: { kind: "organization", organizationId: "organization-id" } },
} as const;

/** Starts the owner of a workflow, its worker, its caller and IAM, which admits the tenant. */
async function startWithWorkflows() {
  const store = workflowStore();
  const runtimes = await start(
    {
      core: api("documents"),
      media: api("media"),
      worker: { services: ["media"], roles: ["worker"] },
      iam: api("iam"),
    },
    1_000,
    store.registry,
  );
  runtimes.iam.brokers.iam!.register("verifyWorkflowScope", async () => ({ status: "allowed" }));
  return { ...runtimes, ...store };
}

const api = (...services: string[]): Placement => ({ services, roles: ["api"] });

describe("one contract in two topologies", () => {
  /** Runs the same business code next to the target service and in another runtime. */
  async function inBothTopologies<Result>(
    register: (media: ServiceBroker) => void,
    call: (brokers: Record<string, ServiceBroker>) => Promise<Result>,
  ) {
    const together = await start({ core: api("documents", "iam", "media") });
    register(together.core.brokers.media!);
    const apart = await start({ core: api("documents", "iam"), media: api("media") });
    register(apart.media.brokers.media!);
    return { local: await call(together.core.brokers), remote: await call(apart.core.brokers) };
  }
  const failure = (call: Promise<unknown>) =>
    call.then(
      () => {
        throw new Error("Expected the call to fail");
      },
      (error: AuthorizationError) => ({
        name: error.name,
        message: error.message,
        errors: error.errors,
      }),
    );

  it("SC-m0a1 SC-n7v5: a workflow denial keeps its public reason across HTTP", async () => {
    const { registry, start: accepted } = workflowStore();
    const together = await start({ core: api("iam", "media") }, 1_000, registry);
    const apart = await start({ core: api("iam"), media: api("media") }, 1_000, registry);
    const attempt = (broker: ServiceBroker) =>
      failure(broker.startWorkflow("media.process", {}, processing, tenant));
    const local = await attempt(together.core.brokers.iam!);
    expect(local).toEqual({
      name: "AuthorizationError",
      message: "Access denied: workflow:run: Workflow caller is not allowed",
      errors: [{ code: "FORBIDDEN", message: "Workflow caller is not allowed", field: null }],
    });
    expect(await attempt(apart.core.brokers.iam!)).toEqual(local);
    expect(accepted).not.toHaveBeenCalled();
  });

  it("SC-v6c1 SC-h6p2: returns the same result and the same domain error", async () => {
    const { local, remote } = await inBothTopologies(
      (media) => {
        media.register("resolve", async (params) => ({ resolved: params }));
        media.register("publish", async () => {
          throw new KernelError("File is not ready", "FILE_NOT_READY", { state: "PENDING" });
        });
      },
      async ({ documents }) => ({
        result: await documents!.call("media.resolve", { ids: ["a", "b"], limit: null }),
        error: await documents!.call("media.publish").catch((error: KernelError) => ({
          name: error.name,
          message: error.message,
          code: error.code,
          details: error.details,
          retryable: error.retryable,
        })),
      }),
    );
    expect(local).toEqual({
      result: { resolved: { ids: ["a", "b"], limit: null } },
      error: {
        name: "KernelError",
        message: "File is not ready",
        code: "FILE_NOT_READY",
        details: { state: "PENDING" },
        retryable: false,
      },
    });
    expect(remote).toEqual(local);
  });

  it("SC-x4h8: rejects invalid parameters before the business logic with the same errors", async () => {
    const logic = jest.fn();
    class Actions {
      @ZodSchema(z.object({ fileId: z.string().min(1) }))
      async validate(params: { fileId: string }) {
        logic(params);
      }
    }
    const { local, remote } = await inBothTopologies(
      (media) => {
        const actions = new Actions();
        media.register("validate", (params) => actions.validate(params as { fileId: string }));
      },
      ({ documents }) => failure(documents!.call("media.validate", { fileId: "" })),
    );
    expect(local).toMatchObject({
      name: "ValidationError",
      errors: [{ code: "INVALID_INPUT", field: ["fileId"] }],
    });
    expect(remote).toEqual(local);
    expect(logic).not.toHaveBeenCalled();
  });

  it("SC-r6t4 SC-n7v5: applies the caller rules of the receiver and returns the same denial", async () => {
    const { local, remote } = await inBothTopologies(
      (media) => {
        media.register("read", async (_params, context) => context.caller, {
          allowCaller: ({ caller }) => caller.service === "documents",
        });
        media.register("deny", async () => {
          throw new AuthorizationError(
            [{ code: "PROJECT_ACCESS_DENIED", message: "Access denied", field: ["projectId"] }],
            "project.data",
            "read",
          );
        });
      },
      async ({ documents, iam }) => ({
        accepted: await documents!.call("media.read"),
        refused: await failure(iam!.call("media.read")),
        denied: await failure(documents!.call("media.deny")),
      }),
    );
    expect(local).toMatchObject({
      accepted: { kind: "action", service: "documents" },
      refused: { name: "AuthorizationError", errors: [{ code: "FORBIDDEN" }] },
      denied: {
        name: "AuthorizationError",
        errors: [{ code: "PROJECT_ACCESS_DENIED", field: ["projectId"] }],
      },
    });
    expect(remote).toEqual(local);
  });
});

describe("routing to the API owner", () => {
  it("SC-k8m2 SC-z0r6: a worker calls its own service through the API owner", async () => {
    const { media, worker } = await start({
      core: api("documents"),
      media: api("media"),
      worker: { services: ["media"], roles: ["worker"] },
    });
    const inMemory = jest.fn(async () => "worker");
    worker.brokers.media!.register("read", inMemory);
    media.brokers.media!.register("read", async (_params, { caller }) => ["api", caller.service]);

    await expect(worker.brokers.media!.call("media.read")).resolves.toEqual(["api", "media"]);
    expect(inMemory).not.toHaveBeenCalled();
  });

  it("SC-z2r1: a worker without the API role acts as its own service", async () => {
    const { media, worker } = await start({
      core: api("documents", "notifications"),
      media: api("media"),
      worker: { services: ["notifications"], roles: ["worker"] },
    });
    const read = jest.fn(
      async (_params: unknown, { caller }: { caller: { service: string } }) => caller.service,
    );
    const allowCaller =
      (service: string) =>
      ({ caller }: { caller: { service: string } }) =>
        caller.service === service;
    media.brokers.media!.register("read", read, { allowCaller: allowCaller("notifications") });
    media.brokers.media!.register("private", read, { allowCaller: allowCaller("documents") });
    const { notifications } = worker.brokers;

    await expect(notifications!.call("media.read")).resolves.toBe("notifications");
    // The assignment proves the service; the operation still applies its own rule.
    await expect(notifications!.call("media.private")).rejects.toMatchObject({
      name: "AuthorizationError",
    });
    // The same worker may not speak for a service that it is not assigned to.
    const forged = await post(media.url(), "media.private", { runtime: "worker" });
    expect(forged.status).toBe(403);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("SC-a5v9: parameters change neither the route nor the caller", async () => {
    const { core, media, iam } = await start({
      core: api("documents"),
      media: api("media"),
      iam: api("iam"),
    });
    const foreign = jest.fn(async () => "iam");
    iam.brokers.iam!.register("resolve", foreign);
    media.brokers.media!.register("resolve", async (params, { caller }) => ({ params, caller }));
    const params = { service: "iam", operation: "iam.resolve", caller: { service: "iam" } };

    await expect(core.brokers.documents!.call("media.resolve", params)).resolves.toEqual({
      params,
      caller: { kind: "action", service: "documents" },
    });
    expect(foreign).not.toHaveBeenCalled();
  });

  it("SC-d2f6: refuses an operation of another API owner without forwarding it", async () => {
    const { media, iam } = await start({
      core: api("documents"),
      media: api("media"),
      iam: api("iam"),
    });
    const owner = jest.fn(async () => "iam");
    iam.brokers.iam!.register("read", owner);

    const { status, text } = await post(media.url(), "iam.read");
    expect(status).toBe(400);
    expect(JSON.parse(text)).toMatchObject({ ok: false, error: { code: "BROKER_ROUTE_ERROR" } });
    expect(owner).not.toHaveBeenCalled();
  });

  it("SC-s7k1: three services of one API runtime share its broker listener", async () => {
    const { core, media } = await start({
      core: api("documents"),
      media: api("media", "iam", "billing"),
    });
    const services = ["media", "iam", "billing"];
    for (const service of services) {
      media.brokers[service]!.register("read", async () => service);
    }
    expect(servers).toHaveLength(2);
    await expect(
      Promise.all(services.map((service) => core.brokers.documents!.call(`${service}.read`))),
    ).resolves.toEqual(services);
  });

  it("SC-z8r1: three runtimes share a correlation identity that no workflow ID depends on", async () => {
    const store = workflowStore();
    const { core, media, iam } = await start(
      { core: api("documents"), media: api("media"), iam: api("iam", "billing") },
      1_000,
      store.registry,
    );
    iam.brokers.iam!.register("verifyWorkflowScope", async () => ({ status: "allowed" }));
    const seen: unknown[] = [];
    media.brokers.media!.register("outer", async (_params, { correlationId, caller }) => {
      seen.push([caller.service, correlationId]);
      await media.brokers.media!.call("iam.inner");
      return media.brokers.media!.startWorkflow("billing.process", {}, processing, tenant);
    });
    iam.brokers.iam!.register("inner", async (_params, { correlationId, caller }) => {
      seen.push([caller.service, correlationId]);
    });

    const request = (correlationId: string) =>
      core.brokers.documents!.call("media.outer", undefined, { meta: { correlationId } });
    const first = await request("first-request");
    expect(seen).toEqual([
      ["documents", "first-request"],
      ["media", "first-request"],
    ]);
    expect(await request("second-request")).toEqual(first);
    expect(seen.slice(2)).toEqual([
      ["documents", "second-request"],
      ["media", "second-request"],
    ]);
    expect(store.start.mock.calls.map(([, , idempotency]) => idempotency)).toEqual([
      processing,
      processing,
    ]);
  });
});

describe("wire protocol", () => {
  it("SC-l9c3: a client without a runtime credential learns nothing about the operations", async () => {
    const { media } = await start({ core: api("documents"), media: api("media") });
    const handler = jest.fn(async () => "secret");
    media.brokers.media!.register("read", handler);

    for (const credential of ["", "forged"]) {
      const { status, text } = await post(media.url(), "media.read", { credential });
      expect(status).toBe(401);
      expect(text).not.toContain("media");
      const manifest = await fetch(media.url() + BROKER_MANIFEST_PATH, {
        headers: { authorization: `Bearer ${credential}`, "x-zaytra-runtime": "core" },
      });
      expect(manifest.status).toBe(401);
      expect(await manifest.text()).not.toContain("media");
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("SC-g4u8: refuses an unknown protocol version before the handler", async () => {
    const { media } = await start({ core: api("documents"), media: api("media") });
    const handler = jest.fn(async () => "ok");
    media.brokers.media!.register("read", handler);

    const { status, text } = await post(media.url(), "media.read", { version: 2 });
    expect(status).toBe(400);
    expect(JSON.parse(text)).toEqual({
      ok: false,
      error: {
        category: "protocol",
        code: "BROKER_PROTOCOL_ERROR",
        message: "Unsupported broker protocol version",
        retryable: false,
      },
    });
    expect(handler).not.toHaveBeenCalled();
    expect((await post(media.url(), "media.read")).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("SC-n7v5: a remote denial carries public errors and no stack trace", async () => {
    const { media } = await start({ core: api("documents"), media: api("media") });
    media.brokers.media!.register("read", async () => {
      throw new AuthorizationError(
        [{ code: "FORBIDDEN", message: "Access denied", field: null }],
        "project.data",
        "read",
      );
    });

    const { status, text } = await post(media.url(), "media.read");
    expect(status).toBe(403);
    expect(JSON.parse(text)).toMatchObject({
      error: { category: "authorization", code: "FORBIDDEN", retryable: false },
    });
    expect(text).not.toMatch(/stack|BrokerHttpContract/);
  });
});

describe("replicas and restarts of the owner", () => {
  it("SC-v3k6: a restart of the owner keeps the workflow and its identifier", async () => {
    const { core, media, start: accepted, complete } = await startWithWorkflows();
    const documents = core.brokers.documents!;
    const { workflowId } = await documents.startWorkflow("media.process", {}, processing, tenant);
    const result = () => documents.getWorkflowResult("media.process", workflowId, tenant);
    await expect(result()).resolves.toEqual({ pending: true });

    await media.server.onModuleDestroy();
    await expect(result()).rejects.toMatchObject({
      name: "BrokerTransportError",
      outcome: "unknown",
      workflowId,
    });

    await media.replace();
    await expect(result()).resolves.toEqual({ pending: true });
    complete(workflowId, { fileId: "file-id" });
    await expect(result()).resolves.toEqual({ pending: false, result: { fileId: "file-id" } });
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it("SC-g7n2: a recovered parent joins the child that it had already started", async () => {
    const { core, start: accepted, complete } = await startWithWorkflows();
    const child = {
      source: "workflow",
      workflowId: "parent",
      stepId: "process",
      callId: "file",
    } as const;
    const startChild = (documents: ServiceBroker) =>
      documents.startWorkflow("media.process", { name: "a" }, child, tenant);
    const first = await startChild(core.brokers.documents!);

    // The parent stopped before it stored the child, and another process repeats the call.
    const recovered = (await core.replace()).brokers.documents!;
    expect(await startChild(recovered)).toEqual(first);
    expect(accepted.mock.calls[1]).toEqual(accepted.mock.calls[0]);
    expect(accepted.mock.calls[0]![2]).toEqual(child);
    complete(first.workflowId, { fileId: "file-id" });
    await expect(
      recovered.getWorkflowResult("media.process", first.workflowId, tenant),
    ).resolves.toEqual({ pending: false, result: { fileId: "file-id" } });
  });

  it("SC-z1r1: replicas receive the same command, and a worker has no listener", async () => {
    const { core, media, worker, start: accepted } = await startWithWorkflows();
    const command = () =>
      core.brokers.documents!.startWorkflow("media.process", { name: "a" }, processing, tenant);
    const first = await command();
    await media.replace();
    expect(await command()).toEqual(first);
    const [one, two] = accepted.mock.calls;
    expect(two).toEqual(one);
    expect(one).toMatchObject([
      "media.process",
      { name: "a" },
      processing,
      expect.anything(),
      { callerService: "documents", scope: { organizationId: "organization-id" } },
    ]);
    await expect(worker.server.onApplicationBootstrap()).rejects.toThrow(
      "Broker listener requires API role",
    );
  });

  it("SC-z1r9: another replica returns the result of a workflow that the first one accepted", async () => {
    const { core, media, start: accepted, complete } = await startWithWorkflows();
    const documents = core.brokers.documents!;
    const { workflowId } = await documents.startWorkflow("media.process", {}, processing, tenant);
    complete(workflowId, { status: "COMPLETED" });
    await media.server.onModuleDestroy();
    await media.replace();

    await expect(documents.getWorkflowResult("media.process", workflowId, tenant)).resolves.toEqual(
      { pending: false, result: { status: "COMPLETED" } },
    );
    expect(accepted).toHaveBeenCalledTimes(1);
  });
});

describe("availability of the owner", () => {
  it("SC-r9s6 SC-c3k7: the loaded manifest outlives the process and keeps the retry policy", async () => {
    const { core, media } = await start({ core: api("events"), media: api("media") });
    const metadata = {
      readOnly: true,
      retryPolicy: { maxAttempts: 7, intervalSeconds: 3, backoffRate: 2 },
    };
    media.brokers.media!.register("onEvent", async () => "handled", metadata);
    const events = core.brokers.events!;
    await core.router.onApplicationBootstrap();
    core.router.onModuleDestroy();
    expect(events.getActionMetadata("media.onEvent")).toEqual(
      media.brokers.media!.getActionMetadata("media.onEvent"),
    );
    expect(events.getActionMetadata("media.onEvent")).toEqual(metadata);

    await media.server.onModuleDestroy();
    expect(events.hasAction("media.onEvent")).toBe(true);
    await expect(events.call("media.onEvent")).rejects.toMatchObject({
      name: "BrokerTransportError",
      retryable: true,
    });
  });

  it("SC-q5t9 SC-h7d3: a lost response of a mutating action is unknown and the action is not repeated", async () => {
    const { core, media } = await start({ core: api("documents"), media: api("media") }, 25);
    let applied = 0;
    media.brokers.media!.register("write", async () => {
      applied++;
      // Closes the caller's connection after the change and before the response.
      await media.server.onModuleDestroy();
      return "done";
    });

    await expect(core.brokers.documents!.call("media.write")).rejects.toMatchObject({
      name: "BrokerTransportError",
      outcome: "unknown",
    });
    expect(applied).toBe(1);
  });

  it("SC-m3q8 SC-v8n3: shutdown refuses new calls and returns the result of the active one", async () => {
    const { core, media } = await start({ core: api("documents"), media: api("media") });
    const { documents } = core.brokers;
    let entered!: () => void;
    const active = new Promise<void>((resolve) => (entered = resolve));
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => (finish = resolve));
    media.brokers.media!.register("wait", async () => {
      entered();
      await finished;
      return "done";
    });
    const late = jest.fn(async () => "late");
    media.brokers.media!.register("late", late);

    const outcome = documents!.call("media.wait");
    await active;
    const shutdown = media.server.onModuleDestroy();
    try {
      const ready = await fetch(media.url() + BROKER_READINESS_PATH).then(
        ({ status }) => status,
        () => "refused",
      );
      expect(ready).not.toBe(204);
      await expect(documents!.call("media.late")).rejects.toThrow();
      expect(late).not.toHaveBeenCalled();
    } finally {
      finish();
    }
    await expect(outcome).resolves.toBe("done");
    await shutdown;
  });
});
