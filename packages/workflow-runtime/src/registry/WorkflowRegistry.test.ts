import { jest } from "@jest/globals";
import { projectionQueuePartitionKey, projectionUpdatesQueue } from "@zaytra/service-config";
import type {
  WorkflowExecutionContext,
  WorkflowModuleConfig,
  WorkflowStartOptions,
} from "../core/types.js";
const records = new Map<string, { attributes: Record<string, unknown>; status?: string }>();
const enqueue = jest.fn(async (options: Record<string, unknown>) => {
  const id =
    options.duplicationPolicy === "return-existing" ? "canonical-id" : String(options.workflowID);
  if (!records.has(id)) {
    records.set(id, { attributes: options.attributes as Record<string, unknown> });
  }
  return {
    workflowID: id,
    getStatus: async () => records.get(id),
    getResult: async () => "result",
  };
});
const registerQueue = jest.fn(async (_name: string, options: Record<string, unknown>) => ({
  getGlobalConcurrency: async () => options.globalConcurrency,
  getWorkerConcurrency: async () => options.workerConcurrency,
  getPartitionConcurrency: async () => options.partitionConcurrency,
  getPartitionWorkerConcurrency: async () => options.partitionWorkerConcurrency,
  getMinPollingIntervalMs: async () => options.minPollingIntervalMs,
}));
const pauseQueue = jest.fn(async (name: string) => ({ name, queueId: "identity", paused: true }));
const wakeQueue = jest.fn(async (name: string) => ({ name, queueId: "identity", paused: false }));
const getQueueControlState = jest.fn(async (name: string) => ({
  name,
  queueId: "identity",
  paused: true,
}));
const hasActiveQueueWork = jest.fn(async (_queues: readonly string[], _apps?: string[]) => false);
const client = {
  listWorkflows: async ({ workflowIDs }: { workflowIDs: string[] }) =>
    workflowIDs.flatMap((id) => records.get(id) ?? []),
  hasActiveQueueWork,
  pauseQueue,
  wakeQueue,
  getQueueControlState,
  enqueue,
  registerQueue,
  retrieveWorkflow: (id: string) => ({
    getStatus: async () => records.get(id) ?? null,
    getResult: async (options?: { failIfMissing?: boolean }) => {
      if (!records.has(id) && options?.failIfMissing) {
        throw new actualDbos.Error.DBOSNonExistentWorkflowError(`Workflow ${id} does not exist`);
      }
      return "result";
    },
  }),
  destroy: async () => undefined,
};
const createClient = jest.fn(async (_options: Record<string, unknown>) => client);
const createLockPool = jest.fn((_options: Record<string, unknown>) => undefined);
const directRun = jest.fn(async (_params: unknown, _context: unknown, _proof: string) => "result");
const startWorkflow = jest.fn((_instance: unknown, options: Record<string, unknown>) => ({
  run: async (...args: [unknown, unknown, string]) => {
    const id = String(options.workflowID);
    if (!records.has(id)) {
      records.set(id, { attributes: options.workflowAttributes as Record<string, unknown> });
      await directRun(...args);
    }
    return {
      workflowID: id,
      getStatus: async () => records.get(id),
      getResult: async () => "result",
    };
  },
}));
const isInStep = jest.fn(() => false);
const isInWorkflow = jest.fn(() => false);
const actualDbos = await import("@dbos-inc/dbos-sdk");
jest.unstable_mockModule("@dbos-inc/dbos-sdk", () => ({
  ...actualDbos,
  DBOSClient: { create: createClient },
  DBOS: {
    startWorkflow,
    isInStep,
    isInWorkflow,
    registerWorkflow: jest.fn((workflow: unknown) => workflow),
  },
}));
const query = jest.fn(async (_sql: string, ..._args: unknown[]) => ({
  rows: [] as unknown[],
  rowCount: 0,
}));
jest.unstable_mockModule("pg", () => {
  const Pool = class {
    constructor(options: Record<string, unknown>) {
      createLockPool(options);
    }
    on() {
      return this;
    }
    query = query;
    async connect() {
      return { query, release() {} };
    }
    async end() {}
  };
  return { Pool, default: { Pool } };
});
const { WorkflowRegistry } = await import("./WorkflowRegistry.js");
const { buildIdempotencyKey } = await import("../idempotency/index.js");
function tenant(organizationId = "org", projectId?: string, subject = "user") {
  const project = projectId === undefined ? {} : { projectId };
  return {
    callerService: "media",
    scope: { kind: "organization", instanceId: "test", organizationId, ...project },
    authorization: {
      kind: "tenant",
      subject,
      sessionId: "session",
      mode: "TENANT",
      admittedAt: 1000,
      organizationId,
      ...project,
      grant: {
        id: "018f8f6d-7980-7000-9000-000000000001",
        scopes: ["openid"],
        expiresAt: 60000,
        expirySource: "token",
      },
    },
  } as const;
}

function startAsTenant(
  registry: InstanceType<typeof WorkflowRegistry>,
  workflow: string,
  input: unknown,
  identity: Parameters<InstanceType<typeof WorkflowRegistry>["start"]>[2],
  options?: WorkflowStartOptions,
  execution: WorkflowExecutionContext = tenant(),
) {
  return registry.start(workflow, input, identity, options, execution);
}

const config: WorkflowModuleConfig = {
  dbosDatabaseUrl: "postgres://unused",
  name: "zaytra--api",
  workflowApplications: { "media.import": "zaytra--worker" },
  workflowQueueApplications: {
    "media.import": {
      "media-imports": "zaytra--worker",
      background_operations: "zaytra--worker",
      background_maintenance: "zaytra--worker",
      bulk_operations: "zaytra--worker",
      aggregate_mutations: "zaytra--worker",
      projection_updates: "zaytra--worker",
    },
  },
  executorId: "api-a",
  worker: false,
  instanceId: "test",
  executionVersion: "v1",
  admissionSecret: "test-key-longer-than-thirty-two-characters",
  drainTimeoutMs: 100,
  systemDatabasePoolSize: 24,
  systemDatabasePollingConcurrency: 8,
  maxConcurrentQueueDispatches: 8,
  clientDatabasePoolSize: 16,
  clientDatabasePollingConcurrency: 4,
  advisoryLockPoolSize: 8,
  apiServices: ["media"],
  listenQueues: [],
  declarations: [
    {
      service: "media",
      roles: ["api", "worker"],
      groups: ["imports"],
      queues: [{ name: "media-imports", group: "imports", globalConcurrency: 1 }],
      workflows: [
        {
          name: "media.import",
          className: "ImportWorkflow",
          group: "imports",
          execution: "queued" as const,
          queue: "media-imports",
          policies: [],
        },
      ],
    },
  ],
};
beforeEach(() => {
  hasActiveQueueWork.mockReset().mockResolvedValue(false);
  isInStep.mockReturnValue(false);
  isInWorkflow.mockReturnValue(false);
  records.clear();
  enqueue.mockClear();
  startWorkflow.mockClear();
  directRun.mockClear();
  registerQueue.mockClear();
  createClient.mockClear();
  createLockPool.mockClear();
});
it("SC-ts11 reattaches to an admitted occurrence during a hold, rejects a fresh one", async () => {
  const declared = config.declarations[0]!;
  const registry = new WorkflowRegistry({
    ...config,
    declarations: [
      {
        ...declared,
        workflows: [
          {
            ...declared.workflows[0]!,
            serviceAccess: { callers: ["media"], scope: "project" },
          },
        ],
      },
    ],
  });
  const gate = jest.fn(async () => {});
  const start = (workflowId: string, minute = 1) =>
    registry.start(
      "media.import",
      { minute },
      { source: "content", resourceId: "timer", operation: "schedule", content: { minute } },
      { workflowId },
      {
        callerService: "media",
        scope: {
          kind: "organization",
          instanceId: "test",
          organizationId: "org",
          projectId: "project",
        },
      },
      gate,
    );
  try {
    await start("occurrence");
    gate.mockRejectedValue(new Error("TENANT_SUSPENDED"));
    expect((await start("occurrence")).workflowId).toBe("occurrence");
    expect(gate).toHaveBeenCalledTimes(1);
    await expect(start("occurrence", 2)).rejects.toThrow();
    await expect(start("next", 2)).rejects.toThrow("TENANT_SUSPENDED");
    expect(enqueue).toHaveBeenCalledTimes(1);
  } finally {
    await registry.onModuleDestroy();
  }
});

it("uses the pooled URL for DBOS clients and the direct URL for advisory locks", async () => {
  const dbosPooledDatabaseUrl = "postgres://pooler";
  const registry = new WorkflowRegistry({ ...config, dbosPooledDatabaseUrl });
  expect(createClient).toHaveBeenCalledTimes(2);
  for (const [options] of createClient.mock.calls) {
    expect(options.systemDatabaseUrl).toBe(dbosPooledDatabaseUrl);
  }
  expect(createLockPool).toHaveBeenCalledWith(
    expect.objectContaining({ connectionString: config.dbosDatabaseUrl }),
  );
  await registry.onModuleDestroy();
});
it("checks activity in routed applications and preserves delayed-work results", async () => {
  const registry = new WorkflowRegistry(config);
  hasActiveQueueWork.mockResolvedValue(true);
  expect(await registry.hasActiveQueueWork(["media-imports", "media-imports"])).toBe(true);
  expect(hasActiveQueueWork).toHaveBeenCalledWith(["media-imports"], ["zaytra--worker"]);
  expect(await registry.hasActiveQueueWork([])).toBe(false);
  expect(hasActiveQueueWork).toHaveBeenCalledTimes(1);
  await registry.onModuleDestroy();
});
it("SC-z0r3: durably enqueues on an API replica without constructing an executor", async () => {
  const registry = new WorkflowRegistry(config);
  const handle = await startAsTenant(
    registry,
    "media.import",
    { file: "a" },
    { source: "workflow", workflowId: "parent", stepId: "import" },
  );
  expect(enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      queueName: "media-imports",
      appVersion: "v1",
      workflowClassName: "ImportWorkflow",
    }),
    { file: "a" },
    expect.objectContaining({ callerService: "media" }),
    expect.any(String),
  );
  expect(handle.workflowId).toBe(enqueue.mock.calls[0]![0].workflowID);
  expect(startWorkflow).not.toHaveBeenCalled();
  expect(await handle.getResult()).toBe("result");
  await registry.onModuleDestroy();
});
it("SC-q7v2: rejects acceptance by workers and caller queue overrides before enqueue", async () => {
  const identity = { source: "workflow" as const, workflowId: "parent", stepId: "import" };
  const worker = new WorkflowRegistry({ ...config, apiServices: [], worker: true });
  await expect(worker.start("media.import", {}, identity)).rejects.toThrow("Only API owner");
  const api = new WorkflowRegistry(config);
  await expect(
    startAsTenant(api, "media.import", {}, identity, { queueName: "another" }),
  ).rejects.toThrow("Queue override");
  expect(enqueue).not.toHaveBeenCalled();
  await worker.onModuleDestroy();
  await api.onModuleDestroy();
});
it("attaches to the canonical deduplicated handle even when the payload differs", async () => {
  const registry = new WorkflowRegistry(config);
  const identity = { source: "workflow" as const, workflowId: "parent", stepId: "import" };
  const options = {
    duplicationPolicy: "return-existing" as const,
    enqueueOptions: { deduplicationID: "same" },
  };
  const first = await startAsTenant(registry, "media.import", { file: "a" }, identity, {
    ...options,
    workflowId: "attempt-a",
  });
  const second = await startAsTenant(registry, "media.import", { file: "a" }, identity, {
    ...options,
    workflowId: "attempt-b",
  });
  expect(first.workflowId).toBe("canonical-id");
  expect(second.workflowId).toBe(first.workflowId);
  // "return-existing" coalesces callers: another caller's input is not compared.
  const third = await startAsTenant(registry, "media.import", { file: "b" }, identity, {
    ...options,
    workflowId: "attempt-c",
  });
  expect(third.workflowId).toBe(first.workflowId);
  await registry.onModuleDestroy();
});
describe("finished history removed by retention (SC-r9w4)", () => {
  it("ends the wait for an accepted workflow without a row", async () => {
    const registry = new WorkflowRegistry(config);
    await expect(registry.retrieve("removed").getResult()).rejects.toMatchObject({
      code: "WORKFLOW_RESULT_UNAVAILABLE",
      workflowId: "removed",
      retryable: false,
    });
    await registry.onModuleDestroy();
  });

  it("skips the request hash check when the accepted row is already gone", async () => {
    const registry = new WorkflowRegistry(config);
    enqueue.mockImplementationOnce(async (options: Record<string, unknown>) => ({
      workflowID: String(options.workflowID),
      getStatus: async () => undefined,
      getResult: async () => "result",
    }));
    const handle = await startAsTenant(
      registry,
      "media.import",
      { file: "a" },
      { source: "workflow", workflowId: "parent", stepId: "import" },
    );
    expect(handle.workflowId).toEqual(expect.any(String));
    await registry.onModuleDestroy();
  });
});
describe("onFailed restart generations (SC-f5e7, SC-n0v1, SC-y8s5)", () => {
  const restart = {
    source: "content" as const,
    organizationId: "org",
    resourceId: "order-a",
    operation: "project",
    content: { eventId: "event-a" },
    onFailed: "restart" as const,
  };
  const base = buildIdempotencyKey("media.import", {
    ...restart,
    callerService: "media",
    instanceId: "test",
    actorId: "user",
  });
  const accept = async (
    registry: InstanceType<typeof WorkflowRegistry>,
    context: Parameters<InstanceType<typeof WorkflowRegistry>["start"]>[2] = restart,
  ) => startAsTenant(registry, "media.import", { file: "a" }, context);
  const fail = (id: string, status = "ERROR") => {
    records.get(id)!.status = status;
  };

  it("keeps the content ID for the first attempt", async () => {
    const registry = new WorkflowRegistry(config);
    expect((await accept(registry)).workflowId).toBe(base);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ workflowID: base }),
      { file: "a" },
      expect.objectContaining({ callerService: "media" }),
      expect.any(String),
    );
    await registry.onModuleDestroy();
  });

  it("starts the next generation after ERROR and MAX_RECOVERY_ATTEMPTS_EXCEEDED", async () => {
    const registry = new WorkflowRegistry(config);
    await accept(registry);
    const requestHash = records.get(base)!.attributes.zaytraRequestHash;
    fail(base);
    const second = await accept(registry);
    expect(second.workflowId).toBe(`${base}:r2`);
    expect(records.get(`${base}:r2`)!.attributes.zaytraRequestHash).toBe(requestHash);
    fail(`${base}:r2`, "MAX_RECOVERY_ATTEMPTS_EXCEEDED");
    expect((await accept(registry)).workflowId).toBe(`${base}:r3`);
    expect(enqueue.mock.calls.map(([options]) => options.workflowID)).toEqual([
      base,
      `${base}:r2`,
      `${base}:r3`,
    ]);
    await registry.onModuleDestroy();
  });

  it.each(["SUCCESS", "PENDING", "ENQUEUED", "CANCELLED"])(
    "SC-y8s5: returns the current attempt in %s without a new generation",
    async (status) => {
      const registry = new WorkflowRegistry(config);
      await accept(registry);
      fail(base);
      await accept(registry);
      fail(`${base}:r2`, status);
      expect((await accept(registry)).workflowId).toBe(`${base}:r2`);
      expect(enqueue).toHaveBeenCalledTimes(2);
      await registry.onModuleDestroy();
    },
  );

  it("returns the recorded failure by default", async () => {
    const registry = new WorkflowRegistry(config);
    const { onFailed: _, ...returning } = restart;
    await accept(registry, returning);
    fail(base);
    expect((await accept(registry, returning)).workflowId).toBe(base);
    expect((await accept(registry, { ...returning, onFailed: "return" })).workflowId).toBe(base);
    expect(enqueue).toHaveBeenCalledTimes(1);
    await registry.onModuleDestroy();
  });

  it("SC-n0v1: makes the failure final when the generation budget is exhausted", async () => {
    const registry = new WorkflowRegistry({ ...config, maxRestartGenerations: 3 });
    for (const id of [base, `${base}:r2`, `${base}:r3`]) {
      await accept(registry);
      fail(id);
    }
    await expect(accept(registry)).rejects.toMatchObject({
      code: "WORKFLOW_RESTART_BUDGET_EXHAUSTED",
      workflowId: base,
      generations: 3,
    });
    expect(enqueue).toHaveBeenCalledTimes(3);
    expect([...records.keys()]).toEqual([base, `${base}:r2`, `${base}:r3`]);
    await registry.onModuleDestroy();
  });

  it("checks the request hash of every generation", async () => {
    const registry = new WorkflowRegistry(config);
    await accept(registry);
    fail(base);
    await accept(registry);
    records.get(`${base}:r2`)!.attributes = {
      ...records.get(`${base}:r2`)!.attributes,
      zaytraRequestHash: "another",
    };
    fail(`${base}:r2`);
    await expect(accept(registry)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(enqueue).toHaveBeenCalledTimes(2);
    await registry.onModuleDestroy();
  });
});
it("SC-a8m5: does not declare worker readiness when an assigned executor is missing", async () => {
  const registry = new WorkflowRegistry({
    ...config,
    name: "zaytra--worker",
    worker: true,
    listenQueues: ["media-imports"],
  });
  await expect(registry.initializeQueues()).rejects.toThrow("executor was not registered");
  await registry.onModuleDestroy();
});
it("registers workflow-routed shared queues without an application owner", async () => {
  const registry = new WorkflowRegistry({
    ...config,
    queues: [
      {
        name: "background_operations",
        partitionConcurrency: 1,
        partitionWorkerConcurrency: 1,
      },
    ],
  });
  await registry.initializeQueues();
  expect(createClient).toHaveBeenCalledTimes(2);
  expect(createClient.mock.calls[0]![0]).toMatchObject({ applicationName: "zaytra--api" });
  expect(createClient.mock.calls[1]![0]).not.toHaveProperty("applicationName");
  expect(registerQueue).toHaveBeenCalledWith(
    "background_operations",
    expect.not.objectContaining({ applicationName: expect.anything() }),
  );
  await registry.onModuleDestroy();
});
it("requires only queued executors routed to the current worker application", async () => {
  const workflow = config.declarations[0]!.workflows[0]!;
  if (workflow.execution !== "queued") {
    throw new Error("Expected a queued workflow");
  }
  const registry = new WorkflowRegistry({
    ...config,
    name: "zaytra--documents-worker",
    apiServices: [],
    worker: true,
    listenQueues: ["background_operations"],
    declarations: [
      {
        ...config.declarations[0]!,
        service: "documents",
        groups: ["operations"],
        queues: [],
        workflows: [
          {
            ...workflow,
            name: "documents.process",
            className: "DocumentsProcessWorkflow",
            group: "operations",
            queue: "background_operations",
            partition: "project",
          },
        ],
      },
      {
        ...config.declarations[0]!,
        service: "media",
        groups: ["operations"],
        queues: [],
        workflows: [
          {
            ...workflow,
            name: "media.process",
            className: "MediaProcessWorkflow",
            group: "operations",
            queue: "background_operations",
            partition: "project",
          },
        ],
      },
    ],
    workflowQueueApplications: {
      "documents.process": { background_operations: "zaytra--documents-worker" },
      "media.process": { background_operations: "zaytra--media-worker" },
    },
  });
  registry.register("documents.process", {
    instance: {},
    metadata: { name: "process" },
  });
  await expect(registry.initializeQueues()).resolves.toBeUndefined();
  await registry.onModuleDestroy();
});
it("rejects a missing partition before accepting work into a partitioned queue", async () => {
  const service = config.declarations[0]!;
  const registry = new WorkflowRegistry({
    ...config,
    declarations: [
      {
        ...service,
        queues: [
          {
            ...service.queues[0]!,
            globalConcurrency: undefined,
            partitionConcurrency: 1,
            partitionKeyStrategy: "explicit",
          },
        ],
      },
    ],
  });
  await expect(
    startAsTenant(
      registry,
      "media.import",
      {},
      { source: "workflow", workflowId: "parent", stepId: "import" },
    ),
  ).rejects.toThrow("requires a queue partition key");
  expect(enqueue).not.toHaveBeenCalled();
  await registry.onModuleDestroy();
});
it("derives the fallback queue partition from the qualified command", async () => {
  const service = config.declarations[0]!;
  const registry = new WorkflowRegistry({
    ...config,
    declarations: [
      {
        ...service,
        queues: [
          {
            ...service.queues[0]!,
            globalConcurrency: undefined,
            partitionConcurrency: 1,
            partitionKeyStrategy: "command",
          },
        ],
      },
    ],
  });
  await startAsTenant(
    registry,
    "media.import",
    {},
    { source: "workflow", workflowId: "parent", stepId: "import" },
  );
  expect(enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      queueName: "media-imports",
      queuePartitionKey: "media.import",
    }),
    {},
    expect.objectContaining({ callerService: "media" }),
    expect.any(String),
  );
  await expect(
    startAsTenant(
      registry,
      "media.import",
      {},
      { source: "workflow", workflowId: "parent", stepId: "explicit" },
      { enqueueOptions: { queuePartitionKey: "caller-value" } },
    ),
  ).rejects.toThrow("derives its queue partition key from its declaration");
  await registry.onModuleDestroy();
});

it.each([
  ["global", {}, JSON.stringify(["media.import", "global"])],
  [
    "organization",
    { context: { organizationId: "ORG-A" } },
    JSON.stringify(["media.import", "organization", "org-a"]),
  ],
  [
    "project",
    { context: { organizationId: "ORG-A", projectId: "PROJECT-A" } },
    JSON.stringify(["media.import", "project", "project-a"]),
  ],
] as const)(
  "derives a %s partition from the workflow declaration",
  async (partition, input, key) => {
    const service = config.declarations[0]!;
    const workflow = service.workflows[0]!;
    if (workflow.execution !== "queued") {
      throw new Error("Expected a queued workflow");
    }
    const registry = new WorkflowRegistry({
      ...config,
      declarations: [
        {
          ...service,
          workflows: [{ ...workflow, partition }],
          queues: [
            {
              ...service.queues[0]!,
              globalConcurrency: undefined,
              partitionConcurrency: 1,
              partitionKeyStrategy: "workflow",
            },
          ],
        },
      ],
    });
    await startAsTenant(
      registry,
      "media.import",
      input,
      {
        source: "workflow",
        workflowId: "parent",
        stepId: partition,
      },
      undefined,
      tenant("ORG-A", partition === "project" ? "PROJECT-A" : undefined),
    );
    expect(enqueue).toHaveBeenLastCalledWith(
      expect.objectContaining({ queuePartitionKey: key }),
      input,
      expect.objectContaining({ callerService: "media" }),
      expect.any(String),
    );
    await registry.onModuleDestroy();
  },
);

it("rejects missing workflow scope identities and caller partition overrides", async () => {
  const service = config.declarations[0]!;
  const workflow = service.workflows[0]!;
  if (workflow.execution !== "queued") {
    throw new Error("Expected a queued workflow");
  }
  const registry = new WorkflowRegistry({
    ...config,
    declarations: [
      {
        ...service,
        workflows: [{ ...workflow, partition: "project" }],
        queues: [
          {
            ...service.queues[0]!,
            globalConcurrency: undefined,
            partitionConcurrency: 1,
            partitionKeyStrategy: "workflow",
          },
        ],
      },
    ],
  });
  const identity = { source: "workflow" as const, workflowId: "parent", stepId: "import" };
  await expect(startAsTenant(registry, "media.import", {}, identity)).rejects.toThrow(
    "requires projectId for partitioning",
  );
  await expect(
    startAsTenant(
      registry,
      "media.import",
      { projectId: "project-a" },
      identity,
      {
        enqueueOptions: { queuePartitionKey: "caller-value" },
      },
      tenant("org", "project-a"),
    ),
  ).rejects.toThrow("derives its queue partition key from its declaration");
  await registry.onModuleDestroy();
});

it("SC-a8m4: isolates service partitions while update and delete share the same aggregate partition", async () => {
  const declarations = ["media", "documents"].map((service) => ({
    ...config.declarations[0]!,
    service,
    groups: ["mutations"],
    queues: [],
    workflows: ["Update", "Delete"].map((operation) => ({
      name: `${service}.entity${operation}`,
      className: `${service}${operation}`,
      group: "mutations",
      execution: "queued" as const,
      queue: "aggregate_mutations",
      policies: [],
    })),
  }));
  const registry = new WorkflowRegistry({
    ...config,
    apiServices: ["media", "documents"],
    declarations,
    workflowQueueApplications: Object.fromEntries(
      declarations.flatMap((service) =>
        service.workflows.map((w) => [w.name, { aggregate_mutations: "zaytra--worker" }]),
      ),
    ),
    workflowApplications: Object.fromEntries(
      declarations.flatMap((service) => service.workflows.map((w) => [w.name, "zaytra--worker"])),
    ),
  });
  for (const operation of ["media.entityUpdate", "media.entityDelete", "documents.entityUpdate"]) {
    await startAsTenant(
      registry,
      operation,
      {},
      { source: "workflow", workflowId: "parent", stepId: operation },
      {
        enqueueOptions: { queuePartitionKey: "project:entity:123" },
      },
    );
  }
  const keys = enqueue.mock.calls.map(([options]) => options.queuePartitionKey);
  expect(keys).toEqual([
    JSON.stringify(["media", "project:entity:123"]),
    JSON.stringify(["media", "project:entity:123"]),
    JSON.stringify(["documents", "project:entity:123"]),
  ]);
  await expect(
    startAsTenant(
      registry,
      "media.entityUpdate",
      {},
      { source: "workflow", workflowId: "parent", stepId: "missing" },
    ),
  ).rejects.toThrow("requires a queue partition key");
  expect(enqueue).toHaveBeenCalledTimes(3);
  await registry.onModuleDestroy();
});

function directRegistry(register = true) {
  const registry = new WorkflowRegistry({
    ...config,
    workflowApplications: { "media.create": config.name! },
    workflowQueueApplications: {
      "media.create": {
        bulk_operations: "zaytra--worker",
        aggregate_mutations: "zaytra--worker",
        projection_updates: "zaytra--worker",
      },
    },
    declarations: [
      {
        ...config.declarations[0]!,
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
  });
  const instance = { run: jest.fn() };
  if (register) {
    registry.register("media.create", instance);
  }
  return { registry, instance };
}
it("SC-egr1 restarts a failed direct publication under its original signed identity", async () => {
  const registry = new WorkflowRegistry({
    ...config,
    apiServices: ["events"],
    workflowApplications: { "events.emit": config.name! },
    declarations: [
      { service: "operations", roles: ["worker"], groups: [], queues: [], workflows: [] },
      {
        service: "events",
        roles: ["api"],
        groups: [],
        queues: [],
        workflows: [
          {
            name: "events.emit",
            className: "EventEmitWorkflow",
            execution: "direct",
            group: "api",
            serviceAccess: { callers: "registered", scope: "event" },
            commandRecovery: "identity",
            policies: [],
          },
        ],
      },
    ],
  });
  registry.register("events.emit", { run: jest.fn() });
  try {
    const organizationId = "org";
    const workflowId = buildIdempotencyKey("events.emit", {
      source: "workflow",
      workflowId: "assignment",
      stepId: "publish",
      organizationId,
    });
    const start = (emitKey = "assignment") =>
      registry.start(
        "events.emit",
        { context: { organizationId }, emitKey, eventType: "operations.entitlementsApplied" },
        {
          source: "content",
          resourceId: workflowId,
          operation: "events.emit",
          organizationId,
          onFailed: "restart",
        },
        { workflowId },
        {
          callerService: "operations",
          scope: { kind: "organization", instanceId: "test", organizationId },
        },
      );
    expect((await start()).workflowId).toBe(workflowId);
    records.get(workflowId)!.status = "ERROR";
    await expect(start("changed")).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect((await start()).workflowId).toBe(workflowId + ":r2");
    expect(directRun.mock.calls[1]![1]).toEqual(directRun.mock.calls[0]![1]);
    expect(directRun.mock.calls[1]![1]).toMatchObject({ commandId: workflowId });
    records.get(workflowId + ":r2")!.status = "SUCCESS";
    expect((await start()).workflowId).toBe(workflowId + ":r2");
    expect(directRun).toHaveBeenCalledTimes(2);
  } finally {
    await registry.onModuleDestroy();
  }
});

it("SC-t2d6 SC-d7p4: starts a direct command on its API executor without enqueue, preserving identity, context and proof", async () => {
  const { registry, instance } = directRegistry();
  const identity = { source: "workflow" as const, workflowId: "parent", stepId: "create" };
  const context = tenant();
  const first = await startAsTenant(
    registry,
    "media.create",
    { file: "a" },
    identity,
    { timeoutMS: 5000 },
    context,
  );
  const second = await startAsTenant(
    registry,
    "media.create",
    { file: "a" },
    identity,
    { timeoutMS: 5000 },
    context,
  );
  expect(first.workflowId).toBe(second.workflowId);
  expect(await first.getResult()).toBe("result");
  expect(enqueue).not.toHaveBeenCalled();
  expect(startWorkflow).toHaveBeenCalledWith(
    instance,
    expect.objectContaining({
      workflowID: first.workflowId,
      timeoutMS: 5000,
      workflowAttributes: expect.objectContaining({
        zaytraOperation: "media.create",
        zaytraOrganizationId: "org",
      }),
    }),
  );
  expect(startWorkflow.mock.calls[0]![1]).not.toHaveProperty("queueName");
  expect(directRun).toHaveBeenCalledTimes(1);
  expect(directRun).toHaveBeenCalledWith({ file: "a" }, context, expect.any(String));
  await expect(
    startAsTenant(registry, "media.create", { file: "b" }, identity, undefined, context),
  ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  await registry.onModuleDestroy();
});
it("SC-49d7: starts the single registered entry point of a qualified workflow", async () => {
  const { registry, instance } = directRegistry();
  expect(() => registry.register("media.create", { run: jest.fn() })).toThrow("already registered");
  const handle = await startAsTenant(registry, "media.create", { file: "a" }, directIdentity);
  expect(await handle.getResult()).toBe("result");
  expect(startWorkflow).toHaveBeenCalledTimes(1);
  expect(startWorkflow.mock.calls[0]![0]).toBe(instance);
  await expect(startAsTenant(registry, "media.unknown", {}, directIdentity)).rejects.toThrow();
  expect(startWorkflow).toHaveBeenCalledTimes(1);
  await registry.onModuleDestroy();
});
it("SC-6a61: a recovering parent repeats the recorded start of a direct child without a new admission", async () => {
  isInWorkflow.mockReturnValue(true);
  const { registry } = directRegistry();
  const authorizeNew = jest.fn(async () => undefined);
  const start = () =>
    registry.start(
      "media.create",
      { file: "a" },
      directIdentity,
      undefined,
      tenant(),
      authorizeNew,
    );
  const first = await start();
  const recovered = await start();
  expect(recovered.workflowId).toBe(first.workflowId);
  expect(startWorkflow).toHaveBeenCalledTimes(2);
  expect(directRun).toHaveBeenCalledTimes(1);
  expect(authorizeNew).toHaveBeenCalledTimes(1);
  await registry.onModuleDestroy();
});
it("accepts a direct workflow from a checkpoint step on its API owner's internal queue", async () => {
  isInStep.mockReturnValue(true);
  const { registry } = directRegistry();
  const identity = { source: "workflow" as const, workflowId: "page", stepId: "settlePage" };
  const options = { workflowId: "page:settle" };
  const first = await startAsTenant(
    registry,
    "media.create",
    { organizationId: "org" },
    identity,
    options,
  );
  const second = await startAsTenant(
    registry,
    "media.create",
    { organizationId: "org" },
    identity,
    options,
  );

  expect(first.workflowId).toBe("page:settle");
  expect(second.workflowId).toBe(first.workflowId);
  expect(startWorkflow).not.toHaveBeenCalled();
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      workflowID: "page:settle",
      queueName: "_dbos_internal_queue",
      applicationName: config.name,
      appVersion: config.executionVersion,
      workflowClassName: "CreateWorkflow",
    }),
    { organizationId: "org" },
    expect.objectContaining({ callerService: "media" }),
    expect.any(String),
  );
  await registry.onModuleDestroy();
});

it("SC-f9w3: joins a direct workflow accepted from a step when its acknowledgement was lost", async () => {
  isInStep.mockReturnValue(true);
  const { registry } = directRegistry();
  const accept = enqueue.getMockImplementation()!;
  enqueue.mockImplementationOnce(async (options) => {
    await accept(options);
    throw new Error("LOST_START_ACKNOWLEDGEMENT");
  });
  const identity = { source: "workflow" as const, workflowId: "page", stepId: "settlePage" };
  const options = { workflowId: "page:settle" };
  await expect(startAsTenant(registry, "media.create", {}, identity, options)).rejects.toThrow(
    "LOST_START_ACKNOWLEDGEMENT",
  );
  const recovered = await startAsTenant(registry, "media.create", {}, identity, options);

  expect(recovered.workflowId).toBe("page:settle");
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(records.size).toBe(1);
  expect(startWorkflow).not.toHaveBeenCalled();
  await registry.onModuleDestroy();
});

it("rejects queue options without a queue for direct commands", async () => {
  const { registry } = directRegistry();
  for (const options of [
    { enqueueOptions: { delaySeconds: 1 } },
    { duplicationPolicy: "return-existing" as const },
  ]) {
    await expect(
      startAsTenant(
        registry,
        "media.create",
        {},
        { source: "workflow", workflowId: "parent", stepId: "create" },
        options,
      ),
    ).rejects.toThrow("does not accept queue options");
  }
  expect(startWorkflow).not.toHaveBeenCalled();
  await registry.onModuleDestroy();
});
it("requires direct executors before API readiness", async () => {
  const { registry } = directRegistry(false);
  await expect(registry.initializeQueues()).rejects.toThrow(
    "executor was not registered: media.create",
  );
  await registry.onModuleDestroy();
});

const directIdentity = { source: "workflow" as const, workflowId: "parent", stepId: "create" };
it("SC-q7v1: enqueues a direct workflow on the queue owner without an API executor", async () => {
  const { registry } = directRegistry(false);
  const input = { context: { projectId: "project-a" } };
  await startAsTenant(
    registry,
    "media.create",
    input,
    directIdentity,
    {
      queueName: "bulk_operations",
      partition: "project",
      timeoutMS: 5000,
      enqueueOptions: { priority: 2, delaySeconds: 3 },
    },
    tenant("org", "project-a"),
  );
  expect(startWorkflow).not.toHaveBeenCalled();
  expect(enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      queueName: "bulk_operations",
      applicationName: "zaytra--worker",
      queuePartitionKey: JSON.stringify(["media.create", "project", "project-a"]),
      workflowTimeoutMS: 5000,
      priority: 2,
      delaySeconds: 3,
    }),
    input,
    expect.objectContaining({ callerService: "media" }),
    expect.any(String),
  );
  await registry.onModuleDestroy();
});
it.each([
  [{ queueName: "unknown" }, "Unknown workflow queue"],
  [{ queueName: "background_operations", partition: "global" }, "no execution runtime"],
  [{ queueName: "bulk_operations" }, "requires a partition scope"],
  [{ queueName: "bulk_operations", partition: "project" }, "requires projectId"],
  [{ queueName: "bulk_operations", partition: "invalid" }, "requires a partition scope"],
  [
    {
      queueName: "bulk_operations",
      partition: "global",
      enqueueOptions: { queuePartitionKey: "manual" },
    },
    "derives its queue partition key",
  ],
  [{ queueName: "aggregate_mutations" }, "requires a queue partition key"],
] as const)(
  "SC-q7v2: rejects invalid direct queue options %j before execution",
  async (options, message) => {
    const { registry } = directRegistry();
    await expect(
      startAsTenant(
        registry,
        "media.create",
        {},
        directIdentity,
        options as import("../core/types.js").WorkflowStartOptions,
      ),
    ).rejects.toThrow(message);
    expect(enqueue).not.toHaveBeenCalled();
    expect(startWorkflow).not.toHaveBeenCalled();
    await registry.onModuleDestroy();
  },
);
it.each([true, false])(
  "SC-q7v3: preserves the first route across retries (queued first: %s)",
  async (queuedFirst) => {
    const { registry } = directRegistry();
    const queued = { queueName: "bulk_operations", partition: "global" as const };
    const first = await startAsTenant(
      registry,
      "media.create",
      {},
      directIdentity,
      queuedFirst ? queued : undefined,
    );
    const second = await startAsTenant(
      registry,
      "media.create",
      {},
      directIdentity,
      queuedFirst ? undefined : queued,
    );
    expect(second.workflowId).toBe(first.workflowId);
    expect(await second.getResult()).toBe("result");
    expect(enqueue).toHaveBeenCalledTimes(queuedFirst ? 1 : 0);
    expect(startWorkflow).toHaveBeenCalledTimes(queuedFirst ? 0 : 1);
    await registry.onModuleDestroy();
  },
);

it("requires direct queue executors before worker readiness", async () => {
  const registry = new WorkflowRegistry({
    ...config,
    name: "zaytra--worker",
    worker: true,
    apiServices: [],
    listenQueues: ["bulk_operations"],
    workflowApplications: { "media.create": "zaytra--api" },
    workflowQueueApplications: { "media.create": { bulk_operations: "zaytra--worker" } },
    declarations: [
      {
        ...config.declarations[0]!,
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
  });
  await expect(registry.initializeQueues()).rejects.toThrow(
    "executor was not registered: media.create",
  );
  await registry.onModuleDestroy();
});
it("namespaces the aggregate partition for a queued direct workflow", async () => {
  const { registry } = directRegistry(false);
  await startAsTenant(registry, "media.create", {}, directIdentity, {
    queueName: "aggregate_mutations",
    enqueueOptions: { queuePartitionKey: "project:asset:123" },
  });
  expect(enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      queueName: "aggregate_mutations",
      queuePartitionKey: JSON.stringify(["media", "project:asset:123"]),
    }),
    {},
    expect.objectContaining({ callerService: "media" }),
    expect.any(String),
  );
  await registry.onModuleDestroy();
});

it("SC-q8c2: namespaces projection partitions without splitting workflow types of the same service", async () => {
  const { registry } = directRegistry(false);
  await startAsTenant(registry, "media.create", {}, directIdentity, {
    queueName: "projection_updates",
    enqueueOptions: { queuePartitionKey: "project:asset:123" },
  });
  expect(enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      queueName: "projection_updates",
      queuePartitionKey: JSON.stringify(["media", "project:asset:123"]),
    }),
    {},
    expect.objectContaining({ callerService: "media" }),
    expect.any(String),
  );
  await registry.onModuleDestroy();
  // One entity at a time, other entities and other services in parallel within one shared limit.
  expect(projectionUpdatesQueue).toMatchObject({ globalConcurrency: 32, partitionConcurrency: 1 });
  const entity = projectionQueuePartitionKey("media", "project:asset:123");
  expect(projectionQueuePartitionKey("media", "project:asset:456")).not.toBe(entity);
  expect(projectionQueuePartitionKey("catalog", "project:asset:123")).not.toBe(entity);
});

it.each(["params.uploadSessionId", "orderingKey"])(
  "SC-c9k6 SC-r2v8: isolates entity partitions and tenants using %s",
  async (partitionDiscriminatorPath) => {
    const service = config.declarations[0]!;
    const workflow = service.workflows[0]!;
    if (workflow.execution !== "queued") {
      throw new Error("Expected a queued workflow");
    }
    const registry = new WorkflowRegistry({
      ...config,
      declarations: [
        {
          ...service,
          workflows: [
            {
              ...workflow,
              queue: "background_operations",
              partition: "project",
              partitionDiscriminatorPath,
            },
          ],
        },
      ],
    });
    const input = (projectId: string, entity: string) => ({
      context: { organizationId: "org-a", projectId },
      ...(partitionDiscriminatorPath === "orderingKey"
        ? { orderingKey: JSON.stringify([entity, "provider-a"]) }
        : { params: { uploadSessionId: entity } }),
    });
    const requests = [
      input("project-a", "entity-a"),
      input("project-a", "entity-a"),
      input("project-a", "entity-b"),
      input("project-b", "entity-a"),
    ];
    try {
      for (const [index, request] of requests.entries()) {
        await startAsTenant(
          registry,
          "media.import",
          request,
          {
            source: "workflow",
            workflowId: "parent",
            stepId: String(index),
          },
          undefined,
          tenant("org-a", request.context.projectId),
        );
      }
      const keys = enqueue.mock.calls.map(([options]) => options.queuePartitionKey);
      expect(keys[0]).toBe(keys[1]);
      expect(new Set([keys[0], keys[2], keys[3]]).size).toBe(3);
      expect(JSON.parse(String(keys[0]))).toEqual([
        "media.import",
        "project",
        "project-a",
        partitionDiscriminatorPath === "orderingKey"
          ? JSON.stringify(["entity-a", "provider-a"])
          : "entity-a",
      ]);
      for (const invalid of [undefined, "", "   ", 123, []]) {
        const request = {
          projectId: "project-a",
          ...(partitionDiscriminatorPath === "orderingKey"
            ? { orderingKey: invalid }
            : { params: { uploadSessionId: invalid } }),
        };
        await expect(
          startAsTenant(
            registry,
            "media.import",
            request,
            {
              source: "workflow",
              workflowId: "parent",
              stepId: "invalid",
            },
            undefined,
            tenant("org-a", "project-a"),
          ),
        ).rejects.toThrow("Workflow partition discriminator");
      }
      expect(enqueue).toHaveBeenCalledTimes(4);
    } finally {
      await registry.onModuleDestroy();
    }
  },
);

describe("internal queue control (SC-qp05)", () => {
  it.each(["pauseQueue", "wakeQueue", "getQueueControlState"] as const)(
    "%s uses the application-bound client and returns the committed state",
    async (operation) => {
      const scoped = {
        ...client,
        [operation]: jest.fn(async () => ({ name: "owned", queueId: "owned-id", paused: true })),
      };
      const infrastructure = {
        ...client,
        [operation]: jest.fn(async () => {
          throw new Error("nameless client must not control an owned queue");
        }),
      };
      createClient.mockResolvedValueOnce(scoped).mockResolvedValueOnce(infrastructure);
      const registry = new WorkflowRegistry(config);
      expect(await registry[operation]("owned")).toEqual({
        name: "owned",
        queueId: "owned-id",
        paused: true,
      });
      expect(createClient.mock.calls[0][0]).toMatchObject({ applicationName: config.name });
      expect(scoped[operation]).toHaveBeenCalledWith("owned");
      expect(infrastructure[operation]).not.toHaveBeenCalled();
      expect(enqueue).not.toHaveBeenCalled();
      expect(startWorkflow).not.toHaveBeenCalled();
      await registry.onModuleDestroy();
    },
  );
  it.each(["QUEUE_NOT_FOUND", "INTERNAL_QUEUE", "QUEUE_OWNER_MISMATCH"])(
    "propagates %s without wrapping the typed error",
    async (code) => {
      const error = Object.assign(new Error(code), { code });
      pauseQueue.mockRejectedValueOnce(error);
      const registry = new WorkflowRegistry(config);
      await expect(registry.pauseQueue("queue")).rejects.toBe(error);
      await registry.onModuleDestroy();
    },
  );
});

it("rejects caller-assigned command identities before looking up an execution", async () => {
  const registry = new WorkflowRegistry(config);
  try {
    for (const forged of [{ commandId: "other" }, { requestHash: "other" }]) {
      await expect(
        startAsTenant(
          registry,
          "media.import",
          {},
          { source: "workflow", workflowId: "p", stepId: "s" },
          undefined,
          { ...tenant(), ...forged },
        ),
      ).rejects.toThrow("registry");
    }
  } finally {
    await registry.onModuleDestroy();
  }
});

it("rejects caller-supplied command identities and explicit time-window execution IDs", async () => {
  const registry = new WorkflowRegistry(config);
  try {
    const input = {
      source: "time-window" as const,
      organizationId: "org",
      actorId: "actor",
      resourceId: "target",
      operation: "import",
      content: {},
      requestTimestamp: 5000,
      windowMs: 5000,
    };
    await expect(
      startAsTenant(registry, "media.import", {}, input, { workflowId: "chosen" }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    await expect(
      startAsTenant(registry, "media.import", {}, input, undefined, {
        ...tenant(),
        commandId: "chosen",
      }),
    ).rejects.toThrow("registry");
    await expect(
      registry.acceptedCommand("media.import", "original", "media"),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(enqueue).not.toHaveBeenCalled();
  } finally {
    await registry.onModuleDestroy();
  }
});

describe("owner recovery after a lost admission response", () => {
  const declaration = config.declarations[0]!;
  const workflow = { ...declaration.workflows[0]!, commandRecovery: "window" as const };
  const makeRegistry = () =>
    new WorkflowRegistry({
      ...config,
      declarations: [{ ...declaration, workflows: [workflow] }],
    });
  const row = {
    semantic_key: JSON.stringify([
      "media.import",
      "media",
      "test",
      "org",
      null,
      "actor",
      "target",
      "import",
      "digest",
      5000,
    ]),
    request_hash: "hash",
    scope: tenant("org", undefined, "actor"),
    state: "reserved",
  };
  beforeEach(() => {
    query.mockReset().mockImplementation(async (sql) => ({
      rows: sql.includes("SELECT semantic_key") ? [row] : [],
      rowCount: 1,
    }));
  });
  it("SC-tw15 reuses the verified grant after client retry and DBOS cleanup, and binds the full command", async () => {
    const registry = new WorkflowRegistry({
      ...config,
      declarations: [
        {
          ...declaration,
          workflows: [
            {
              ...workflow,
              commandAdmission: {
                resource: "organization",
                windowMs: 5000,
                clientKeyNamespace: "uploads",
              },
            },
          ],
        },
      ],
    });
    type Stored = {
      semantic_key: string;
      command_id: string;
      request_hash: string;
      scope: WorkflowExecutionContext;
      state: string;
      first_ms: number;
      expires_ms: number;
    };
    let saved: Stored | undefined;
    query.mockImplementation(async (sql, ...args) => {
      const values = args[0] as unknown[];
      if (sql.includes("INSERT INTO workflow_runtime.command_window")) {
        saved = {
          semantic_key: String(values[1]),
          first_ms: Number(values[2]),
          expires_ms: Number(values[3]),
          command_id: String(values[4]),
          request_hash: String(values[5]),
          scope: JSON.parse(String(values[7])),
          state: "reserved",
        };
      }
      if (sql.includes("UPDATE workflow_runtime.command_window") && saved) {
        saved.state = "accepted";
      }
      return {
        rows: saved && sql.includes("FROM workflow_runtime.command_window") ? [saved] : [],
        rowCount: 1,
      };
    });
    const authorize = jest.fn(async () => {});
    const original = tenant();
    const renewed = {
      ...original,
      authorization: { ...original.authorization, sessionId: "renewed", admittedAt: 2000 },
    };
    const submit = (file: string, execution: WorkflowExecutionContext, apiKeyId = "uploads") =>
      registry.start(
        "media.import",
        {
          file,
          context: {
            locale: execution === original ? "en" : "de",
            requestId: execution === original ? "a" : "b",
          },
        },
        { source: "client", apiKeyId, clientKey: "upload-1" },
        undefined,
        execution,
        authorize,
      );
    try {
      await expect(submit("file", original, "wrong")).rejects.toThrow("identity mismatch");
      const first = await submit("file", original);
      records.clear();
      const retry = await submit("file", renewed);
      expect(retry.workflowId).toBe(first.workflowId);
      expect(authorize).toHaveBeenCalledTimes(1);
      expect(enqueue).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
          authorization: original.authorization,
          commandId: first.workflowId,
        }),
        expect.any(String),
      );
      await expect(submit("different", renewed)).rejects.toMatchObject({
        code: "IDEMPOTENCY_CONFLICT",
      });
      records.clear();
      await expect(
        registry.acceptedCommand("media.import", first.workflowId, "media"),
      ).resolves.toMatchObject({
        execution: original,
        actorId: "user",
        resourceId: "org",
        organizationId: "org",
        commandId: first.workflowId,
      });
      expect(enqueue).toHaveBeenCalledTimes(2);
    } finally {
      await registry.onModuleDestroy();
    }
  });
  it("SC-m0c1 recovers the original account grant only for its instance and operation", async () => {
    const registry = new WorkflowRegistry({
      ...config,
      declarations: [{ ...declaration, workflows: [{ ...workflow, authorization: "account" }] }],
    });
    const execution = {
      callerService: "media",
      scope: { kind: "instance", instanceId: "test" },
      authorization: {
        kind: "account",
        subject: "user",
        sessionId: "session",
        mode: "TENANT",
        admittedAt: 1000,
        grant: tenant().authorization.grant,
      },
    };
    const accepted = {
      semantic_key: JSON.stringify([
        "media.import",
        "media",
        "test",
        null,
        null,
        "user",
        "file",
        "import",
        "digest",
        5000,
      ]),
      scope: execution,
      request_hash: "hash",
      state: "accepted",
    };
    try {
      query.mockResolvedValueOnce({ rows: [accepted], rowCount: 1 });
      const result = await registry.acceptedCommand("media.import", "original", "media");
      expect(result).toEqual({
        execution,
        instanceId: "test",
        actorId: "user",
        resourceId: "file",
        commandId: "original",
        inputHash: "hash",
      });
      for (const change of [{ instanceId: "other" }, { organizationId: "user" }]) {
        const scope = { ...execution, scope: { ...execution.scope, ...change } };
        query.mockResolvedValueOnce({ rows: [{ ...accepted, scope }], rowCount: 1 });
        await expect(
          registry.acceptedCommand("media.import", "original", "media"),
        ).rejects.toThrow();
      }
    } finally {
      await registry.onModuleDestroy();
    }
  });
  it("rolls back the reservation check if DBOS stops responding", async () => {
    const registry = makeRegistry();
    const list = jest
      .spyOn(client, "listWorkflows")
      .mockImplementationOnce(() => new Promise<never>(() => {}));
    jest.useFakeTimers();
    try {
      const result = expect(
        registry.acceptedCommand("media.import", "original", "media", async () => true),
      ).rejects.toThrow("Workflow recovery status timed out");
      await jest.advanceTimersByTimeAsync(30001);
      await result;
      expect(query).toHaveBeenCalledWith("ROLLBACK");
      expect(query.mock.calls.some(([sql]) => sql.includes("UPDATE workflow_runtime"))).toBe(false);
    } finally {
      jest.useRealTimers();
      list.mockRestore();
      await registry.onModuleDestroy();
    }
  });
  it("rejects a conflicting hash in a later terminal generation", async () => {
    const registry = makeRegistry();
    records.set("original:r2", { status: "ERROR", attributes: { zaytraRequestHash: "other" } });
    try {
      await expect(
        registry.acceptedCommand("media.import", "original", "media", async () => true),
      ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
      expect(query.mock.calls.some(([sql]) => sql.includes("UPDATE workflow_runtime"))).toBe(false);
    } finally {
      await registry.onModuleDestroy();
    }
  });
  it.each(["PENDING", "ENQUEUED", "CANCELLED", "DELAYED"])(
    "rejects a retained %s generation even after the first expires",
    async (status) => {
      const registry = makeRegistry();
      records.set("original:r2", { status, attributes: { zaytraRequestHash: "hash" } });
      try {
        await expect(
          registry.acceptedCommand("media.import", "original", "media", async () => true),
        ).rejects.toThrow("active or suspended");
        expect(query.mock.calls.some(([sql]) => sql.includes("UPDATE workflow_runtime"))).toBe(
          false,
        );
      } finally {
        await registry.onModuleDestroy();
      }
    },
  );
  it.each(["MAX_RECOVERY_ATTEMPTS_EXCEEDED", "ERROR", "SUCCESS", undefined])(
    "requires owner evidence and reconciles %s without enqueue",
    async (status) => {
      const registry = makeRegistry();
      if (status) {
        records.set("original", { status, attributes: { zaytraRequestHash: "hash" } });
      }
      try {
        await expect(
          registry.acceptedCommand("media.import", "original", "media"),
        ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
        await expect(
          registry.acceptedCommand("media.import", "original", "media", async () => false),
        ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
        const evidence = jest.fn(async () => true);
        const binding = await registry.acceptedCommand(
          "media.import",
          "original",
          "media",
          evidence,
        );
        expect(binding).toEqual({
          instanceId: "test",
          execution: row.scope,
          organizationId: "org",
          actorId: "actor",
          resourceId: "target",
          commandId: "original",
          inputHash: "hash",
        });
        expect(evidence).toHaveBeenCalledWith(
          expect.objectContaining({
            commandId: binding.commandId,
            instanceId: "test",
            actorId: binding.actorId,
          }),
        );
        expect(
          query.mock.calls.filter(([sql]) => sql.includes("UPDATE workflow_runtime")),
        ).toHaveLength(1);
        expect(enqueue).not.toHaveBeenCalled();
      } finally {
        await registry.onModuleDestroy();
      }
    },
  );
});

it("SC-m0d1 requires admitted scope independently of business objects and attributes", async () => {
  const registry = new WorkflowRegistry(config);
  const identity = { source: "workflow" as const, workflowId: "parent", stepId: "publish" };
  try {
    await expect(registry.start("media.import", {}, identity)).rejects.toThrow(
      "verified workflow caller",
    );
    await expect(
      registry.start("media.import", { organizationId: "other" }, identity, undefined, tenant()),
    ).rejects.toThrow("execution context");
    await expect(
      registry.start("media.import", {}, identity, undefined, {
        ...tenant(),
        callerService: "missing",
      }),
    ).rejects.toThrow("not allowed");
    const handle = await registry.start(
      "media.import",
      { item: { organizationId: "other" } },
      identity,
      {
        attributes: {
          zaytraSourceService: "fake",
          zaytraInstanceId: "fake",
          zaytraOrganizationId: "fake",
          zaytraSubject: "fake",
          zaytraProjectId: "fake",
        },
      },
      tenant(),
    );
    expect(records.get(handle.workflowId)?.attributes).toMatchObject({
      zaytraSourceService: "media",
      zaytraScope: "organization",
      zaytraInstanceId: "test",
      zaytraOrganizationId: "org",
      zaytraSubject: "user",
    });
    expect(records.get(handle.workflowId)?.attributes.zaytraProjectId).toBeUndefined();
  } finally {
    await registry.onModuleDestroy();
  }
});
