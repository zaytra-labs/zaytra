import { createRequire } from "node:module";
import type { GraphQLResolveInfo } from "graphql";
import { describe, expect, it } from "vitest";
import { BaseType } from "./baseType.js";
import { ApolloQuery } from "./decorators/ApolloQuery.js";
import { Executor } from "./executor.js";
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

function apolloRootValue(Type: ReturnType<typeof ApolloQuery>): Record<string, unknown> {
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
      rootValue: apolloRootValue(ApolloQuery(QueryType)),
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
      rootValue: apolloRootValue(ApolloQuery(QueryType)),
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      payload: { payloadTitle: "Payload" },
    });
  });
});
