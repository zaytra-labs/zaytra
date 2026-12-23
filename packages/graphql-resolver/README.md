# Type Resolver

A GraphQL-like data resolution system using TypeScript classes. Resolves only requested fields,
supports aliases, nested types, and parallel execution.

## Features

- **Selective resolution** — only requested fields are resolved (like GraphQL)
- **Aliases** — same field can be requested multiple times with different arguments
- **Nested types** — automatic recursive resolution via `static fields`
- **Type-safe** — full TypeScript support with inferred types

## Installation

```bash
yarn add @zaytra/graphql-resolver
```

## Quick Start

```ts
import { BaseType } from "@zaytra/graphql-resolver";

// 1. Define a type class
class TaskType extends BaseType<{ id: string; title: string; estimate: number }> {
  id() {
    return this.value.id;
  }
  title() {
    return this.value.title;
  }
  estimate() {
    return this.value.estimate;
  }
}

// 2. Resolve only requested fields
const result = await TaskType.load(
  task,
  {
    fields: ["id", "title"],
  },
  ctx,
);
// => { id: "p1", title: "Ingest" }
// Note: estimate() was NOT called
```

## Resolver Registry

Use `createResolverRegistry()` to define request-scoped resolver factories without service-local
state or manual context forwarding. Resolver classes use regular static imports:

```ts
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import { SectionResolver } from "./SectionResolver.js";
import { TaskResolver } from "./TaskResolver.js";
import { AssigneeResolver } from "./AssigneeResolver.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  task: TaskResolver,
  section: SectionResolver,
  assignee: AssigneeResolver,
});
```

`BaseType` already contains `this.resolvers`. The service base class only supplies its registry
type, without importing the registry at runtime:

```ts
import { BaseType } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";
import type { WorkspaceResolverRegistry } from "./ResolverRegistry.js";

export abstract class WorkspaceType<TProps, TData = TProps> extends BaseType<
  TProps,
  TData,
  ServiceContext,
  WorkspaceResolverRegistry
> {}
```

Bind that base class to the registry explicitly at the composition boundary:

```ts
import { bindResolverRegistry } from "@zaytra/graphql-resolver";
import { WorkspaceType } from "../../../resolvers/admin/WorkspaceType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";

bindResolverRegistry(WorkspaceType, getResolverRegistry);
```

The binding is a regular inherited static property. It does not use a `WeakMap` and does not depend
on the registry module being loaded as an incidental side effect.

Create related resolvers only through the registry:

```ts
export class TaskResolver extends WorkspaceType<string, Task> {
  async assignee() {
    const assigneeId = await this.$get("assigneeId");
    return assigneeId ? this.resolvers.assignee(assigneeId) : null;
  }
}
```

The accessor creates an explicit registry facade bound to the supplied request context:

```ts
const first = getResolverRegistry(ctx);
const second = getResolverRegistry(ctx);

first === second; // false; each composition boundary owns its facade
await first.task(taskId); // new TaskResolver(taskId, ctx)
```

Resolver classes are loaded with the containing module, each composition boundary receives an
explicit frozen registry facade, and resolver instances are created for every factory call. Direct
construction without the package-private registry token throws
`Resolver instances must be created through createResolverRegistry()` at runtime.

## Core Concepts

### QueryArgs Format

The query format uses `fields` for scalar fields and `populate` for relations:

```ts
type QueryArgs = {
  fields?: string[]; // scalar fields to resolve
  populate?: {
    // relation fields with nested structure
    [fieldName: string]: QueryArgs;
  };
  args?: unknown; // arguments for resolver method
  fieldName?: string; // alias support (actual method name)
};
```

### Field Selection

```ts
// Request specific scalar fields
const result = await TaskType.load(
  task,
  {
    fields: ["id", "title"],
    // estimate not in fields - won't be resolved
  },
  ctx,
);
```

### Nested Types

Use `static fields` to define nested type relationships:

```ts
class SubtaskType extends BaseType<{ id: string; code: string }> {
  id() {
    return this.value.id;
  }
  code() {
    return this.value.code;
  }
}

class TaskType extends BaseType<{ id: string }> {
  static fields = {
    subtasks: () => SubtaskType, // subtasks resolves to SubtaskType[]
  };

  id() {
    return this.value.id;
  }

  async subtasks() {
    return [
      { id: "v1", code: "CODE-1" },
      { id: "v2", code: "CODE-2" },
    ];
  }
}

// Request nested fields using `populate`
const result = await TaskType.load(
  task,
  {
    fields: ["id"],
    populate: {
      subtasks: {
        fields: ["id", "code"],
      },
    },
  },
  ctx,
);
// => { id: "p1", subtasks: [{ id: "v1", code: "CODE-1" }, { id: "v2", code: "CODE-2" }] }
```

### Arguments

Pass arguments to resolver methods via `args`:

```ts
class TaskType extends BaseType<{ id: string }> {
  subtasks(args?: { first?: number; where?: object }) {
    const limit = args?.first ?? 10;
    return fetchSubtasks(this.value.id, { limit, where: args?.where });
  }
}

const result = await TaskType.load(
  task,
  {
    populate: {
      subtasks: {
        args: { first: 5, where: { isPublished: true } },
        fields: ["id", "code"],
      },
    },
  },
  ctx,
);
```

### Aliases

Request the same field multiple times with different arguments using `fieldName`:

```ts
const result = await TaskType.load(
  task,
  {
    populate: {
      // First alias: get 3 subtasks, only code
      preview: {
        fieldName: "subtasks", // actual method name
        args: { first: 3 },
        fields: ["code"],
      },
      // Second alias: get all subtasks with full details
      allSubtasks: {
        fieldName: "subtasks",
        args: { first: 100 },
        fields: ["id", "code", "estimate"],
      },
    },
  },
  ctx,
);

// => {
//   preview: [{ code: "CODE-1" }, { code: "CODE-2" }, { code: "CODE-3" }],
//   allSubtasks: [{ id: "v1", code: "CODE-1", estimate: 100 }, ...]
// }
```

### Deep Nesting (3+ levels)

```ts
const result = await TaskType.load(
  task,
  {
    fields: ["id"],
    populate: {
      subtasks: {
        args: { first: 10 },
        fields: ["id", "code"],
        populate: {
          capacity: {
            args: { where: { points: { _gt: 0 } } },
            fields: ["points"],
            populate: {
              team: {
                fields: ["id", "name"],
              },
            },
          },
        },
      },
    },
  },
  ctx,
);
```

## BaseType

Convenience base class with eager `$preload()` data loading:

```ts
import { BaseType, PreloadNotFoundError } from "@zaytra/graphql-resolver";

class TaskType extends BaseType<string, Task, MyContext> {
  // value = task ID
  // $data = preloaded Task entity

  // Declare to preload data from ID before field resolution
  protected async $preload(): Promise<Task> {
    const task = await this.$ctx.loaders.tasks.load(this.$props);
    if (!task) {
      throw new PreloadNotFoundError(`Task not found: ${this.$props}`);
    }
    return task;
  }

  async id() {
    return this.$get("id"); // await this.$data, then return data.id
  }

  async title() {
    const data = await this.$data;
    return data.title;
  }
}

// Load single item
const task = await TaskType.load(taskId, query, ctx);

// Load multiple items
const tasks = await TaskType.loadMany(taskIds, query, ctx);
```

`$preload()` is optional on `BaseType`, non-lazy, and non-nullable: whenever a resolver declares
`$preload()`, the executor calls it before resolving any fields and caches the result for `$data`
and `$get()`. `PreloadNotFoundError` is converted to `null` for the whole root object without
invoking field resolvers; other preload errors are rethrown unchanged and are never wrapped as field
errors.

## Integration with GraphQL

The package includes a utility to convert GraphQL queries to QueryArgs:

```ts
import { parseGraphqlInfo } from "@zaytra/graphql-resolver";

// In GraphQL resolver
const resolvers = {
  Query: {
    task: async (_, { id }, context, info) => {
      const query = parseGraphqlInfo(info);
      return TaskType.load(id, query, context);
    },
  },
  Mutation: {
    createTask: async (_, { input }, context, info) => {
      const task = await createTask(input);
      // Extract fields for nested "task" field in payload
      const query = parseGraphqlInfo(info, "task");
      return {
        task: await TaskType.load(task.id, query, context),
      };
    },
  },
};
```

**Requires peer dependencies:**

```bash
yarn add graphql graphql-parse-resolve-info
```

## API Reference

### BaseType Static Methods

```ts
class BaseType<TValue, TData = TValue, TContext = unknown> {
  // Load and resolve a single value
  static load<T extends TypeClass>(
    this: T,
    value: ConstructorParameters<T>[0],
    query: QueryArgs | undefined,
    ctx: TypeContext<T>,
  ): Promise<TypeResult<T>>;

  // Load and resolve multiple values
  static loadMany<T extends TypeClass>(
    this: T,
    values: ConstructorParameters<T>[0][],
    query: QueryArgs | undefined,
    ctx: TypeContext<T>,
  ): Promise<TypeResult<T>[]>;
}
```

### QueryArgs

```ts
type QueryArgs<TArgs = unknown> = {
  fields?: string[]; // scalar fields to resolve
  populate?: Record<string, QueryArgs>; // relation fields
  args?: TArgs; // arguments for resolver method
  fieldName?: string; // alias support
};
```

## TypeScript Types

```ts
import type {
  TypeClass, // Constructor interface for type classes
  TypeResult, // Inferred result type from TypeClass
  QueryArgs, // Query arguments for selective resolution
  ResolverKeys, // Union of resolver method names
} from "@zaytra/graphql-resolver";
```
