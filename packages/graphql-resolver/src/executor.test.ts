import { describe, it, expect, vi } from "vitest";
import { Executor, ResolverError, createExecutor, load, loadMany, resolve } from "./executor.js";
import { BaseType } from "./baseType.js";
import { constructResolver } from "./construction.js";
import { createResolverRegistry } from "./registry.js";
import { Raw } from "./decorators/Raw.js";
import { PreloadNotFoundError } from "./preloadFailure.js";

// Helper function for delays
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("Executor", () => {
  describe("load() with QueryArgs", () => {
    it("resolves all fields when query is undefined", async () => {
      class SimpleType extends BaseType<
        { id: string; name: string },
        { id: string; name: string },
        unknown
      > {
        id() {
          return this.$props.id;
        }
        name() {
          return this.$props.name;
        }
      }

      const executor = new Executor();
      const instance = constructResolver(SimpleType, { id: "1", name: "Test" }, {});
      const result = await executor.load(instance, { fields: ["id", "name"] });

      expect(result).toEqual({ id: "1", name: "Test" });
    });

    it("resolves only scalar fields from fields array", async () => {
      class SimpleType extends BaseType<
        { id: string; name: string; extra: string },
        { id: string; name: string; extra: string },
        unknown
      > {
        id() {
          return this.$props.id;
        }
        name() {
          return this.$props.name;
        }
        extra() {
          return this.$props.extra;
        }
      }

      const executor = new Executor();
      const instance = constructResolver(
        SimpleType,
        { id: "1", name: "Test", extra: "ignored" },
        {},
      );
      const result = await executor.load(instance, { fields: ["id", "name"] });

      expect(result).toEqual({ id: "1", name: "Test" });
      expect(result).not.toHaveProperty("extra");
    });

    it("resolves nested types via populate", async () => {
      class ChildType extends BaseType<{ id: string }, { id: string }, unknown> {
        id() {
          return this.$props.id;
        }
      }

      class ParentType extends BaseType<
        { id: string; child: { id: string } },
        { id: string; child: { id: string } },
        unknown
      > {
        id() {
          return this.$props.id;
        }
        child() {
          // Return BaseType instance - executor will detect via instanceof
          return constructResolver(ChildType, this.$props.child, this.$ctx);
        }
      }

      const executor = new Executor();
      const instance = constructResolver(ParentType, { id: "p1", child: { id: "c1" } }, {});
      const result = await executor.load(instance, {
        fields: ["id"],
        populate: {
          child: { fields: ["id"] },
        },
      });

      expect(result).toEqual({ id: "p1", child: { id: "c1" } });
    });

    it("resolves arrays of nested types", async () => {
      class ItemType extends BaseType<{ id: string }, { id: string }, unknown> {
        id() {
          return this.$props.id;
        }
      }

      class ListType extends BaseType<
        { items: { id: string }[] },
        { items: { id: string }[] },
        unknown
      > {
        items() {
          // Return array of BaseType instances
          return this.$props.items.map((item) => constructResolver(ItemType, item, this.$ctx));
        }
      }

      const executor = new Executor();
      const instance = constructResolver(ListType, { items: [{ id: "1" }, { id: "2" }] }, {});
      const result = await executor.load(instance, {
        populate: {
          items: { fields: ["id"] },
        },
      });

      expect(result).toEqual({ items: [{ id: "1" }, { id: "2" }] });
    });

    it("passes args to resolver methods", async () => {
      class TaskType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
        subtasks(args?: { first?: number }) {
          const all = [{ id: "v1" }, { id: "v2" }, { id: "v3" }];
          return args?.first ? all.slice(0, args.first) : all;
        }
      }

      const executor = new Executor();
      const instance = constructResolver(TaskType, {}, {});
      const result = await executor.load(instance, {
        populate: {
          subtasks: { args: { first: 2 }, fields: ["id"] },
        },
      });

      expect(result.subtasks).toEqual([{ id: "v1" }, { id: "v2" }]);
    });

    it("supports aliases with fieldName", async () => {
      class TaskType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
        subtasks(args?: { first?: number }) {
          const all = [{ id: "v1" }, { id: "v2" }, { id: "v3" }, { id: "v4" }, { id: "v5" }];
          return args?.first ? all.slice(0, args.first) : all;
        }
      }

      const executor = new Executor();
      const instance = constructResolver(TaskType, {}, {});
      const result = await executor.load(instance, {
        populate: {
          firstTwo: { fieldName: "subtasks", args: { first: 2 } },
          firstFour: { fieldName: "subtasks", args: { first: 4 } },
        },
      });

      expect(result.firstTwo).toHaveLength(2);
      expect(result.firstFour).toHaveLength(4);
    });

    it("preserves __typename independently of selected fields and aliases", async () => {
      class EstimateRuleType extends BaseType<
        Record<string, never>,
        Record<string, never>,
        unknown
      > {
        readonly __typename = "AdjustmentEstimateRule";

        id() {
          return "rule-1";
        }

        strategy() {
          return "ADJUSTMENT";
        }
      }

      const executor = new Executor();

      const idOnly = await executor.load(constructResolver(EstimateRuleType, {}, {}), {
        fields: ["id"],
      });
      expect(idOnly).toEqual({
        __typename: "AdjustmentEstimateRule",
        id: "rule-1",
      });

      const aliasedStrategy = await executor.load(constructResolver(EstimateRuleType, {}, {}), {
        populate: {
          kind: { fieldName: "strategy" },
        },
      });
      expect(aliasedStrategy).toEqual({
        __typename: "AdjustmentEstimateRule",
        kind: "ADJUSTMENT",
      });
    });

    it("executes resolvers in parallel", async () => {
      const order: string[] = [];

      class ParallelType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
        async a() {
          order.push("a-start");
          await delay(50);
          order.push("a-end");
          return "a";
        }
        async b() {
          order.push("b-start");
          await delay(30);
          order.push("b-end");
          return "b";
        }
      }

      const executor = new Executor();
      const instance = constructResolver(ParallelType, {}, {});
      await executor.load(instance, { fields: ["a", "b"] });

      // Both should start before either ends
      expect(order[0]).toBe("a-start");
      expect(order[1]).toBe("b-start");
    });

    it("handles null values in nested types", async () => {
      class ParentType extends BaseType<{ id: string }, { id: string }, unknown> {
        id() {
          return this.$props.id;
        }
        child() {
          return null;
        }
      }

      const executor = new Executor();
      const instance = constructResolver(ParentType, { id: "p1" }, {});
      const result = await executor.load(instance, {
        fields: ["id"],
        populate: {
          child: { fields: ["id"] },
        },
      });

      expect(result).toEqual({ id: "p1", child: null });
    });

    it("handles undefined values in nested types", async () => {
      class ParentType extends BaseType<{ id: string }, { id: string }, unknown> {
        id() {
          return this.$props.id;
        }
        child() {
          return undefined;
        }
      }

      const executor = new Executor();
      const instance = constructResolver(ParentType, { id: "p1" }, {});
      const result = await executor.load(instance, {
        fields: ["id"],
        populate: {
          child: { fields: ["id"] },
        },
      });

      expect(result).toEqual({ id: "p1", child: undefined });
    });
  });

  describe("loadMany()", () => {
    it("resolves multiple values", async () => {
      class SimpleType extends BaseType<{ id: string }, { id: string }, unknown> {
        id() {
          return this.$props.id;
        }
      }

      const executor = new Executor();
      const instances = [
        constructResolver(SimpleType, { id: "1" }, {}),
        constructResolver(SimpleType, { id: "2" }, {}),
        constructResolver(SimpleType, { id: "3" }, {}),
      ];
      const result = await executor.loadMany(instances, { fields: ["id"] });

      expect(result).toEqual([{ id: "1" }, { id: "2" }, { id: "3" }]);
    });

    it("returns null only for roots missing during preload", async () => {
      const idSpy = vi.fn((id: string) => id);

      class ItemType extends BaseType<
        { id: string; missing?: boolean },
        { title: string },
        unknown
      > {
        protected async $preload() {
          if (this.$props.missing) {
            throw new PreloadNotFoundError(`Missing: ${this.$props.id}`);
          }
          return { title: `Item ${this.$props.id}` };
        }
        id() {
          return idSpy(this.$props.id);
        }
        title() {
          return this.$get("title");
        }
      }

      const executor = new Executor();
      const instances = [
        constructResolver(ItemType, { id: "1" }, {}),
        constructResolver(ItemType, { id: "2", missing: true }, {}),
        constructResolver(ItemType, { id: "3" }, {}),
      ];

      const result = await executor.loadMany(instances, {
        fields: ["id", "title"],
      });

      expect(result).toEqual([{ id: "1", title: "Item 1" }, null, { id: "3", title: "Item 3" }]);
      expect(idSpy).toHaveBeenCalledTimes(2);
      expect(idSpy).not.toHaveBeenCalledWith("2");
    });
  });

  describe("error handling", () => {
    it("throws ResolverError by default", async () => {
      class ErrorType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
        broken() {
          throw new Error("Something went wrong");
        }
      }

      const executor = new Executor();
      const instance = constructResolver(ErrorType, {}, {});
      await expect(executor.load(instance, { fields: ["broken"] })).rejects.toThrow(
        'Failed to resolve field "broken" on ErrorType',
      );
    });

    it("returns null on error with onError: null", async () => {
      class ErrorType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
        working() {
          return "works";
        }
        broken() {
          throw new Error("Something went wrong");
        }
      }

      const executor = createExecutor({ onError: "null" });
      const instance = constructResolver(ErrorType, {}, {});
      const result = await executor.load(instance, {
        fields: ["working", "broken"],
      });

      expect(result).toEqual({ working: "works", broken: null });
    });

    it("returns partial error with onError: partial", async () => {
      class ErrorType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
        working() {
          return "works";
        }
        broken() {
          throw new Error("Something went wrong");
        }
      }

      const executor = createExecutor({ onError: "partial" });
      const instance = constructResolver(ErrorType, {}, {});
      const result = await executor.load(instance, {
        fields: ["working", "broken"],
      });

      expect(result).toEqual({
        working: "works",
        broken: { __error: "Something went wrong" },
      });
    });

    it("returns null for the whole root on preload not found", async () => {
      const afterLoad = vi.fn();

      class MissingType extends BaseType<string, { title: string }, unknown> {
        protected async $preload() {
          await delay(10);
          throw new PreloadNotFoundError(`Root not found: ${this.$props}`);
        }
        id() {
          return this.$props;
        }
        title() {
          return this.$get("title");
        }
      }

      const executor = createExecutor({
        onError: "partial",
        middleware: [{ afterLoad }],
      });
      const result = await executor.load(constructResolver(MissingType, "missing", {}), {
        fields: ["id", "title"],
      });

      expect(result).toBeNull();
      expect(afterLoad).not.toHaveBeenCalled();
    });

    it("rethrows a system preload error without field wrapping", async () => {
      const systemError = new Error("Database unavailable");

      class ErrorType extends BaseType<string, { title: string }, unknown> {
        protected $preload(): { title: string } {
          throw systemError;
        }
        title() {
          return this.$get("title");
        }
      }

      const executor = createExecutor({ onError: "null" });
      await expect(
        executor.load(constructResolver(ErrorType, "1", {}), { fields: ["title"] }),
      ).rejects.toBe(systemError);
    });

    it("wraps a field error after successful preload", async () => {
      const fieldError = new Error("Formatting failed");

      class ErrorType extends BaseType<string, { title: string }, unknown> {
        protected $preload() {
          return { title: "Loaded" };
        }
        async title() {
          await this.$get("title");
          throw fieldError;
        }
      }

      const executor = new Executor();

      try {
        await executor.load(constructResolver(ErrorType, "1", {}), { fields: ["title"] });
        throw new Error("Expected load to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(ResolverError);
        expect((error as ResolverError).field).toBe("title");
        expect((error as ResolverError).type).toBe("ErrorType");
        expect((error as ResolverError).originalError).toBe(fieldError);
      }
    });

    it("treats a not-found error thrown by a field as a field error", async () => {
      class ErrorType extends BaseType<string, string, unknown> {
        broken() {
          throw new PreloadNotFoundError("Field lookup failed");
        }
      }

      const executor = new Executor();
      await expect(
        executor.load(constructResolver(ErrorType, "1", {}), { fields: ["broken"] }),
      ).rejects.toThrow('Failed to resolve field "broken" on ErrorType');
    });
  });

  describe("context", () => {
    it("passes context to type instances", async () => {
      const ctx = { userId: "user-123", tenant: "acme" };

      class ContextAwareType extends BaseType<string, string, typeof ctx> {
        userId() {
          return this.$ctx.userId;
        }
        tenant() {
          return this.$ctx.tenant;
        }
      }

      const executor = new Executor({ ctx });
      const instance = constructResolver(ContextAwareType, "test", ctx);
      const result = await executor.load(instance, {
        fields: ["userId", "tenant"],
      });

      expect(result).toEqual({
        userId: "user-123",
        tenant: "acme",
      });
    });
  });
});

describe("BaseType", () => {
  it("provides access to value via get method", async () => {
    interface Task {
      id: string;
      title: string;
    }

    class TaskType extends BaseType<Task, Task, unknown> {
      id() {
        return this.$props.id;
      }
      title() {
        return this.$props.title;
      }
    }

    const executor = new Executor();
    const instance = constructResolver(TaskType, { id: "p1", title: "Test Task" }, {});
    const result = await executor.load(instance, { fields: ["id", "title"] });

    expect(result).toEqual({ id: "p1", title: "Test Task" });
  });

  it("supports eager data loading via $preload", async () => {
    const loadSpy = vi.fn().mockResolvedValue({ id: "loaded-1", name: "Loaded Task" });

    class TaskType extends BaseType<string, { id: string; name: string }, unknown> {
      protected $preload() {
        return loadSpy(this.$props);
      }
      async id() {
        return (await this.$data).id;
      }
      async name() {
        return (await this.$data).name;
      }
    }

    const executor = new Executor();
    const instance = constructResolver(TaskType, "task-id", {});
    const result = await executor.load(instance, {
      fields: ["id", "name"],
    });

    expect(loadSpy).toHaveBeenCalledWith("task-id");
    expect(result).toEqual({ id: "loaded-1", name: "Loaded Task" });
  });

  it("always calls $preload when declared even if requested fields do not access data", async () => {
    const order: string[] = [];
    const loadSpy = vi.fn(async (id: string) => {
      order.push("preload");
      return { title: `Loaded ${id}` };
    });

    class TaskType extends BaseType<string, { title: string }, unknown> {
      protected $preload() {
        return loadSpy(this.$props);
      }
      id() {
        order.push("id");
        return this.$props;
      }
    }

    const executor = new Executor();
    const result = await executor.load(constructResolver(TaskType, "task-id", {}), {
      fields: ["id"],
    });

    expect(result).toEqual({ id: "task-id" });
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(loadSpy).toHaveBeenCalledWith("task-id");
    expect(order).toEqual(["preload", "id"]);
  });

  it("returns null without invoking field resolvers when eager $preload throws PreloadNotFoundError", async () => {
    const idSpy = vi.fn((id: string) => id);

    class TaskType extends BaseType<string, { title: string }, unknown> {
      protected async $preload(): Promise<{ title: string }> {
        throw new PreloadNotFoundError(`Missing ${this.$props}`);
      }
      id() {
        return idSpy(this.$props);
      }
    }

    const executor = new Executor();
    const result = await executor.load(constructResolver(TaskType, "missing-id", {}), {
      fields: ["id"],
    });

    expect(result).toBeNull();
    expect(idSpy).not.toHaveBeenCalled();
  });

  it("returns null on PreloadNotFoundError even when no fields are requested", async () => {
    class TaskType extends BaseType<string, { title: string }, unknown> {
      readonly __typename = "Task";

      protected async $preload(): Promise<{ title: string }> {
        throw new PreloadNotFoundError(`Missing ${this.$props}`);
      }
    }

    const executor = new Executor();
    const result = await executor.load(constructResolver(TaskType, "missing-id", {}), {});

    expect(result).toBeNull();
  });

  it("does not invoke field resolvers when eager $preload throws a system error", async () => {
    const systemError = new Error("Database unavailable");
    const idSpy = vi.fn((id: string) => id);

    class TaskType extends BaseType<string, { title: string }, unknown> {
      protected $preload(): { title: string } {
        throw systemError;
      }
      id() {
        return idSpy(this.$props);
      }
    }

    const executor = createExecutor({ onError: "null" });
    await expect(
      executor.load(constructResolver(TaskType, "task-id", {}), { fields: ["id"] }),
    ).rejects.toBe(systemError);
    expect(idSpy).not.toHaveBeenCalled();
  });

  it("does not call $preload when afterCreate middleware short-circuits or throws", async () => {
    const loadSpy = vi.fn().mockResolvedValue({ title: "Loaded Task" });

    class TaskType extends BaseType<string, { title: string }, unknown> {
      protected $preload() {
        return loadSpy(this.$props);
      }
      id() {
        return this.$props;
      }
    }

    const nullExecutor = createExecutor({
      middleware: [{ afterCreate: async () => null }],
    });
    expect(
      await nullExecutor.load(constructResolver(TaskType, "task-id", {}), { fields: ["id"] }),
    ).toBeNull();
    expect(loadSpy).not.toHaveBeenCalled();

    const deniedError = new Error("Denied");
    const throwExecutor = createExecutor({
      middleware: [
        {
          afterCreate: async () => {
            throw deniedError;
          },
        },
      ],
    });
    await expect(
      throwExecutor.load(constructResolver(TaskType, "task-id", {}), { fields: ["id"] }),
    ).rejects.toBe(deniedError);
    expect(loadSpy).not.toHaveBeenCalled();
  });

  it("calls inherited $preload when declared on a parent class", async () => {
    const loadSpy = vi.fn().mockResolvedValue({ title: "Inherited" });

    abstract class EntityType extends BaseType<string, { title: string }, unknown> {
      protected $preload() {
        return loadSpy(this.$props);
      }
    }

    class ConcreteTaskType extends EntityType {
      id() {
        return this.$props;
      }
    }

    const executor = new Executor();
    const result = await executor.load(constructResolver(ConcreteTaskType, "task-id", {}), {
      fields: ["id"],
    });

    expect(result).toEqual({ id: "task-id" });
    expect(loadSpy).toHaveBeenCalledTimes(1);
  });

  it("returns null for nested resolver when eager $preload throws PreloadNotFoundError on id-only query", async () => {
    class ChildType extends BaseType<string, { name: string }, unknown> {
      protected async $preload(): Promise<{ name: string }> {
        throw new PreloadNotFoundError(`Missing child ${this.$props}`);
      }
      id() {
        return this.$props;
      }
    }

    class ParentType extends BaseType<{ id: string; childId: string }, unknown, unknown> {
      id() {
        return this.$props.id;
      }
      child() {
        return constructResolver(ChildType, this.$props.childId, this.$ctx);
      }
    }

    const executor = new Executor();
    const result = await executor.load(
      constructResolver(ParentType, { id: "p1", childId: "missing" }, {}),
      {
        fields: ["id"],
        populate: {
          child: { fields: ["id"] },
        },
      },
    );

    expect(result).toEqual({ id: "p1", child: null });
  });

  it("caches $preload result across multiple field accesses", async () => {
    let loadCount = 0;

    class TaskType extends BaseType<
      string,
      { id: string; name: string; estimate: number },
      unknown
    > {
      protected $preload() {
        loadCount++;
        return Promise.resolve({ id: "1", name: "Test", estimate: 100 });
      }
      async id() {
        return (await this.$data).id;
      }
      async name() {
        return (await this.$data).name;
      }
      async estimate() {
        return (await this.$data).estimate;
      }
    }

    const executor = new Executor();
    const instance = constructResolver(TaskType, "task-id", {});
    const result = await executor.load(instance, {
      fields: ["id", "name", "estimate"],
    });

    expect(result).toEqual({ id: "1", name: "Test", estimate: 100 });
    expect(loadCount).toBe(1);
  });

  it("static load() works correctly", async () => {
    class SimpleType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
    }

    const result = await SimpleType.load({ id: "123" }, { fields: ["id"] }, {});

    expect(result).toEqual({ id: "123" });
  });

  it("static loadMany() works correctly", async () => {
    class SimpleType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
    }

    const result = await SimpleType.loadMany([{ id: "1" }, { id: "2" }], { fields: ["id"] }, {});

    expect(result).toEqual([{ id: "1" }, { id: "2" }]);
  });
});

describe("Complex nested resolution", () => {
  it("resolves deeply nested types (3+ levels)", async () => {
    class Level3Type extends BaseType<{ name: string }, { name: string }, unknown> {
      name() {
        return this.$props.name;
      }
    }

    class Level2Type extends BaseType<
      { id: string; level3: { name: string } },
      { id: string; level3: { name: string } },
      unknown
    > {
      id() {
        return this.$props.id;
      }
      level3() {
        return constructResolver(Level3Type, this.$props.level3, this.$ctx);
      }
    }

    class Level1Type extends BaseType<
      { id: string; level2: { id: string; level3: { name: string } } },
      { id: string; level2: { id: string; level3: { name: string } } },
      unknown
    > {
      id() {
        return this.$props.id;
      }
      level2() {
        return constructResolver(Level2Type, this.$props.level2, this.$ctx);
      }
    }

    const executor = new Executor();
    const instance = constructResolver(
      Level1Type,
      {
        id: "l1",
        level2: {
          id: "l2",
          level3: { name: "deep" },
        },
      },
      {},
    );
    const result = await executor.load(instance, {
      fields: ["id"],
      populate: {
        level2: {
          fields: ["id"],
          populate: {
            level3: {
              fields: ["name"],
            },
          },
        },
      },
    });

    expect(result).toEqual({
      id: "l1",
      level2: {
        id: "l2",
        level3: { name: "deep" },
      },
    });
  });

  it("resolves arrays at multiple levels", async () => {
    class ImageType extends BaseType<{ url: string }, { url: string }, unknown> {
      url() {
        return this.$props.url;
      }
    }

    class SubtaskType extends BaseType<
      { id: string; images: { url: string }[] },
      { id: string; images: { url: string }[] },
      unknown
    > {
      id() {
        return this.$props.id;
      }
      images() {
        return this.$props.images.map((img) => constructResolver(ImageType, img, this.$ctx));
      }
    }

    class TaskType extends BaseType<
      { id: string; subtasks: { id: string; images: { url: string }[] }[] },
      { id: string; subtasks: { id: string; images: { url: string }[] }[] },
      unknown
    > {
      id() {
        return this.$props.id;
      }
      subtasks() {
        return this.$props.subtasks.map((v) => constructResolver(SubtaskType, v, this.$ctx));
      }
    }

    const executor = new Executor();
    const instance = constructResolver(
      TaskType,
      {
        id: "p1",
        subtasks: [
          { id: "v1", images: [{ url: "img1.jpg" }, { url: "img2.jpg" }] },
          { id: "v2", images: [{ url: "img3.jpg" }] },
        ],
      },
      {},
    );
    const result = await executor.load(instance, {
      fields: ["id"],
      populate: {
        subtasks: {
          fields: ["id"],
          populate: {
            images: {
              fields: ["url"],
            },
          },
        },
      },
    });

    expect(result).toEqual({
      id: "p1",
      subtasks: [
        { id: "v1", images: [{ url: "img1.jpg" }, { url: "img2.jpg" }] },
        { id: "v2", images: [{ url: "img3.jpg" }] },
      ],
    });
  });
});

describe("Selective field resolution", () => {
  it("resolves only requested fields", async () => {
    const idSpy = vi.fn().mockReturnValue("1");
    const nameSpy = vi.fn().mockReturnValue("Test");
    const estimateSpy = vi.fn().mockReturnValue(100);

    class TaskType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
      id() {
        return idSpy();
      }
      name() {
        return nameSpy();
      }
      estimate() {
        return estimateSpy();
      }
    }

    const executor = new Executor();
    const instance = constructResolver(TaskType, {}, {});
    const result = await executor.load(instance, {
      fields: ["id", "name"],
    });

    expect(result).toEqual({ id: "1", name: "Test" });
    expect(idSpy).toHaveBeenCalled();
    expect(nameSpy).toHaveBeenCalled();
    expect(estimateSpy).not.toHaveBeenCalled(); // estimate was not requested
  });
});

describe("Alias support with nested types", () => {
  it("resolves nested types with aliases", async () => {
    class SubtaskType extends BaseType<
      { id: string; code: string },
      { id: string; code: string },
      unknown
    > {
      id() {
        return this.$props.id;
      }
      code() {
        return this.$props.code;
      }
    }

    class TaskType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
      subtasks(args?: { first?: number }) {
        const count = args?.first || 2;
        return Array.from({ length: count }, (_, i) =>
          constructResolver(SubtaskType, { id: `v${i + 1}`, code: `CODE-${i + 1}` }, this.$ctx),
        );
      }
    }

    const executor = new Executor();
    const instance = constructResolver(TaskType, { id: "p1" }, {});
    const result = await executor.load(instance, {
      fields: ["id"],
      populate: {
        topSubtask: {
          fieldName: "subtasks",
          args: { first: 1 },
          fields: ["code"],
        },
      },
    });

    expect(result.id).toBe("p1");
    expect(result.topSubtask).toHaveLength(1);
    expect(result.topSubtask[0]).toEqual({ code: "CODE-1" });
  });

  it("handles multiple aliases for same field with different args and fields", async () => {
    class SubtaskType extends BaseType<
      { id: string; code: string; estimate: number },
      { id: string; code: string; estimate: number },
      unknown
    > {
      id() {
        return this.$props.id;
      }
      code() {
        return this.$props.code;
      }
      estimate() {
        return this.$props.estimate;
      }
    }

    class TaskType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
      subtasks(args?: { first?: number }) {
        const count = args?.first || 10;
        return Array.from({ length: count }, (_, i) =>
          constructResolver(
            SubtaskType,
            { id: `v${i + 1}`, code: `CODE-${i + 1}`, estimate: (i + 1) * 100 },
            this.$ctx,
          ),
        );
      }
    }

    const executor = new Executor();
    const instance = constructResolver(TaskType, {}, {});
    const result = await executor.load(instance, {
      populate: {
        // First alias: get 2 subtasks, only code
        preview: {
          fieldName: "subtasks",
          args: { first: 2 },
          fields: ["code"],
        },
        // Second alias: get 5 subtasks, code and estimate
        detailed: {
          fieldName: "subtasks",
          args: { first: 5 },
          fields: ["code", "estimate"],
        },
      },
    });

    expect(result.preview).toHaveLength(2);
    expect(result.preview[0]).toEqual({ code: "CODE-1" });
    expect(result.preview[0]).not.toHaveProperty("estimate");

    expect(result.detailed).toHaveLength(5);
    expect(result.detailed[0]).toEqual({ code: "CODE-1", estimate: 100 });
  });
});

describe("load() and loadMany() functions", () => {
  it("load() works with instance", async () => {
    class SimpleType extends BaseType<{ id: string }, { id: string }, { test: boolean }> {
      id() {
        return this.$props.id;
      }
      hasContext() {
        return this.$ctx.test;
      }
    }

    const instance = constructResolver(SimpleType, { id: "123" }, { test: true });
    const result = await load(instance, { fields: ["id", "hasContext"] });

    expect(result).toEqual({ id: "123", hasContext: true });
  });

  it("loadMany() works with instances", async () => {
    class SimpleType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
    }

    const instances = [
      constructResolver(SimpleType, { id: "1" }, {}),
      constructResolver(SimpleType, { id: "2" }, {}),
    ];
    const result = await loadMany(instances, { fields: ["id"] });

    expect(result).toEqual([{ id: "1" }, { id: "2" }]);
  });
});

describe("ResolverError", () => {
  it("contains field and type information", () => {
    const originalError = new Error("Original error");
    const error = new ResolverError("Test error", {
      field: "testField",
      type: "TestType",
      cause: originalError,
    });

    expect(error.message).toBe("Test error");
    expect(error.field).toBe("testField");
    expect(error.type).toBe("TestType");
    expect(error.originalError).toBe(originalError);
    expect(error.name).toBe("ResolverError");
  });
});

describe("resolve() - universal resolver", () => {
  it("resolves BaseType instance", async () => {
    class ProjectType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
      name() {
        return "Project Name";
      }
    }

    const instance = constructResolver(ProjectType, { id: "s1" }, {});
    const result = await resolve(instance, { fields: ["id", "name"] });

    expect(result).toEqual({ id: "s1", name: "Project Name" });
  });

  it("resolves array of BaseType instances", async () => {
    class ItemType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
    }

    const instances = [
      constructResolver(ItemType, { id: "1" }, {}),
      constructResolver(ItemType, { id: "2" }, {}),
    ];
    const result = await resolve(instances, { fields: ["id"] });

    expect(result).toEqual([{ id: "1" }, { id: "2" }]);
  });

  it("preserves the concrete type of a plain federation reference under a field alias", async () => {
    class Task extends BaseType<Record<string, never>, unknown, unknown> {
      featuredMedia() {
        return { __typename: "MediaImage", id: "image-1", privateField: "not selected" };
      }
    }
    const executor = new Executor();
    const getRegistry = createResolverRegistry<unknown>()({ task: Task });
    const instance = await getRegistry({}).task({});
    const result = await executor.load(instance, {
      populate: { cover: { fieldName: "featuredMedia", fields: ["id"] } },
    });
    expect(result).toEqual({ cover: { __typename: "MediaImage", id: "image-1" } });
  });

  it("resolves plain object with scalar fields", async () => {
    const obj = { success: true, message: "Created" };
    const result = await resolve(obj, { fields: ["success", "message"] });

    expect(result).toEqual({ success: true, message: "Created" });
  });

  it("preserves an object returned by a @Raw resolver method", async () => {
    class RichTextType extends BaseType<{
      description: { text: string; html: string; json: unknown };
    }> {
      @Raw()
      description() {
        return this.$props.description;
      }
    }

    const description = {
      text: "Description",
      html: "<p>Description</p>",
      json: { blocks: [{ type: "paragraph", data: { text: "Description" } }] },
    };
    const result = await RichTextType.load(
      { description },
      { populate: { description: { fields: ["text"] } } },
      {},
    );

    expect(result).toEqual({ description });
  });

  it("resolves plain object with nested BaseType", async () => {
    class ProjectType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
      name() {
        return "My Project";
      }
    }

    const obj = {
      project: constructResolver(ProjectType, { id: "s1" }, {}),
      success: true,
    };

    const result = await resolve(obj, {
      fields: ["success"],
      populate: {
        project: { fields: ["id", "name"] },
      },
    });

    expect(result).toEqual({
      project: { id: "s1", name: "My Project" },
      success: true,
    });
  });

  it("resolves plain object with array of BaseType", async () => {
    class TaskType extends BaseType<
      { id: string; code: string },
      { id: string; code: string },
      unknown
    > {
      id() {
        return this.$props.id;
      }
      code() {
        return this.$props.code;
      }
    }

    const obj = {
      tasks: [
        constructResolver(TaskType, { id: "p1", code: "CODE-1" }, {}),
        constructResolver(TaskType, { id: "p2", code: "CODE-2" }, {}),
      ],
      total: 2,
    };

    const result = await resolve(obj, {
      fields: ["total"],
      populate: {
        tasks: { fields: ["id", "code"] },
      },
    });

    expect(result).toEqual({
      tasks: [
        { id: "p1", code: "CODE-1" },
        { id: "p2", code: "CODE-2" },
      ],
      total: 2,
    });
  });

  it("resolves deeply nested plain objects", async () => {
    class UserType extends BaseType<{ id: string }, { id: string }, unknown> {
      id() {
        return this.$props.id;
      }
      email() {
        return "user@example.com";
      }
    }

    const obj = {
      data: {
        user: constructResolver(UserType, { id: "u1" }, {}),
        metadata: { count: 1 },
      },
      success: true,
    };

    const result = await resolve(obj, {
      fields: ["success"],
      populate: {
        data: {
          fields: ["metadata"],
          populate: {
            user: { fields: ["id", "email"] },
            metadata: { fields: ["count"] },
          },
        },
      },
    });

    expect(result).toEqual({
      data: {
        user: { id: "u1", email: "user@example.com" },
        metadata: { count: 1 },
      },
      success: true,
    });
  });

  it("returns scalar values as-is", async () => {
    expect(await resolve("hello", undefined)).toBe("hello");
    expect(await resolve(42, undefined)).toBe(42);
    expect(await resolve(true, undefined)).toBe(true);
    expect(await resolve(null, undefined)).toBe(null);
  });

  it("returns Date as-is (not treated as plain object)", async () => {
    const date = new Date("2024-01-01");
    const result = await resolve(date, undefined);
    expect(result).toBe(date);
  });

  it("returns empty object when no fields specified in query", async () => {
    const obj = { a: 1, b: 2 };
    const result = await resolve(obj, {});
    expect(result).toEqual({});
  });
});
