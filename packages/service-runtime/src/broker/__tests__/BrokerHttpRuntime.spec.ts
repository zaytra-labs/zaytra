import type { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import type { Config } from "@zaytra/service-config";
import { ActionRegistry } from "../ActionRegistry.js";
import { BrokerDirectory } from "../BrokerDirectory.js";
import { BrokerHttpClient } from "../BrokerHttpClient.js";
import { BrokerHttpServer } from "../BrokerHttpServer.js";
import { BrokerManifestStore } from "../BrokerManifestStore.js";
import { BrokerRuntimeRouter } from "../BrokerRuntimeRouter.js";
import { ServiceBroker } from "../ServiceBroker.js";
import { ValidationError } from "../../decorators/ZodSchema.js";
import type { WorkflowRegistry } from "@zaytra/workflow-runtime";
import { toOperationError } from "@zaytra/workflow-runtime";
import { KernelError } from "../../types.js";

describe("HTTP broker runtime", () => {
  let server: BrokerHttpServer;

  afterEach(async () => {
    await server?.onModuleDestroy();
  });

  it("keeps discovery unavailable after a failed initial refresh and retains a loaded snapshot", async () => {
    const options = { config: createConfig(), authToken: "test-secret" };
    const client = new BrokerHttpClient(options);
    const refresh = jest.spyOn(client, "getManifest");
    const router = new BrokerRuntimeRouter(options, client, new BrokerManifestStore());
    refresh.mockRejectedValueOnce(new Error("Offline"));
    await router.onApplicationBootstrap();
    router.onModuleDestroy();
    expect(() => router.hasAction("media.read")).toThrow("manifest");

    refresh.mockResolvedValueOnce({
      runtime: "media",
      version: "one",
      actions: { "media.read": { readOnly: true } },
      workflows: ["media.process"],
    });
    await router.onApplicationBootstrap();
    router.onModuleDestroy();
    refresh.mockRejectedValueOnce(new Error("Offline again"));
    await router.onApplicationBootstrap();
    router.onModuleDestroy();
    expect(router.hasAction("media.read")).toBe(true);
    expect(router.getActionMetadata("media.read")).toEqual({ readOnly: true });
    expect(router.hasWorkflow("media.process")).toBe(true);
  });

  it("SC-m3q8: bounds shutdown while an HTTP handler remains active", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null, undefined, directory);
    let entered!: () => void;
    const handlerEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let finish!: () => void;
    const handlerFinished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    media.register("wait", async () => {
      entered();
      await handlerFinished;
      return "done";
    });
    server = createServer(config, directory, registry, null, 25);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);
    const documents = new ServiceBroker(
      registry,
      { serviceName: "documents" },
      null,
      createRouter(config),
    );
    const outcome = documents.call("media.wait").catch((error) => error);
    try {
      await handlerEntered;
      const shutdown = server.onModuleDestroy();
      expect(server.onModuleDestroy()).toBe(shutdown);
      await shutdown;
      expect(await outcome).toMatchObject({ name: "BrokerTransportError", outcome: "unknown" });
    } finally {
      finish();
    }
  });

  it("SC-b7dl routes an action to its owner and preserves caller identity and deadline", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null, undefined, directory);
    media.register("inspect", async (_params, context) => context);
    server = createServer(config, directory, registry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);

    const router = createRouter(config);
    const documents = new ServiceBroker(registry, { serviceName: "documents" }, null, router);

    const deadline = Date.now() + 2_000;
    await expect(
      documents.call("media.inspect", undefined, {
        deadline,
        meta: { correlationId: "request-correlation-id" },
      }),
    ).resolves.toMatchObject({
      caller: { kind: "action", service: "documents" },
      correlationId: "request-correlation-id",
      deadline,
    });
  });

  it("SC-b7dl bounds local action waits and never dispatches an expired call", async () => {
    const registry = new ActionRegistry();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handler = jest.fn(async () => pending);
    media.register("slow", handler);
    try {
      await expect(
        media.call("media.slow", undefined, { deadline: Date.now() - 1 }),
      ).rejects.toMatchObject({ code: "BROKER_DEADLINE_EXCEEDED" });
      expect(handler).not.toHaveBeenCalled();
      await expect(
        media.call("media.slow", undefined, { deadline: Date.now() + 50 }),
      ).rejects.toMatchObject({ code: "BROKER_DEADLINE_EXCEEDED" });
      expect(handler).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
  });

  it("rejects non-JSON parameters before invoking a remote handler", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null, undefined, directory);
    const handler = jest.fn(async () => "unexpected");
    media.register("write", handler);
    server = createServer(config, directory, registry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);
    const documents = new ServiceBroker(
      registry,
      { serviceName: "documents" },
      null,
      createRouter(config),
    );

    await expect(documents.call("media.write", { value: 1n })).rejects.toMatchObject({
      name: "BrokerProtocolError",
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("restores validation errors returned by the owner", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null, undefined, directory);
    media.register("validate", async () => {
      throw new ValidationError([
        { code: "INVALID_INPUT", message: "Invalid file", field: ["fileId"] },
      ]);
    });
    server = createServer(config, directory, registry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);

    const documents = new ServiceBroker(
      registry,
      { serviceName: "documents" },
      null,
      createRouter(config),
    );
    const error = await documents.call("media.validate").catch((failure) => failure);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).errors).toEqual([
      { code: "INVALID_INPUT", message: "Invalid file", field: ["fileId"] },
    ]);
  });

  it("rejects a runtime that represents a service it does not own", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null, undefined, directory);
    const handler = jest.fn(async () => "secret");
    media.register("read", handler);
    server = createServer(config, directory, registry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);

    const client = new BrokerHttpClient({ config, authToken: "test-secret" });
    await expect(
      client.callAction(config.runtimes.media!.broker!.base_url, {
        operation: "media.read",
        sourceService: "media",
        params: {},
        context: { caller: { kind: "action", service: "media" } },
        requestId: "request-id",
        deadline: Date.now() + 5_000,
      }),
    ).rejects.toMatchObject({ name: "AuthorizationError" });
    expect(handler).not.toHaveBeenCalled();
  });
  it("preserves durable KernelError data without leaking unrelated infrastructure errors", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null, undefined, directory);
    media.register("sourceFailure", async () => {
      throw JSON.parse(
        JSON.stringify(
          toOperationError(new KernelError("Image source unavailable", "IMPORT_IMAGE_HTTP_STATUS")),
        ),
      );
    });
    media.register("internalFailure", async () => {
      throw { name: "Error", code: "23505", message: "private SQL query", retryable: false };
    });
    server = createServer(config, directory, registry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);
    const documents = new ServiceBroker(
      registry,
      { serviceName: "documents" },
      null,
      createRouter(config),
    );
    await expect(documents.call("media.sourceFailure")).rejects.toMatchObject({
      code: "IMPORT_IMAGE_HTTP_STATUS",
      message: "Image source unavailable",
      retryable: false,
    });
    await expect(documents.call("media.internalFailure")).rejects.toMatchObject({
      code: "BROKER_INTERNAL_ERROR",
      message: "Broker operation failed",
      retryable: false,
    });
  });

  it("does not expose the manifest without a runtime credential", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    server = createServer(config, directory, registry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);
    const client = new BrokerHttpClient({ config });

    await expect(
      client.getManifest(config.runtimes.media!.broker!.base_url, Date.now() + 5_000),
    ).rejects.toMatchObject({ name: "AuthorizationError" });
  });

  it("discovers remote actions from an atomically refreshed manifest", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const media = new ServiceBroker(registry, { serviceName: "media" }, null, undefined, directory);
    media.register("read", async () => "ok", { readOnly: true });
    server = createServer(config, directory, registry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);
    const router = createRouter(config);

    await router.onApplicationBootstrap();
    expect(router.hasAction("media.read")).toBe(true);
    expect(router.getActionMetadata("media.read")).toEqual({ readOnly: true });
    router.onModuleDestroy();
  });

  it("SC-u3x7 binds the verified caller across remote start and separate result retrieval", async () => {
    const config = createConfig();
    const registry = new ActionRegistry();
    const directory = new BrokerDirectory();
    const workflowRegistry = {
      instanceId: "test",
      getDescriptor: jest.fn(() => ({
        instance: {},
        metadata: { name: "process" },
        declaration: { policies: [], serviceAccess: { callers: ["documents"], scope: "instance" } },
      })),
      start: jest.fn(async () => ({
        workflowId: "media-workflow-id",
        getResult: async () => ({ fileId: "file-id" }),
        getStatus: async () => ({
          status: "SUCCESS",
          attributes: {
            zaytraOperation: "media.process",
            zaytraSourceService: "documents",
            zaytraScope: "instance",
            zaytraInstanceId: "test",
          },
        }),
      })),
      retrieve: jest.fn(() => ({
        workflowId: "media-workflow-id",
        getResult: async () => ({ fileId: "file-id" }),
        getStatus: async () => ({
          status: "SUCCESS",
          attributes: {
            zaytraOperation: "media.process",
            zaytraSourceService: "documents",
            zaytraScope: "instance",
            zaytraInstanceId: "test",
          },
        }),
      })),
      list: jest.fn(() => ["media.process"]),
    } as unknown as WorkflowRegistry;
    new ServiceBroker(registry, { serviceName: "media" }, workflowRegistry, undefined, directory);
    server = createServer(config, directory, registry, workflowRegistry);
    await server.onApplicationBootstrap();
    server.markReady();
    setMediaEndpoint(config, server);

    const documents = new ServiceBroker(
      registry,
      { serviceName: "documents" },
      workflowRegistry,
      createRouter(config),
    );
    const started = await documents.startWorkflow(
      "media.process",
      {
        fileId: "file-id",
        sourceService: "media",
        callerService: "media",
        authorization: { subject: "other" },
      },
      { source: "content", resourceId: "file-id", operation: "process" },
    );

    expect(started).toEqual({ workflowId: "media-workflow-id", status: "started" });
    await expect(
      documents.getWorkflowStatus("media.process", started.workflowId),
    ).resolves.toMatchObject({ status: "SUCCESS" });
    await expect(documents.getWorkflowResult("media.process", started.workflowId)).resolves.toEqual(
      {
        pending: false,
        result: { fileId: "file-id" },
      },
    );
    expect(workflowRegistry.start).toHaveBeenCalledWith(
      "media.process",
      expect.objectContaining({ fileId: "file-id", sourceService: "media" }),
      expect.any(Object),
      expect.anything(),
      { callerService: "documents", scope: { kind: "instance", instanceId: "test" } },
    );
    const foreign = new ServiceBroker(
      registry,
      { serviceName: "documents" },
      { ...workflowRegistry, instanceId: "other" } as unknown as WorkflowRegistry,
      createRouter(config),
    );
    await expect(
      foreign.startWorkflow(
        "media.process",
        {},
        {
          source: "content",
          resourceId: "file-id",
          operation: "process",
        },
      ),
    ).rejects.toThrow();
    expect(workflowRegistry.start).toHaveBeenCalledTimes(1);
    expect(workflowRegistry.retrieve).toHaveBeenCalledWith("media-workflow-id");
  });
});

function createConfig(): Config {
  return {
    global: { environment: "development", log_level: "debug", runtime: "core", instance: "test" },
    runtimes: {
      core: {
        services: ["documents"],
        roles: ["api"],
        broker: { base_url: "http://core:8080" },
        health_port: 8081,
        provenance: [],
      },
      media: {
        services: ["media"],
        roles: ["api"],
        broker: { base_url: "http://127.0.0.1:1" },
        health_port: 8081,
        provenance: [],
      },
    },
    services: {
      documents: {},
      media: {},
    },
  };
}

function createServer(
  config: Config,
  directory: BrokerDirectory,
  registry: ActionRegistry,
  workflows: WorkflowRegistry | null = null,
  shutdownTimeoutMs?: number,
): BrokerHttpServer {
  return new BrokerHttpServer(
    {
      config: { ...config, global: { ...config.global, runtime: "media" } },
      authToken: "test-secret",
      authTokens: { core: "test-secret", media: "test-secret" },
      listenHost: "127.0.0.1",
      listenPort: 0,
      shutdownTimeoutMs,
    },
    directory,
    registry,
    workflows,
  );
}

function setMediaEndpoint(config: Config, server: BrokerHttpServer): void {
  const address = server.address() as AddressInfo;
  config.runtimes.media!.broker!.base_url = `http://127.0.0.1:${address.port}`;
}

function createRouter(config: Config): BrokerRuntimeRouter {
  const options = { config, authToken: "test-secret", requestTimeoutMs: 5_000 };
  return new BrokerRuntimeRouter(options, new BrokerHttpClient(options), new BrokerManifestStore());
}
