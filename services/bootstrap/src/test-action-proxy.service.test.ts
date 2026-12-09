import { describe, expect, jest, test } from "@jest/globals";
import { TestActionProxyService } from "./test-action-proxy.service.js";
import type { ActionHandler } from "@zaytra/service-runtime";

function fixture(times?: number) {
  const original = jest.fn(async (_params: unknown, _context: unknown) => ({ success: true }));
  let handler: ActionHandler;
  const registry = {
    resolve: () => original,
    getMetadata: () => undefined,
    deregister: jest.fn(),
    register: (_action: string, next: ActionHandler) => {
      handler = next;
    },
  };
  const proxy = new TestActionProxyService({} as never, registry as never);
  (proxy as unknown as { enableScopedAction: (...args: unknown[]) => void }).enableScopedAction(
    "listing.productUpdated:batch",
    "seed-project",
    "SUPPRESS_BATCH",
    undefined,
    undefined,
    times,
  );
  return { original, call: (params: unknown) => handler(params, {} as never) };
}

describe("Event isolation of the direct Listing seed", () => {
  test("A mixed batch keeps the events of another project", async () => {
    const { original, call } = fixture();
    const events = [
      { eventId: "first", payload: { projectId: "normal-project" } },
      { eventId: "seed", payload: { projectId: "seed-project" } },
      { eventId: "last", payload: { projectId: "normal-project" } },
    ];
    const params = {
      events,
      deliveryId: "delivery",
    };
    await expect(call(params)).resolves.toEqual({ success: true });
    expect(original).toHaveBeenCalledWith(
      {
        events: [events[0], events[2]],
        deliveryId: "delivery",
      },
      {},
    );
    expect(params.events).toHaveLength(3);
  });

  test("A batch of only the seed project is acknowledged without calling the indexer", async () => {
    const { original, call } = fixture();
    await expect(call({ events: [{ payload: { projectId: "seed-project" } }] })).resolves.toEqual({
      success: true,
    });
    expect(original).not.toHaveBeenCalled();
  });

  test("A batch without the seed project is passed unchanged", async () => {
    const { original, call } = fixture();
    const params = { events: [{ payload: { projectId: "normal-project" } }] };
    await call(params);
    expect(original).toHaveBeenCalledWith(params, {});
  });

  test("The call count limit is counted per batch, not per event", async () => {
    const { original, call } = fixture(1);
    const params = {
      events: [
        { payload: { projectId: "seed-project" } },
        { payload: { projectId: "seed-project" } },
      ],
    };
    await call(params);
    expect(original).not.toHaveBeenCalled();
    await call(params);
    expect(original).toHaveBeenCalledTimes(1);
    expect(original).toHaveBeenCalledWith(params, {});
  });
});
