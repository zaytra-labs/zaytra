import { LimitsService } from "@zaytra/service-config";
import { describe, expect, it } from "@jest/globals";
import { loaderScope } from "@zaytra/service-runtime";
import { ContextStore, type ServiceContext } from "../context.js";

const context = (projectId: string) =>
  ({
    service: "demo",
    limits: new LimitsService("demo"),
    kind: "action" as const,
    requestId: "request",
    requestTimestamp: 0,
    loaders: {},
    workflows: {},
    scope: { organizationId: "org", projectId },
    user: { id: "user" },
    locale: "ru",
  }) satisfies ServiceContext;

describe("ContextStore", () => {
  it("isolates loader resets across nested service contexts", async () => {
    const contexts = new ContextStore("demo");
    let clears = 0;
    await contexts.run(context("one"), async () => {
      loaderScope.track({
        clearAll() {
          clears++;
        },
      });
      await contexts.run(context("two"), async () => {
        expect(contexts.require().scope.projectId).toBe("two");
        loaderScope.clear();
      });
      expect(clears).toBe(0);
      expect(contexts.require().scope.projectId).toBe("one");
      loaderScope.clear();
      expect(clears).toBe(1);
    });
    expect(contexts.current()).toBeUndefined();
  });
});
