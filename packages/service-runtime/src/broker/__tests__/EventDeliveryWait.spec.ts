import { jest } from "@jest/globals";
import { ActionRegistry } from "../ActionRegistry.js";
import { ServiceBroker } from "../ServiceBroker.js";
import type { BrokerCallContext } from "../BrokerCallContext.js";
import { runWithBrokerContext } from "../BrokerInvocationContext.js";

const idempotency = { source: "workflow" as const, workflowId: "parent", stepId: "nested-event" };
const forbidden = { code: "EVENT_DELIVERY_WAIT_FORBIDDEN" };
const awaitParams = {
  scope: { scopeId: "org", scopeType: "organization" },
  eventIds: ["event"],
  timeoutMs: 1000,
};

function setup(remote = false) {
  const actions = new ActionRegistry();
  const start = jest.fn(async () => ({
    workflowId: "child",
    getResult: async () => ({ eventId: "published" }),
  }));
  const workflowRegistry = {
    start,
    instanceId: "test",
    getDescriptor: () => ({
      instance: {},
      metadata: { name: "test" },
      declaration: { policies: [], serviceAccess: { callers: ["documents"], scope: "instance" } },
    }),
  };
  const router = {
    isLocal: () => false,
    startWorkflow: jest.fn(async () => ({ workflowId: "child", status: "started" as const })),
    getWorkflowResult: jest.fn(async () => ({ pending: false, result: { eventId: "published" } })),
    callAction: jest.fn(async () => "accepted"),
    createDeadline: () => Date.now() + 1000,
  };
  const consumer = new ServiceBroker(
    actions,
    { serviceName: "documents" },
    workflowRegistry as never,
    remote ? (router as never) : undefined,
  );
  const events = new ServiceBroker(actions, { serviceName: "events" });
  const invoke = (callback: () => Promise<unknown>) => {
    actions.register("documents.event", callback);
    return events.callEvent("documents.event", {}, "documents");
  };
  return { actions, consumer, events, invoke, start, router };
}

describe("SC-v8q2: event handlers cannot wait for nested delivery", () => {
  it.each([false, true])("rejects workflow waits before enqueue (remote=%s)", async (remote) => {
    const { consumer, invoke, start, router } = setup(remote);
    await invoke(async () => {
      for (const name of [
        "events.dispatch",
        "events.dispatchPage",
        "events.dispatchFollowUp",
        "events.settlePage",
        "events.deliver",
        "events.deliverAttempt",
      ]) {
        await expect(consumer.runWorkflow(name, {}, idempotency)).rejects.toMatchObject(forbidden);
        await expect(consumer.runSaga(name, {}, idempotency)).rejects.toMatchObject(forbidden);
        await expect(consumer.getWorkflowResult(name, "child")).rejects.toMatchObject(forbidden);
      }
    });
    expect(start).not.toHaveBeenCalled();
    expect(router.startWorkflow).not.toHaveBeenCalled();
    expect(router.getWorkflowResult).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "rejects the delivery wait action before invocation (remote=%s)",
    async (remote) => {
      const { actions, consumer, invoke, router } = setup(remote);
      const awaitDelivery = jest.fn(async () => "unexpected");
      actions.register("events.awaitDelivery", awaitDelivery);
      await invoke(async () => {
        await expect(consumer.call("events.awaitDelivery", awaitParams)).rejects.toMatchObject(
          forbidden,
        );
      });
      expect(awaitDelivery).not.toHaveBeenCalled();
      expect(router.callAction).not.toHaveBeenCalled();
    },
  );

  it("preserves the restriction across nested actions and a serialized context", async () => {
    const { actions, consumer, invoke, events } = setup();
    const relay = new ServiceBroker(actions, { serviceName: "search" });
    actions.register("search.relay", async (_params, context) => {
      expect(context).toMatchObject({
        caller: { kind: "action", service: "documents" },
        eventHandler: true,
      });
      // A remote runtime has its own ALS scope and receives only the wire context.
      const wire = JSON.parse(JSON.stringify(context)) as BrokerCallContext;
      return runWithBrokerContext({ caller: { kind: "action", service: "search" } }, () =>
        relay.dispatchAction("search.remote", {}, wire),
      );
    });
    actions.register("search.remote", async () => {
      await expect(relay.runWorkflow("events.dispatch", {}, idempotency)).rejects.toMatchObject(
        forbidden,
      );
      await expect(relay.call("events.awaitDelivery", awaitParams)).rejects.toMatchObject(
        forbidden,
      );
    });
    await invoke(() => consumer.call("search.relay"));
    await expect(
      events.dispatchAction("events.awaitDelivery", awaitParams, {
        caller: { kind: "action", service: "search" },
        eventHandler: true,
      }),
    ).rejects.toMatchObject(forbidden);
  });

  it.each([false, true])(
    "allows publication and enqueue without waiting (remote=%s)",
    async (remote) => {
      const { actions, consumer, invoke } = setup(remote);
      actions.register("events.dispatch", async () => "accepted");
      await invoke(async () => {
        await expect(consumer.runWorkflow("events.emit", {}, idempotency)).resolves.toEqual({
          eventId: "published",
        });
        await expect(
          consumer.startWorkflow("events.dispatch", {}, idempotency),
        ).resolves.toMatchObject({ workflowId: "child" });
        await expect(
          consumer.call("events.dispatch", {
            scope: { scopeId: "org", scopeType: "organization" },
          }),
        ).resolves.toBe("accepted");
      });
    },
  );

  it("keeps external waits available during and after an event handler", async () => {
    const { actions, consumer, invoke } = setup();
    actions.register("events.awaitDelivery", async () => "completed");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const running = invoke(async () => {
      await gate;
      await expect(consumer.runWorkflow("events.dispatch", {}, idempotency)).rejects.toMatchObject(
        forbidden,
      );
    });
    try {
      await expect(consumer.runWorkflow("events.dispatch", {}, idempotency)).resolves.toEqual({
        eventId: "published",
      });
      await expect(consumer.call("events.awaitDelivery", awaitParams)).resolves.toBe("completed");
    } finally {
      release();
      await running;
    }
    await expect(consumer.call("events.awaitDelivery", awaitParams)).resolves.toBe("completed");
  });
});
