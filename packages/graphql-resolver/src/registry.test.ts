import { describe, expect, it, vi } from "vitest";
import { BaseType } from "./baseType.js";
import { bindResolverRegistry, constructResolverWithRegistry } from "./construction.js";
import { Executor } from "./executor.js";
import { TypePolicy, createAuthorizationMiddleware } from "./middleware/authorization/index.js";
import { createResolverRegistry } from "./registry.js";

type TestContext = {
  requestId: string;
};

interface TestRegistry {
  test(value: string): Promise<TestResolver>;
}

abstract class TestType<TProps, TData = TProps> extends BaseType<
  TProps,
  TData,
  TestContext,
  TestRegistry
> {}

class TestResolver extends TestType<string, string> {
  value() {
    return this.$props;
  }

  requestId() {
    return this.$ctx.requestId;
  }

  related(value: string) {
    return this.resolvers.test(value);
  }
}

const getTestRegistry = createResolverRegistry<TestContext>()({
  test: TestResolver,
});
bindResolverRegistry(TestType, getTestRegistry);

describe("createResolverRegistry", () => {
  it("SC-6aed: creates resolver instances with the registry context", async () => {
    const ctx = { requestId: "request-1" };

    const resolver = await getTestRegistry(ctx).test("value-1");

    expect(resolver).toBeInstanceOf(TestResolver);
    expect(resolver.value()).toBe("value-1");
    expect(resolver.requestId()).toBe("request-1");

    const related = await resolver.related("value-2");
    expect(related).toBeInstanceOf(TestResolver);
    expect(related.value()).toBe("value-2");
    expect(related.requestId()).toBe("request-1");
  });

  it("SC-6aed: a nested resolver goes through the shared executor and authorization", async () => {
    const authorize = vi.fn(async () => false);
    const secret = vi.fn(() => "secret");
    interface Nested {
      restricted(value: string): Promise<RestrictedResolver>;
    }
    class RestrictedResolver extends BaseType<string, string, TestContext, Nested> {
      authProvider = { authorize };
      secret() {
        return secret();
      }
    }
    TypePolicy<RestrictedResolver>({
      resource: "project.profile",
      action: "read",
      organizationId: "org",
      domain: "project:p",
      subject: (resolver) => resolver.$ctx.requestId,
      onDeny: "null",
    })(RestrictedResolver);
    class ParentResolver extends BaseType<string, string, TestContext, Nested> {
      nested() {
        return this.resolvers.restricted(this.$props);
      }
    }
    const registry = createResolverRegistry<TestContext>()({
      parent: ParentResolver,
      restricted: RestrictedResolver,
    })({ requestId: "request-1" });
    const executor = new Executor<TestContext>({ middleware: [createAuthorizationMiddleware()] });

    expect(
      await executor.load(await registry.parent("value-1"), {
        populate: { nested: { fields: ["secret"] } },
      }),
    ).toEqual({ nested: null });
    expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ subject: "request-1" }));
    expect(secret).not.toHaveBeenCalled();
  });

  it("creates an explicit registry facade for each composition boundary", () => {
    const firstContext = { requestId: "request-1" };
    const secondContext = { requestId: "request-2" };

    expect(getTestRegistry(firstContext)).not.toBe(getTestRegistry(firstContext));
    expect(getTestRegistry(firstContext)).not.toBe(getTestRegistry(secondContext));
  });

  it("passes an explicitly declared registry to a root resolver", async () => {
    class RootResolver extends TestType<Record<string, never>> {
      related(value: string) {
        return this.resolvers.test(value);
      }
    }

    const root = constructResolverWithRegistry(RootResolver, {}, { requestId: "request-1" });
    const related = await root.related("value-1");

    expect(related.value()).toBe("value-1");
    expect(related.requestId()).toBe("request-1");
  });

  it("creates a new instance from a statically imported class for every call", async () => {
    const getRegistry = createResolverRegistry<TestContext>()({ test: TestResolver });
    const registry = getRegistry({ requestId: "request-1" });

    const first = await registry.test("value-1");
    const second = await registry.test("value-2");

    expect(first).not.toBe(second);
    expect(first.value()).toBe("value-1");
    expect(second.value()).toBe("value-2");
  });

  it("rejects direct resolver construction without the private registry token", () => {
    const ctx = { requestId: "request-1" };

    expect(() => new TestResolver("value-1", ctx)).toThrow(
      "Resolver instances must be created through createResolverRegistry().",
    );
    expect(() => new TestResolver("value-1", ctx, Symbol("forged"))).toThrow(
      "Resolver instances must be created through createResolverRegistry().",
    );
  });
});
