import { jest } from "@jest/globals";
import { ActionRegistry } from "../ActionRegistry";

describe("ActionRegistry", () => {
  it("registers and resolves actions", async () => {
    const registry = new ActionRegistry();
    const handler = jest.fn(async () => "ok");

    registry.register("reports.test", handler);
    const resolved = registry.resolve("reports.test");

    const context = {
      caller: { kind: "action" as const, service: "reports" },
    };
    await expect(resolved(undefined, context)).resolves.toBe("ok");
    expect(handler).toHaveBeenCalledWith(undefined, context);
  });

  it("prevents duplicates", () => {
    const registry = new ActionRegistry();
    const handler = jest.fn();

    registry.register("reports.test", handler);
    expect(() => registry.register("reports.test", handler)).toThrow(
      'Action "reports.test" already registered',
    );
  });

  it("deregisters actions", () => {
    const registry = new ActionRegistry();
    const handler = jest.fn();

    registry.register("reports.test", handler);
    registry.deregister("reports.test");

    expect(() => registry.resolve("reports.test")).toThrow('Action "reports.test" not found');
  });

  it("lists registered actions", () => {
    const registry = new ActionRegistry();

    registry.register("reports.a", jest.fn());
    registry.register("documents.b", jest.fn());

    expect(registry.list().sort()).toEqual(["documents.b", "reports.a"]);
  });

  it("stores metadata and reports presence", () => {
    const registry = new ActionRegistry();
    const handler = jest.fn();

    registry.register("reports.retryable", handler, {
      retryPolicy: { maxAttempts: 5, intervalSeconds: 2, backoffRate: 2 },
    });

    expect(registry.has("reports.retryable")).toBe(true);
    expect(registry.getMetadata("reports.retryable")).toEqual({
      retryPolicy: { maxAttempts: 5, intervalSeconds: 2, backoffRate: 2 },
    });
  });
});
