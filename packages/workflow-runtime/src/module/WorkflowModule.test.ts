import { jest } from "@jest/globals";
import type { WorkflowModuleConfig } from "../core/types.js";
import type { WorkflowRegistry } from "../registry/WorkflowRegistry.js";

const events: string[] = [];
const initializeWorkflowDatabase = jest.fn(async () => {
  events.push("schema");
});
const launch = jest.fn(async () => {
  events.push("launch");
});
jest.unstable_mockModule("./initializeWorkflowDatabase.js", () => ({
  initializeWorkflowDatabase,
}));
jest.unstable_mockModule("../registry/WorkflowRegistry.js", () => ({
  WorkflowRegistry: class {},
}));
const actualDbos = await import("@dbos-inc/dbos-sdk");
jest.unstable_mockModule("@dbos-inc/dbos-sdk", () => ({
  ...actualDbos,
  DBOS: {
    setConfig: jest.fn(),
    launch,
    registerWorkflow: jest.fn((workflow: unknown) => workflow),
  },
}));
const { WorkflowModule } = await import("./WorkflowModule.js");

const config: WorkflowModuleConfig = {
  dbosDatabaseUrl: "postgres://unused",
  schema: "custom_dbos",
  name: "zaytra",
  declarations: [],
  workflowApplications: {},
  workflowQueueApplications: {},
  apiServices: [],
  listenQueues: [],
  executionVersion: "v1",
  executorId: "test",
  admissionSecret: "test-key-longer-than-thirty-two-characters",
  worker: false,
  drainTimeoutMs: 100,
  systemDatabasePoolSize: 24,
  systemDatabasePollingConcurrency: 8,
  maxConcurrentQueueDispatches: 8,
  clientDatabasePoolSize: 16,
  clientDatabasePollingConcurrency: 4,
  advisoryLockPoolSize: 8,
};

beforeEach(() => {
  events.length = 0;
  jest.clearAllMocks();
});

it.each([false, true])(
  "prepares a fresh schema before queue access (worker=%s)",
  async (worker) => {
    const registry = {
      initializeQueues: async () => {
        if (events[0] !== "schema") throw new Error("System tables do not exist");
        events.push("queues");
      },
    } as unknown as WorkflowRegistry;
    const options = { ...config, worker };
    await new WorkflowModule(options, registry).onApplicationBootstrap();
    expect(initializeWorkflowDatabase).toHaveBeenCalledWith(options);
    expect(events).toEqual(worker ? ["schema", "queues", "launch"] : ["schema", "queues"]);
    expect(launch).toHaveBeenCalledTimes(worker ? 1 : 0);
  },
);

it("does not register queues or launch workers when schema preparation fails", async () => {
  initializeWorkflowDatabase.mockRejectedValueOnce(new Error("Migration failed"));
  const initializeQueues = jest.fn(async () => undefined);
  const registry = { initializeQueues } as unknown as WorkflowRegistry;
  await expect(
    new WorkflowModule({ ...config, worker: true }, registry).onApplicationBootstrap(),
  ).rejects.toThrow("Migration failed");
  expect(initializeQueues).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
});

it("launches DBOS and registers direct definitions for an API-only runtime with no user queues", async () => {
  const { DBOS } = await import("@dbos-inc/dbos-sdk");
  const options: WorkflowModuleConfig = {
    ...config,
    name: "zaytra--api",
    dbosPooledDatabaseUrl: "postgres://pooler",
    apiServices: ["media"],
    conductor: { key: "key" },
    declarations: [
      {
        service: "media",
        roles: ["api"],
        groups: [],
        queues: [],
        workflows: [
          {
            name: "media.create",
            className: "CreateWorkflow",
            execution: "direct",
            group: "api",
            policies: [],
          },
        ],
      },
    ],
  };
  const registry = { initializeQueues: async () => undefined } as unknown as WorkflowRegistry;
  await new WorkflowModule(options, registry).onApplicationBootstrap();
  expect(DBOS.setConfig).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "zaytra--api",
      listenQueues: [],
      systemDatabaseUrl: options.dbosPooledDatabaseUrl,
      systemDatabaseListenerUrl: options.dbosDatabaseUrl,
    }),
  );
  expect(launch).toHaveBeenCalledWith(
    expect.objectContaining({
      conductorExecutorMetadata: expect.objectContaining({
        workflowDefinitions: [
          expect.objectContaining({
            operation: "media.create",
            execution: "direct",
            queueName: undefined,
          }),
        ],
      }),
    }),
  );
});

it("publishes only queued definitions routed to the current worker application", async () => {
  const options: WorkflowModuleConfig = {
    ...config,
    name: "zaytra--documents-worker",
    worker: true,
    listenQueues: ["background_operations"],
    conductor: { key: "key" },
    workflowQueueApplications: {
      "documents.process": { background_operations: "zaytra--documents-worker" },
      "media.process": { background_operations: "zaytra--media-worker" },
    },
    declarations: ["documents", "media"].map((service) => ({
      service,
      roles: ["worker"] as const,
      groups: ["operations"],
      queues: [],
      workflows: [
        {
          name: `${service}.process`,
          className: `${service}ProcessWorkflow`,
          execution: "queued" as const,
          group: "operations",
          queue: "background_operations",
          partition: "project" as const,
          policies: [],
        },
      ],
    })),
  };
  const registry = { initializeQueues: async () => undefined } as unknown as WorkflowRegistry;
  await new WorkflowModule(options, registry).onApplicationBootstrap();
  expect(launch).toHaveBeenCalledWith(
    expect.objectContaining({
      conductorExecutorMetadata: expect.objectContaining({
        workflowDefinitions: [expect.objectContaining({ operation: "documents.process" })],
      }),
    }),
  );
});

it("passes batch polling settings to SDK without replacing lane or queue settings (SC-qp06)", async () => {
  const { DBOS } = await import("@dbos-inc/dbos-sdk");
  const registry = {
    initializeQueues: jest.fn(async () => undefined),
  } as unknown as WorkflowRegistry;
  await new WorkflowModule(
    {
      ...config,
      worker: true,
      listenQueues: ["owned"],
      queuePollingBatchSize: 17,
      queuePollingCoalesceMs: 7,
    },
    registry,
  ).onApplicationBootstrap();
  expect(DBOS.setConfig).toHaveBeenCalledWith(
    expect.objectContaining({
      queuePollingBatchSize: 17,
      queuePollingCoalesceMs: 7,
      maxConcurrentQueueDispatches: 8,
      listenQueues: ["owned"],
    }),
  );
});
