import { describe, expect, it } from "@jest/globals";
import { ServiceBroker } from "../ServiceBroker.js";
import { ActionRegistry } from "../ActionRegistry.js";
import { currentBrokerTransportContext } from "../BrokerInvocationContext.js";
import { normalizeBrokerTransportContext } from "../BrokerTransportContext.js";
import type { ExecutionCompleted } from "@zaytra/workflow-runtime";

describe("broker extensions", () => {
  it("uses the target server observer locally and carries context through nested calls", async () => {
    const registry = new ActionRegistry();
    const events: ExecutionCompleted[] = [];
    const observer = {
      onComplete(event: ExecutionCompleted) {
        events.push(event);
      },
    };
    const source = new ServiceBroker(registry, {
      serviceName: "source",
      extensions: { client: { observers: [observer] } },
    });
    const target = new ServiceBroker(registry, {
      serviceName: "target",
      extensions: { server: { observers: [observer] } },
    });
    target.register("inner", async () => currentBrokerTransportContext());
    target.register("outer", async () => target.call("target.inner"));
    const carrier = { traceparent: "00-11111111111111111111111111111111-2222222222222222-01" };
    expect(
      await source.call(
        "target.outer",
        { secret: "input" },
        { transportContext: carrier, meta: { correlationId: "request" } },
      ),
    ).toEqual(carrier);
    expect(events.map((e) => [e.boundary, e.service, e.operation])).toEqual([
      ["broker.server", "target", "target.inner"],
      ["broker.server", "target", "target.outer"],
      ["broker.client", "source", "target.outer"],
    ]);
    expect(events.every((e) => e.correlationId === "request")).toBe(true);
    expect(JSON.stringify(events)).not.toContain("secret");
    expect(currentBrokerTransportContext()).toBeUndefined();
    await source.onModuleDestroy();
    await target.onModuleDestroy();
  });
  it("isolates observers and preserves the original handler error", async () => {
    const original = new Error("handler");
    const broken = {
      onStart() {
        throw new Error("observer");
      },
      async onComplete() {
        throw new Error("observer");
      },
    };
    const broker = new ServiceBroker(new ActionRegistry(), {
      serviceName: "fixture",
      extensions: { client: { observers: [broken] }, server: { observers: [broken] } },
    });
    broker.register("fail", async () => {
      throw original;
    });
    await expect(broker.call("fixture.fail")).rejects.toBe(original);
    expect(broker.getHealth().inFlight).toBe(0);
    await broker.onModuleDestroy();
  });
  it("filters unbounded transport metadata", () => {
    expect(
      normalizeBrokerTransportContext({ traceparent: "invalid", token: "secret" }),
    ).toBeUndefined();
    const carrier = normalizeBrokerTransportContext({
      traceparent: "00-11111111111111111111111111111111-2222222222222222-01",
      tracestate: "x".repeat(513),
      token: "secret",
    });
    expect(Object.keys(carrier!)).toEqual(["traceparent"]);
    expect(Object.isFrozen(carrier)).toBe(true);
  });
});
