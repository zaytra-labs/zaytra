import { runDeliveryAttempts } from "../EventDeliveryWorkflow.js";
import type { HandlerInfo } from "@zaytra/event-contracts";
import {
  MAX_BATCH_SNAPSHOT_BYTES,
  planDispatchPage,
  type EventSubscriptions,
} from "../EventDispatchPageWorkflow.js";
import type { SelectedEventReference } from "../EventSnapshot.js";

const retryPolicy = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 };
const handler = (serviceName: string, action: string): HandlerInfo => ({
  serviceName,
  action: `${serviceName}.${action}`,
  retryPolicy,
});

function event(
  eventId: string,
  eventType: string,
  source = "documents",
  snapshotBytes = 1_000,
): SelectedEventReference {
  return {
    eventId,
    eventType,
    source,
    context: { organizationId: "org", correlationId: "corr" },
    subject: { type: "document", id: eventId },
    payloadHash: "p",
    snapshotHash: "s",
    snapshotBytes,
  };
}

describe("planDispatchPage", () => {
  it("SC-e4v7: uses only the batch handler of a service that declares single and batch", () => {
    const subscriptions: EventSubscriptions[] = [
      {
        eventType: "documentUpdated",
        singles: [handler("search", "documentUpdated"), handler("audit", "documentUpdated")],
        batches: [handler("search", "documentUpdated:batch")],
      },
    ];
    const plans = planDispatchPage(
      [event("a", "documentUpdated"), event("b", "documentUpdated")],
      subscriptions,
    );

    expect(
      plans.map((plan) => [plan.kind, plan.handler.action, plan.eventRefs.map((e) => e.eventId)]),
    ).toEqual([
      ["batch", "search.documentUpdated:batch", ["a", "b"]],
      ["single", "audit.documentUpdated", ["a"]],
      ["single", "audit.documentUpdated", ["b"]],
    ]);
  });

  it("never mixes types or sources in one batch and keeps page order under one key", () => {
    const subscriptions: EventSubscriptions[] = ["documentCreated", "documentUpdated"].map(
      (type) => ({
        eventType: type,
        singles: [],
        batches: [handler("search", `${type}:batch`)],
      }),
    );
    const plans = planDispatchPage(
      [
        event("a", "documentCreated", "documents"),
        event("b", "documentUpdated", "documents"),
        event("c", "documentCreated", "search"),
        event("d", "documentCreated", "documents"),
      ],
      subscriptions,
    );

    expect(
      plans.map((plan) => [plan.handler.action, plan.eventRefs.map((e) => e.eventId)]),
    ).toEqual([
      ["search.documentCreated:batch", ["a"]],
      ["search.documentUpdated:batch", ["b"]],
      ["search.documentCreated:batch", ["c"]],
      ["search.documentCreated:batch", ["d"]],
    ]);
    expect(plans[0]!.orderingKey).toBe(plans[2]!.orderingKey);
    expect(plans[0]!.orderingKey).not.toBe(plans[1]!.orderingKey);
    expect(plans[0]!.orderingKey).toBe(plans[3]!.orderingKey);
    expect(new Set(plans.map((plan) => plan.workflowId)).size).toBe(4);
  });

  it.each([
    { sources: ["A", "B", "A"], batches: [["0"], ["1"], ["2"]] },
    { sources: ["A", "A", "B", "B", "A"], batches: [["0", "1"], ["2", "3"], ["4"]] },
  ])("SC-bs01: preserves one subject's order for $sources", ({ sources, batches }) => {
    const records = sources.map((source, index) => ({
      ...event(String(index), "documentUpdated", source),
      subject: { type: "document", id: "same-document" },
    }));
    const subscriptions: EventSubscriptions[] = [
      {
        eventType: "documentUpdated",
        singles: [],
        batches: [handler("search", "documentUpdated:batch")],
      },
    ];
    const plans = planDispatchPage(records, subscriptions);

    expect(plans.map((plan) => plan.eventRefs.map((ref) => ref.eventId))).toEqual(batches);
    expect(new Set(plans.map((plan) => plan.orderingKey)).size).toBe(1);
    expect(new Set(plans.map((plan) => plan.workflowId)).size).toBe(plans.length);
    expect(planDispatchPage(records, subscriptions)).toEqual(plans);

    // Each possible page boundary must preserve the same event order for this action.
    for (let boundary = 1; boundary < records.length; boundary++) {
      const pages = [records.slice(0, boundary), records.slice(boundary)];
      const deliveries = pages.flatMap((page) => planDispatchPage(page, subscriptions));
      expect(deliveries.flatMap((plan) => plan.eventRefs.map((ref) => ref.eventId))).toEqual(
        records.map((ref) => ref.eventId),
      );
      expect(new Set(deliveries.map((plan) => plan.orderingKey)).size).toBe(1);
      expect(new Set(deliveries.map((plan) => plan.workflowId)).size).toBe(deliveries.length);
      expect(pages.flatMap((page) => planDispatchPage(page, subscriptions))).toEqual(deliveries);
    }
  });

  it("does not split a compatible batch when another action receives a different source", () => {
    const subscriptions: EventSubscriptions[] = ["documentCreated", "documentUpdated"].map(
      (type) => ({
        eventType: type,
        singles: [],
        batches: [handler("search", `${type}:batch`)],
      }),
    );
    const plans = planDispatchPage(
      [
        event("a", "documentCreated", "documents"),
        event("b", "documentUpdated", "search"),
        event("c", "documentCreated", "documents"),
      ],
      subscriptions,
    );

    expect(
      plans.map((plan) => [plan.handler.action, plan.eventRefs.map((ref) => ref.eventId)]),
    ).toEqual([
      ["search.documentCreated:batch", ["a", "c"]],
      ["search.documentUpdated:batch", ["b"]],
    ]);
  });

  it("plans nothing for an event without subscribers and is deterministic", () => {
    const records = [event("a", "reportCreated"), event("b", "documentDeleted")];
    const subscriptions: EventSubscriptions[] = [
      { eventType: "reportCreated", singles: [], batches: [] },
      {
        eventType: "documentDeleted",
        singles: [handler("search", "documentDeleted")],
        batches: [],
      },
    ];

    const first = planDispatchPage(records, subscriptions);
    expect(first.map((plan) => plan.eventRefs[0]!.eventId)).toEqual(["b"]);
    expect(planDispatchPage(records, subscriptions)).toEqual(first);
  });

  it("closes a batch before its snapshots exceed the request size bound", () => {
    const third = Math.floor(MAX_BATCH_SNAPSHOT_BYTES / 3);
    const records = ["a", "b", "c", "d", "e"].map((id) =>
      event(id, "documentUpdated", "documents", third + 1),
    );
    const subscriptions: EventSubscriptions[] = [
      {
        eventType: "documentUpdated",
        singles: [],
        batches: [handler("search", "documentUpdated:batch")],
      },
    ];

    const plans = planDispatchPage(records, subscriptions);
    expect(plans.map((plan) => plan.eventRefs.map((ref) => ref.eventId))).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e"],
    ]);
  });
});

it("SC-s9q2 equal scope IDs cannot share a delivery, partition or batch", async () => {
  const tenant = event("same", "updated");
  const instance = { ...tenant, context: { instanceId: "org", correlationId: "corr" } };
  const calls = [
    { eventType: "updated", singles: [], batches: [handler("sink", "updated:batch")] },
  ];
  const [left] = planDispatchPage([tenant], calls);
  const [right] = planDispatchPage([instance], calls);
  expect(left!.orderingKey).not.toBe(right!.orderingKey);
  expect(left!.workflowId).not.toBe(right!.workflowId);
  expect(() => planDispatchPage([tenant, instance], calls)).toThrow("Mixed scope");
  await Promise.all(
    [left!, right!].map(async (plan) => {
      const result = await runDeliveryAttempts(plan, {
        first: async () => ({ success: false, error: { message: "offline", retryable: true } }),
        sleep: async () => {},
        retry: async (refs, attempt) => {
          expect(attempt).toBe(2);
          expect(refs).toEqual(plan.eventRefs);
          const [recovered] = planDispatchPage([...refs], calls);
          expect(recovered!.workflowId).toBe(plan.workflowId);
          expect(recovered!.orderingKey).toBe(plan.orderingKey);
          return { success: true };
        },
      });
      expect(result).toEqual({ attempts: 2, succeededEventIds: ["same"], failedEventIds: [] });
    }),
  );
});
