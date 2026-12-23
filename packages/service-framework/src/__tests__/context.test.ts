import { LimitsService } from "@zaytra/service-config";
import { describe, expect, it } from "@jest/globals";
import { Cache, CacheSession, MemoryCacheStore } from "@zaytra/cache";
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

describe("ContextStore cache scope", () => {
  it("scopes cached reads inside the empty session created by broker transport", async () => {
    const contexts = new ContextStore("demo");
    const cache = new Cache(new MemoryCacheStore(), { mode: "on" });
    const query = {
      service: "demo",
      limits: new LimitsService("demo"),
      name: "read",
      scope: "project" as const,
      version: 1,
      vary: ["locale", "user"] as const,
      tags: () => [],
    };
    let reads = 0;
    await CacheSession.run(async () => {
      for (const project of ["one", "two", "one"]) {
        const result = await contexts.run(context(project), async () => {
          expect(CacheSession.current()?.context).toEqual({
            organizationId: "org",
            projectId: project,
            user: "user",
            locale: "ru",
          });
          return cache.get(query, {}, async () => {
            reads++;
            return contexts.require().scope.projectId;
          });
        });
        expect(result).toBe(project);
        expect(CacheSession.current()?.context).toEqual({});
      }
    });
    expect(reads).toBe(2);
  });

  it("reuses same-scope sessions but isolates nested calls to another tenant", async () => {
    const contexts = new ContextStore("demo");
    await contexts.run(context("one"), async () => {
      const parent = CacheSession.current();
      await contexts.run(context("one"), async () => expect(CacheSession.current()).toBe(parent));
      await contexts.run(context("two"), async () => {
        expect(CacheSession.current()).not.toBe(parent);
        expect(contexts.require().scope.projectId).toBe("two");
      });
      expect(CacheSession.current()).toBe(parent);
      expect(contexts.require().scope.projectId).toBe("one");
    });
    expect(contexts.current()).toBeUndefined();
  });
});
