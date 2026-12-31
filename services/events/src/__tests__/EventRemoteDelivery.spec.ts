import { afterEach, expect, it, jest } from "@jest/globals";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import * as runtime from "@zaytra/service-runtime";
import * as serviceConfig from "@zaytra/service-config";
import type { DomainEventRecord } from "../repositories/models/domainEvents.js";
import { computePayloadHash } from "../utils/hash.js";
import { startHttpRuntimes } from "../../__tests__/support/httpRuntimes.js";

const dbos = {
  workflowID: "",
  sleep: jest.fn((_ms: number) => new Promise<void>((resolve) => setImmediate(resolve))),
  runStep: <T>(step: () => Promise<T>) => step(),
};
let config: serviceConfig.Config;
let stored: DomainEventRecord[] = [];
const noDecorator = () => () => {};
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  DBOS: dbos,
  BrokerWorkflows: class {
    readonly logger = { warn: () => {} };
    constructor(readonly broker: unknown) {}
  },
  Workflow: noDecorator,
  WorkflowStep: noDecorator,
  createTransactionalStep: noDecorator,
}));
jest.unstable_mockModule("@zaytra/service-config", () => ({
  ...serviceConfig,
  getConfig: () => config,
}));
const marked = jest.fn();
jest.unstable_mockModule("../kernel/Kernel.js", () => ({
  Kernel: { getInstance: () => ({ executeScript, executeScriptReadOnly: readSnapshots }) },
}));

const { AcceptDispatchPageScript, MarkPageDispatchingScript } =
  await import("../scripts/DispatchScripts.js");
const { resolveEventSnapshots, toDomainEvent, toEventReference } =
  await import("../workflows/EventSnapshot.js");
const { EventDispatchPageWorkflow, MAX_BATCH_SNAPSHOT_BYTES, planDispatchPage } =
  await import("../workflows/EventDispatchPageWorkflow.js");
const { EventDeliveryAttemptWorkflow, EventDeliveryWorkflow } =
  await import("../workflows/EventDeliveryWorkflow.js");

async function executeScript(script: unknown, input: unknown) {
  if (script === AcceptDispatchPageScript) {
    return { kind: "claimed", records: stored.map(toEventReference) };
  }
  if (script === MarkPageDispatchingScript) {
    marked(input);
  }
  return undefined;
}
async function readSnapshots(_script: unknown, refs: Parameters<typeof resolveEventSnapshots>[0]) {
  return resolveEventSnapshots(
    refs,
    stored.filter((record) => refs.some((ref) => ref.eventId === record.eventId)),
  );
}

function record(position: number, payload: unknown): DomainEventRecord {
  return {
    eventId: randomUUID(),
    eventType: "fileUpdated",
    eventSequence: position,
    source: "media",
    timestamp: "2026-01-01T00:00:00.123456Z",
    scopeType: "organization",
    scopeId: "org",
    userId: "user",
    correlationId: "correlation",
    causationId: "cause",
    causation: null,
    emitKey: `file:${position}`,
    parentWorkflowId: "command",
    payload,
    payloadHash: computePayloadHash(payload)!,
    status: "claimed",
    dispatchPosition: position,
    lockedBy: "page",
    dispatchStartedAt: null,
    dispatchCompletedAt: null,
    subjectType: "File",
    subjectId: "file",
    actorType: "user",
    actorId: "user",
    createdAt: "2026-01-01T00:00:00.123456Z",
    updatedAt: "2026-01-01T00:00:00.123456Z",
    redelivery: 0,
  };
}

const closeRuntimes: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closeRuntimes.splice(0).map((close) => close()));
  dbos.sleep.mockClear();
  marked.mockClear();
});

/** Events and a subscriber as two processes that know each other only over HTTP. */
async function processes(register: (subscriber: runtime.ServiceBroker) => void) {
  const { remote, core, close } = await startHttpRuntimes("search", register);
  closeRuntimes.push(close);
  config = core.config;
  const started = jest
    .spyOn(core.broker, "startWorkflow")
    .mockImplementation(async (_workflow, _params, _idempotency, options) => ({
      workflowId: options!.workflowId!,
      status: "started",
    }));
  jest.spyOn(core.broker, "runWorkflow").mockImplementation((async (
    _workflow: string,
    input: object,
  ) =>
    new EventDeliveryAttemptWorkflow(core.broker).run({
      ...input,
      callerService: "events",
    } as never)) as never);

  /** Runs a page over the stored events and returns the deliveries that it has enqueued. */
  const page = async () => {
    dbos.workflowID = "page";
    const result = await new EventDispatchPageWorkflow(core.broker).run({
      scope: { scopeType: "organization", scopeId: "org" },
      callerService: "events",
    });
    expect(result).toEqual({ kind: "claimed", claimed: stored.length });
    return started.mock.calls
      .filter(([workflow]) => workflow === "events.deliver")
      .map(([, params]) => params as Parameters<typeof deliver>[0]);
  };
  const deliver = (
    input: Omit<Parameters<InstanceType<typeof EventDeliveryWorkflow>["run"]>[0], "callerService">,
  ) => {
    dbos.workflowID = "delivery";
    return new EventDeliveryWorkflow(core.broker).run({ ...input, callerService: "events" });
  };
  return { remote, page, deliver };
}

type Seen = { params: any; caller: runtime.BrokerCaller };

it("SC-k6p4 SC-a9w3: a retry keeps the event, the key and the stored producer", async () => {
  const seen: Seen[] = [];
  const { page, deliver } = await processes((search) =>
    search.register(
      "fileUpdated",
      async (params, { caller }) => {
        seen.push({ params, caller });
        return seen.length === 1
          ? { success: false, error: { message: "busy", retryable: true } }
          : { success: true };
      },
      { retryPolicy: { maxAttempts: 5, intervalSeconds: 2, backoffRate: 3 } },
    ),
  );
  // The payload claims another producer.
  stored = [record(1, { fileId: "file", source: "iam", callerService: "iam" })];
  const event = toDomainEvent(stored[0]!);
  const [delivery] = await page();
  await expect(deliver(delivery!)).resolves.toMatchObject({
    succeededEventIds: [event.eventId],
    attempts: 2,
  });

  expect(seen).toHaveLength(2);
  for (const [index, { params, caller }] of seen.entries()) {
    expect(params.event).toEqual(JSON.parse(JSON.stringify(event)));
    expect(params.delivery).toEqual({
      jobId: expect.stringMatching(/^[a-f0-9]{64}$/),
      idempotencyKey: `${event.eventId}:search.fileUpdated`,
      attempt: index + 1,
      maxAttempts: 5,
    });
    expect(caller).toEqual({ kind: "event", service: "media" });
  }
  expect(seen[1]!.params.delivery.jobId).toBe(seen[0]!.params.delivery.jobId);

  // Batches are formed by the stored producer too.
  const mixed = [record(1, { source: "iam" }), record(2, { source: "media" }), record(3, {})];
  const handler = {
    serviceName: "search",
    action: "search.fileUpdated:batch",
    retryPolicy: { maxAttempts: 1, intervalSeconds: 1, backoffRate: 1 },
  };
  const plans = planDispatchPage(mixed.map(toEventReference), [
    { eventType: "fileUpdated", singles: [], batches: [handler] },
  ]);
  expect(plans.map(({ eventRefs }) => eventRefs.length)).toEqual([3]);
});

it("SC-g8b5: a handler without a policy gets three attempts after 1 and 2 seconds", async () => {
  let calls = 0;
  const { page, deliver } = await processes((search) =>
    search.register("fileUpdated", async () => {
      calls++;
      return { success: false, error: { message: "busy", retryable: true } };
    }),
  );
  stored = [record(1, { fileId: "file" })];
  const [delivery] = await page();
  expect(delivery!.handler.retryPolicy).toEqual({
    maxAttempts: 3,
    intervalSeconds: 1,
    backoffRate: 2,
  });
  await expect(deliver(delivery!)).resolves.toMatchObject({
    failedEventIds: [stored[0]!.eventId],
    attempts: 3,
  });
  expect(calls).toBe(3);
  expect(dbos.sleep.mock.calls).toEqual([[1000], [2000]]);
});

it("SC-f6d1: a connection lost before the result is retried with the same key", async () => {
  const keys: string[] = [];
  let dropConnections = () => {};
  const { remote, page, deliver } = await processes((search) =>
    search.register("fileUpdated", async (params) => {
      keys.push((params as Seen["params"]).delivery.idempotencyKey);
      if (keys.length === 1) {
        dropConnections();
      }
      return { success: true };
    }),
  );
  dropConnections = () =>
    (remote.server as unknown as { server: Server }).server.closeAllConnections();
  stored = [record(1, { fileId: "file" })];
  const [delivery] = await page();
  await expect(deliver(delivery!)).resolves.toMatchObject({
    succeededEventIds: [stored[0]!.eventId],
    failedEventIds: [],
    attempts: 2,
  });
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

it("SC-r3n8: a subscriber that is down still gets a delivery with its own policy", async () => {
  const retryPolicy = { maxAttempts: 7, intervalSeconds: 3, backoffRate: 2 };
  const { remote, page } = await processes((search) =>
    search.register("fileUpdated", async () => ({ success: true }), { retryPolicy }),
  );
  await remote.server.onModuleDestroy();
  stored = [record(1, { fileId: "file" })];
  expect(await page()).toEqual([
    expect.objectContaining({
      kind: "single",
      handler: { serviceName: "search", action: "search.fileUpdated", retryPolicy },
      eventRefs: [expect.objectContaining({ eventId: stored[0]!.eventId })],
    }),
  ]);
  expect(marked).toHaveBeenCalledWith(
    expect.objectContaining({ delivered: [stored[0]!.eventId], unsubscribed: [] }),
  );
});

it("SC-r3k9: a page of 500 large events becomes two batches that fit the broker", async () => {
  const batches: string[][] = [];
  const { page, deliver } = await processes((search) =>
    search.register("fileUpdated:batch", async (params) => {
      batches.push((params as { events: { eventId: string }[] }).events.map((e) => e.eventId));
      return { success: true };
    }),
  );
  stored = Array.from({ length: 500 }, (_, index) =>
    record(index + 1, { fileId: "file", description: "x".repeat(1_000) }),
  );
  const bytes = stored.map((item) => toEventReference(item).snapshotBytes);
  const total = bytes.reduce((sum, size) => sum + size, 0);
  expect(MAX_BATCH_SNAPSHOT_BYTES).toBe(512 * 1024);
  expect(total / 500).toBeGreaterThan(1_300);
  expect(total / 500).toBeLessThan(1_500);

  const deliveries = await page();
  expect(deliveries).toHaveLength(2);
  for (const delivery of deliveries) {
    const size = delivery.eventRefs.reduce((sum, ref) => sum + ref.snapshotBytes, 0);
    expect(size).toBeLessThanOrEqual(MAX_BATCH_SNAPSHOT_BYTES);
    // The request really crosses HTTP, where a body over the limit is refused.
    await expect(deliver(delivery)).resolves.toMatchObject({ failedEventIds: [], attempts: 1 });
  }
  expect(batches).toHaveLength(2);
  expect(batches.flat()).toEqual(stored.map(({ eventId }) => eventId));
});
