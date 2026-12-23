# GraphQL reads: loaders and role checks

## DataLoader for nested fields

Nested fields that read other entities by key (a monitor's incidents, an incident's monitors) use a
request-scoped DataLoader, never a query per parent row (platform contract 6ce4, BR-e5a3). A loader
is an exported class in `src/loaders/`; codegen constructs it once per request with
`{ repos, services, ctx }` and exposes it as `ctx.loaders.<name>`, where the name is the class name
without `Loader`, first letter lowercased. Add `dataloader` to the project's dependencies.

```ts
// src/loaders/MonitorLoader.ts → ctx.loaders.monitor
import DataLoader from "dataloader";
import type { LoaderFactory } from "zaytra/service";
import type { MonitorRow } from "../models/schema.js";
import type { MonitorRepository } from "../repositories/MonitorRepository.js";

export class MonitorLoader {
  readonly byId: DataLoader<string, MonitorRow | null>;
  constructor({ repos, ctx }: Parameters<LoaderFactory>[0]) {
    const monitors = repos.monitor as MonitorRepository;
    this.byId = new DataLoader(async (ids) => {
      const rows = await monitors.findByIds(ctx.scope.projectId!, ids); // one query, tenant-scoped
      const map = new Map(rows.map((row) => [row.id, row]));
      return ids.map((id) => map.get(id) ?? null);
    });
  }
}
```

A resolver reads `this.$ctx.loaders.monitor.byId.load(id)` after the permission check.

## Role checks on reads

`requireAuth` requires a verified admin context. With authentication required, `requireProject` also
requires a selected project. An organization member can have both without a role in that project.
Filtering by project prevents mixing rows across projects but does not authorize the read.

Before querying a repository or loading a protected field, check the signed permissions for the
selected project and resource. The monitor example grants access in the project domain:

```ts
// src/access/requireMonitorRead.ts
import { GraphQLError } from "graphql";
import { adminContextAllows } from "zaytra/rbac";
import type { ServiceContext } from "zaytra/service";

export function requireMonitorRead(ctx: ServiceContext): string {
  const { projectId } = ctx.scope;
  if (
    !projectId ||
    !ctx.adminContext ||
    !adminContextAllows(ctx.adminContext, {
      domain: `project:${projectId}`,
      resource: "project.monitors",
      action: "read",
    })
  ) {
    throw new GraphQLError("Access denied: project.monitors:read", {
      extensions: { code: "FORBIDDEN" },
    });
  }
  return projectId;
}
```

If the resource also accepts organization-wide grants, check the same resource and action in the
`org` domain as specified by its access contract. Test two projects in one organization with a user
granted access to only one.

## Denied writes

A permission denial for an authenticated caller reaches the client as a GraphQL error with the code
`FORBIDDEN` and the message `Access denied: <resource>:<action>`; the workflow does not start.
Missing authentication keeps `UNAUTHENTICATED`. Do not convert either error into a successful
payload with `userErrors`. Those are for domain validation. Unexpected failures remain
`INTERNAL_SERVER_ERROR`.

## Class resolvers

Use the service's generated `ServiceResolver` and the generated argument types. Replace the
scaffold's status example with these classes in `src/api/graphql-admin/resolvers/`. Codegen builds
one registry for the request. The factory key drops the `Resolver` suffix and starts in lower case.
Each root class implements its SDL fields directly. Codegen emits explicit Apollo bindings. Never
import another resolver class to create it.

```ts
// src/api/graphql-admin/resolvers/QueryResolver.ts
import { GraphQLError } from "graphql";
import { PreloadNotFoundError, TypePolicy, encodeGlobalIdByType } from "zaytra/graphql";
import { InvalidCursorError, MaxLimitExceededError } from "zaytra/drizzle";
import { ServiceResolver } from "#service";
import type { QueryMonitorsArgs, MutationMonitorCreateArgs } from "../generated/types.js";
import "../../../contracts/registry.js";
import type { MonitorRow } from "../../../models/schema.js";
import { ListMonitors, type MonitorPage } from "../../../use-cases/ListMonitors.js";
import { CreateMonitor } from "../../../use-cases/CreateMonitor.js";
import type { MonitorCreateOutput } from "../../../workflows/monitor-create/dto/MonitorCreate.js";

export class QueryResolver extends ServiceResolver {
  async monitors(args: QueryMonitorsArgs) {
    try {
      const page = await this.useCase(ListMonitors, args);
      for (const { node } of page.edges) {
        this.$ctx.loaders.monitor.byId.prime(node.id, node);
      }
      return this.resolvers.monitorConnection(page);
    } catch (error) {
      if (error instanceof InvalidCursorError || error instanceof MaxLimitExceededError) {
        throw new GraphQLError(error.message, { extensions: { code: "BAD_USER_INPUT" } });
      }
      throw error;
    }
  }
}

export class MonitorConnectionResolver extends ServiceResolver<MonitorPage> {
  edges() {
    return Promise.all(
      this.$props.edges.map(({ cursor, node }) =>
        this.resolvers.monitorEdge({ cursor, id: node.id }),
      ),
    );
  }
  pageInfo() {
    return this.$props.pageInfo;
  }
  totalCount() {
    return this.$props.totalCount;
  }
}

export class MonitorEdgeResolver extends ServiceResolver<{ cursor: string; id: string }> {
  cursor() {
    return this.$props.cursor;
  }
  node() {
    return this.resolvers.monitor({ id: this.$props.id });
  }
}

export class MutationResolver extends ServiceResolver {
  async monitorCreate({ input }: MutationMonitorCreateArgs) {
    const result = await this.useCase(CreateMonitor, { name: input.name, url: input.url });
    return this.resolvers.monitorCreatePayload(result);
  }
}

export class MonitorCreatePayloadResolver extends ServiceResolver<MonitorCreateOutput> {
  userErrors() {
    return this.$props.userErrors;
  }
  monitor() {
    const id = this.$props.monitorId;
    return id ? this.resolvers.monitor({ id }) : null;
  }
}

@TypePolicy<MonitorResolver>({
  organizationId: (self) => self.$ctx.scope.organizationId ?? null,
  domain: (self) => `project:${self.$ctx.scope.projectId}`,
  resource: "project.monitors",
  action: "read",
  onDeny: "throw",
})
export class MonitorResolver extends ServiceResolver<{ id: string }, MonitorRow> {
  async $preload() {
    const row = await this.$ctx.loaders.monitor.byId.load(this.$props.id);
    if (!row) throw new PreloadNotFoundError("Monitor not found");
    return row;
  }
  async id() {
    return encodeGlobalIdByType((await this.$data).id, "Monitor");
  }
  async name() {
    return (await this.$data).name;
  }
  async url() {
    return (await this.$data).url;
  }
  async status() {
    return (await this.$data).status;
  }
}
```

The list use case authorizes the collection before fetching or priming rows. The type policy
protects the entity wherever it is selected. If a command changes a previously loaded row, clear
that key in the request loader after a successful commit before resolving the new state.
