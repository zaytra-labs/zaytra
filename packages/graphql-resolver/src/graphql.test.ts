import { createRequire } from "node:module";
import type { GraphQLResolveInfo } from "graphql";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Raw } from "./decorators/Raw.js";
import { ZodResolver } from "./decorators/ValidateInput.js";
import { TypePolicy, createAuthorizationMiddleware } from "./middleware/authorization/index.js";
import { BaseType } from "./baseType.js";
import { ApolloMutation, ApolloQuery } from "./decorators/ApolloQuery.js";
import { Executor } from "./executor.js";
import { PreloadNotFoundError } from "./preloadFailure.js";
import { createResolverRegistry } from "./registry.js";
import { executeGraphql, parseGraphqlInfo } from "./utils/graphqlArgsParser.js";

const require = createRequire(import.meta.url);
const GraphQL = require("graphql") as typeof import("graphql");

type TestContext = {
  task?: TaskType;
};

interface TestRegistry {
  task(value: Record<string, never>): Promise<TaskType>;
  subtask(value: { id: string }): Promise<SubtaskType>;
}

class SubtaskType extends BaseType<{ id: string }, { id: string }, TestContext, TestRegistry> {
  id() {
    return this.$props.id;
  }
}

class TaskType extends BaseType<
  Record<string, never>,
  Record<string, never>,
  TestContext,
  TestRegistry
> {
  title() {
    return "Task";
  }

  async subtasks(args?: { first?: number }) {
    return Promise.all(
      Array.from({ length: args?.first ?? 0 }, (_, index) =>
        this.resolvers.subtask({ id: `subtask-${index + 1}` }),
      ),
    );
  }
}

const getTestRegistry = createResolverRegistry<TestContext>()({
  task: TaskType,
  subtask: SubtaskType,
});

function apolloRootValue(Type: object): Record<string, unknown> {
  const resolvers = Type as unknown as Record<
    string,
    (parent: unknown, args: unknown, context: unknown, info: GraphQLResolveInfo) => unknown
  >;

  return new Proxy(
    {},
    {
      get(_target, fieldName: string) {
        return (args: unknown, context: unknown, info: GraphQLResolveInfo) =>
          resolvers[fieldName](undefined, args, context, info);
      },
    },
  );
}

describe("GraphQL alias integration", () => {
  it("keeps alias resolution in Executor independent from GraphQL", async () => {
    const context: TestContext = {};
    const task = await getTestRegistry(context).task({});
    const executor = new Executor<TestContext>();

    const result = (await executor.load(task, {
      populate: {
        taskTitle: { fieldName: "title" },
        preview: {
          fieldName: "subtasks",
          args: { first: 1 },
          populate: {
            subtaskId: { fieldName: "id" },
          },
        },
      },
    })) as unknown as Record<string, unknown>;

    expect(result).toEqual({
      taskTitle: "Task",
      preview: [{ subtaskId: "subtask-1" }],
    });
    expect(result).not.toHaveProperty("title");
    expect(result).not.toHaveProperty("subtasks");
    expect(result.preview).toEqual([{ subtaskId: "subtask-1" }]);
    expect((result.preview as Array<Record<string, unknown>>)[0]).not.toHaveProperty("id");
  });

  it("resolves aliases on plain objects without adding GraphQL dispatchers", async () => {
    const executor = new Executor();
    const result = (await executor.resolve(
      { title: "Payload" },
      {
        populate: {
          payloadTitle: { fieldName: "title" },
        },
      },
    )) as Record<string, unknown>;

    expect(result).toEqual({ payloadTitle: "Payload" });
    expect(result).not.toHaveProperty("title");
  });

  it("keeps BaseType.load results independent from GraphQL", async () => {
    class StandaloneType extends BaseType<Record<string, never>> {
      static executor = new Executor();

      title() {
        return "Standalone";
      }
    }

    const result = (await StandaloneType.load(
      {},
      {
        populate: {
          standaloneTitle: { fieldName: "title" },
        },
      },
      undefined,
    )) as unknown as Record<string, unknown>;

    expect(result).toEqual({ standaloneTitle: "Standalone" });
    expect(result).not.toHaveProperty("title");
  });

  it("adapts a raw Executor result only at the explicit GraphQL boundary", async () => {
    const schema = GraphQL.buildSchema(`
      type Query {
        task: Task!
      }

      type Task {
        title: String!
        subtasks(first: Int): [TaskSubtask!]!
      }

      type TaskSubtask {
        id: ID!
      }
    `);
    const context: TestContext = {};
    context.task = await getTestRegistry(context).task({});
    const executor = new Executor<TestContext>();

    const result = await GraphQL.graphql({
      schema,
      source: `
        query {
          task {
            taskTitle: title
            preview: subtasks(first: 1) { subtaskId: id }
            detailed: subtasks(first: 2) { id }
          }
        }
      `,
      rootValue: {
        task: (_args: unknown, _context: unknown, info: GraphQLResolveInfo) =>
          executeGraphql(info, (query) => executor.load(context.task!, query)),
      },
      contextValue: context,
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      task: {
        taskTitle: "Task",
        preview: [{ subtaskId: "subtask-1" }],
        detailed: [{ id: "subtask-1" }, { id: "subtask-2" }],
      },
    });
  });

  it("keeps different args isolated across aliases through BaseType.load", async () => {
    const schema = GraphQL.buildSchema(`
      type Query {
        payload: Payload!
      }

      type Payload {
        task: Task!
      }

      type Task {
        subtasks(first: Int): [TaskSubtask!]!
      }

      type TaskSubtask {
        id: ID!
      }
    `);

    class BranchTaskType extends BaseType<Record<string, never>> {
      static executor = new Executor();

      subtasks(args?: { first?: number }) {
        return Array.from({ length: args?.first ?? 0 }, (_, index) => ({
          id: `subtask-${index + 1}`,
        }));
      }
    }

    const result = await GraphQL.graphql({
      schema,
      source: `
        query {
          payload {
            short: task {
              items: subtasks(first: 1) { id }
            }
            long: task {
              items: subtasks(first: 2) { id }
            }
          }
        }
      `,
      rootValue: {
        payload: async (_args: unknown, _context: unknown, info: GraphQLResolveInfo) => ({
          task: await BranchTaskType.load({}, parseGraphqlInfo(info, "task"), undefined),
        }),
      },
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      payload: {
        short: {
          items: [{ id: "subtask-1" }],
        },
        long: {
          items: [{ id: "subtask-1" }, { id: "subtask-2" }],
        },
      },
    });
  });

  it("resolves scalar and repeated relation aliases through GraphQL's default field resolver", async () => {
    const schema = GraphQL.buildSchema(`
      type Query {
        task: Task!
      }

      type Task {
        title: String!
        subtasks(first: Int): [TaskSubtask!]!
      }

      type TaskSubtask {
        id: ID!
      }
    `);
    const context: TestContext = {};
    context.task = await getTestRegistry(context).task({});

    class QueryType extends BaseType<Record<string, never>, Record<string, never>, TestContext> {
      static executor = new Executor<TestContext>();

      task() {
        return this.$ctx.task;
      }
    }

    const result = await GraphQL.graphql({
      schema,
      source: `
        query {
          task {
            taskTitle: title
            preview: subtasks(first: 1) { subtaskId: id }
            detailed: subtasks(first: 2) { id }
          }
        }
      `,
      rootValue: apolloRootValue(ApolloQuery(QueryType, "task")),
      contextValue: context,
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      task: {
        taskTitle: "Task",
        preview: [{ subtaskId: "subtask-1" }],
        detailed: [{ id: "subtask-1" }, { id: "subtask-2" }],
      },
    });
  });

  it("resolves aliases from plain payload objects", async () => {
    const schema = GraphQL.buildSchema(`
      type Query {
        payload: Payload!
      }

      type Payload {
        title: String!
      }
    `);
    const executor = new Executor();

    class QueryType extends BaseType<Record<string, never>, Record<string, never>, unknown> {
      static executor = executor;

      payload() {
        return { title: "Payload" };
      }
    }

    const result = await GraphQL.graphql({
      schema,
      source: `{ payload { payloadTitle: title } }`,
      rootValue: apolloRootValue(ApolloQuery(QueryType, "payload")),
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      payload: { payloadTitle: "Payload" },
    });
  });

  it.each([
    ["query", ApolloQuery],
    ["mutation", ApolloMutation],
  ] as const)(
    "skips root preload and preloads the returned object for %s",
    async (operation, decorate) => {
      const schema = GraphQL.buildSchema(`
        type Query { task: Task! }
        type Mutation { task: Task! }
        type Task { id: ID! }
      `);
      const rootPreload = vi.fn(() => ({}));
      const taskPreload = vi.fn(() => ({}));

      class Task extends BaseType<string, object> {
        protected $preload() {
          return taskPreload();
        }

        id() {
          return this.$props;
        }
      }

      const getRegistry = createResolverRegistry<object>()({ task: Task });

      class Root extends BaseType<object, object, object> {
        static executor = new Executor();

        protected $preload() {
          return rootPreload();
        }

        task() {
          return getRegistry(this.$ctx).task("task-1");
        }
      }

      const decorated = decorate(Root, "task");
      expect(Object.keys(decorated)).toEqual(["task"]);
      expect("$preload" in decorated).toBe(false);

      const result = await GraphQL.graphql({
        schema,
        source: `${operation} { task { id } }`,
        rootValue: apolloRootValue(decorated),
        contextValue: {},
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({ task: { id: "task-1" } });
      expect(rootPreload).not.toHaveBeenCalled();
      expect(taskPreload).toHaveBeenCalledTimes(1);
    },
  );
});

describe("GraphQL field errors", () => {
  it("uses the aliased path and list index, respects non-null and hides storage errors", async () => {
    class Entry extends BaseType<number, number, TestContext> {
      value() {
        if (this.$props === 1) {
          throw new Error("private storage details");
        }
        return this.$props;
      }
    }
    const registry = createResolverRegistry<TestContext>()({ entry: Entry })({});
    const entries = await Promise.all([0, 1, 2].map((n) => registry.entry(n)));
    const executor = new Executor<TestContext>({ graphqlFieldErrors: true });
    const result = await GraphQL.graphql({
      schema: GraphQL.buildSchema("type Query { entries: [Entry]! } type Entry { value: Int! }"),
      source: "{ list: entries { number: value } }",
      rootValue: {
        entries: (_args: unknown, _ctx: unknown, info: GraphQLResolveInfo) =>
          executeGraphql(info, (query) => executor.loadMany(entries, query)),
      },
    });
    expect(result.data).toEqual({ list: [{ number: 0 }, null, { number: 2 }] });
    expect(result.errors).toMatchObject([
      {
        message: "Unable to resolve field",
        path: ["list", 1, "number"],
        extensions: { code: "INTERNAL_SERVER_ERROR" },
      },
    ]);
    await expect(executor.load(entries[1]!, { fields: ["value"] })).rejects.toThrow();
  });
});

describe("Preload failures on a root field", () => {
  const load = async (failure: Error) => {
    const read = vi.fn(async () => {
      throw failure;
    });
    class Entity extends BaseType<string, { title: string }, TestContext> {
      protected $preload(): Promise<{ title: string }> {
        return read();
      }
      title() {
        return this.$get("title");
      }
      label() {
        return this.$get("title");
      }
    }
    const entity = await createResolverRegistry<TestContext>()({ entity: Entity })({}).entity("id");
    const executor = new Executor<TestContext>({ graphqlFieldErrors: true });
    const resolve = (_args: unknown, _ctx: unknown, info: GraphQLResolveInfo) =>
      executeGraphql(info, (query) => executor.load(entity, query));
    const run = (source: string) =>
      GraphQL.graphql({
        schema: GraphQL.buildSchema(
          "type Entity { title: String! label: String! } type Query { required: Entity! optional: Entity }",
        ),
        source,
        rootValue: { required: resolve, optional: resolve },
      });
    return { read, run };
  };

  it("SC-fdab: a missing entity is read once and never satisfies a non-null field", async () => {
    const required = await load(new PreloadNotFoundError("Entity not found"));
    const result = await required.run("{ required { title label } }");
    expect(result.data).toBeNull();
    expect(result.errors).toMatchObject([{ path: ["required"] }]);
    expect(required.read).toHaveBeenCalledTimes(1);

    const optional = await load(new PreloadNotFoundError("Entity not found"));
    expect(await optional.run("{ optional { title label } }")).toEqual({
      data: { optional: null },
    });
    expect(optional.read).toHaveBeenCalledTimes(1);
  });

  it("SC-cd6a: an infrastructure failure of the query layer is an error, not an empty result", async () => {
    for (const field of ["required", "optional"]) {
      const { run } = await load(new Error("Database unavailable"));
      const result = await run(`{ ${field} { title } }`);
      expect(result.data?.[field] ?? null).toBeNull();
      expect(result.errors).toHaveLength(1);
      expect(result.errors).toMatchObject([{ path: [field] }]);
    }
  });
});

describe("Preload failure of a nested object", () => {
  it("SC-cd6b: only the field of the nested object fails, a missing one is null", async () => {
    class Child extends BaseType<Error, { title: string }, TestContext> {
      protected $preload(): Promise<{ title: string }> {
        return Promise.reject(this.$props);
      }
      title() {
        return this.$get("title");
      }
    }
    const registry = createResolverRegistry<TestContext>()({ child: Child })({});
    class Parent extends BaseType<string, { name: string }, TestContext> {
      protected $preload() {
        return { name: "Parent" };
      }
      name() {
        return this.$get("name");
      }
      failed() {
        return registry.child(new Error("Database unavailable"));
      }
      missing() {
        return registry.child(new PreloadNotFoundError("Child not found"));
      }
    }
    const parent = await createResolverRegistry<TestContext>()({ parent: Parent })({}).parent("id");
    const executor = new Executor<TestContext>({ graphqlFieldErrors: true });
    const result = await GraphQL.graphql({
      schema: GraphQL.buildSchema(
        "type Child { title: String! } type Parent { name: String! failed: Child missing: Child } type Query { parent: Parent }",
      ),
      source: "{ parent { name failed { title } missing { title } } }",
      rootValue: {
        parent: (_args: unknown, _ctx: unknown, info: GraphQLResolveInfo) =>
          executeGraphql(info, (query) => executor.load(parent, query)),
      },
    });
    expect(result.data).toEqual({ parent: { name: "Parent", failed: null, missing: null } });
    expect(result.errors).toMatchObject([
      { path: ["parent", "failed"], extensions: { code: "INTERNAL_SERVER_ERROR" } },
    ]);
  });
});

describe("Explicit Apollo root ownership", () => {
  it.each(["throw", "null"] as const)(
    "SC-gq32: checks the owner policy before raw and nested methods on %s denial",
    async (onDeny) => {
      const authorize = vi.fn(async () => false);
      const protectedCall = vi.fn();
      class Restricted extends BaseType<object> {
        static executor = new Executor({ middleware: [createAuthorizationMiddleware()] });
        authProvider = { authorize };
        @Raw()
        rawData() {
          return protectedCall();
        }
        items() {
          return protectedCall();
        }
        helper() {
          return "internal";
        }
      }
      TypePolicy({
        resource: "project.profile",
        action: "read",
        domain: "project:p",
        organizationId: "org",
        subject: "user",
        onDeny,
      })(Restricted);
      class Public extends BaseType<object> {
        static executor = new Executor();
        message() {
          return "ok";
        }
      }
      const fields = ApolloQuery(Restricted, "rawData", "items");
      expect(fields).not.toHaveProperty("helper");
      expect(() => ApolloQuery(Restricted, "items", "items")).toThrow(/duplicate/);
      const result = await GraphQL.graphql({
        schema: GraphQL.buildSchema(
          "scalar JSON type Item { id: ID! } type Query { rawData: JSON items: [Item!] message: String! }",
        ),
        source:
          "{ raw: rawData ...RestrictedFields message } fragment RestrictedFields on Query { list: items { id } }",
        rootValue: apolloRootValue({ ...fields, ...ApolloQuery(Public, "message") }),
        contextValue: {},
      });
      expect(result.data).toEqual({ raw: null, list: null, message: "ok" });
      expect((result.errors ?? []).map((error) => error.path?.[0]).sort()).toEqual(
        onDeny === "throw" ? ["list", "raw"] : [],
      );
      expect(authorize).toHaveBeenCalledTimes(2);
      expect(protectedCall).not.toHaveBeenCalled();
    },
  );

  it("preserves opaque scalars, aliases, lists and the selection inside fragments", async () => {
    const context: TestContext = {};
    context.task = await getTestRegistry(context).task({});
    const json = { nested: [{ value: 42, flags: [true, false] }] };
    class Root extends BaseType<object, object, TestContext> {
      static executor = new Executor<TestContext>();
      @Raw()
      document() {
        return { json };
      }
      tasks() {
        return [this.$ctx.task];
      }
    }
    const result = await GraphQL.graphql({
      schema: GraphQL.buildSchema(
        "scalar JSON type Document { json: JSON! } type Task { title: String! } type Query { document: Document! tasks: [Task!]! }",
      ),
      source:
        "{ document { meta: json } tasks { ...Fields } } fragment Fields on Task { label: title }",
      rootValue: apolloRootValue(ApolloQuery(Root, "document", "tasks")),
      contextValue: context,
    });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ document: { meta: json }, tasks: [{ label: "Task" }] });
  });

  it("SC-gq33: executes each valid mutation exactly once in document order and keeps Zod user errors", async () => {
    const calls: string[] = [];
    class Mutations extends BaseType<object> {
      static executor = new Executor();
      @ZodResolver(z.object({ name: z.string().trim().min(1) }))
      async add({ input }: { input: { name: string } }) {
        calls.push("start " + input.name);
        await Promise.resolve();
        calls.push("end " + input.name);
        return { userErrors: [] };
      }
      count() {
        return calls.length;
      }
      helper() {
        return "internal";
      }
    }
    const fields = ApolloMutation(Mutations, "add", "count");
    expect(fields).not.toHaveProperty("helper");
    const result = await GraphQL.graphql({
      schema: GraphQL.buildSchema(`
        type Query { ping: String }
        input Input { name: String! }
        type Issue { field: [String!] }
        type Payload { userErrors: [Issue!]! }
        type Mutation { add(input: Input!): Payload! count: Int! }
      `),
      source: `mutation {
        a: add(input: { name: " first " }) { userErrors { field } }
        count
        bad: add(input: { name: "" }) { userErrors { field } }
        b: add(input: { name: "second" }) { userErrors { field } }
      }`,
      rootValue: apolloRootValue(fields),
      contextValue: {},
    });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      a: { userErrors: [] },
      count: 2,
      bad: { userErrors: [{ field: ["name"] }] },
      b: { userErrors: [] },
    });
    expect(calls).toEqual(["start first", "end first", "start second", "end second"]);
  });
});
