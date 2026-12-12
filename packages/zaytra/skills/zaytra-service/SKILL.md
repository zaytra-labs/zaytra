---
name: zaytra-service
description: "Write a backend service in a Zaytra customer project with defineService: migrations, Drizzle models, repositories, use cases, durable workflows, Admin GraphQL, RBAC, custom events, audit, notifications, schedules and public HTTP. Use when adding or changing a service directory under services/ in a Zaytra project. Only for customer projects, not for the Zaytra framework repository."
---

# Write a Zaytra service (defineService)

Reference for one service in `services/<name>/`. Last verified end to end on `zaytra@0.1.0-beta.4` (a `monitors` service: create through a workflow with a policy, list, custom audited event, event handler, schedule, notification enqueue, public HTTP route, admin page; then a two-service status page product: update operations, broker actions between services, public writes, email).

Companion skills: `zaytra-public-http` (end-user routes, public writes, HTML pages), `zaytra-notifications` (definitions, templates, SMTP setup, checking mail), `zaytra-smoke-testing` (tenants, members with roles, cross-tenant checks). Before relying on anything platform-specific, read the platform specs in `specs/system/canonical/` and the public platform docs in `specs/system/docs/`, both installed with the project and matching its version. When a detail here disagrees with the installed version, follow `zaytra-saas-app/references/versioning.md`.

Code of a service must also satisfy the platform contracts in `specs/system/canonical/shared/` (section 0). They are requirements, not background reading.

## Scope: customer projects only

These skills are for projects built on Zaytra, never for the Zaytra framework itself. Before any other step, check where you are:

- **Customer project** (go on): the root `package.json` lists `zaytra` in `dependencies` and the project has `zaytra.yml` and `specs/system/`.
- **Framework repository** (stop): the root `package.json` is `@zaytra/services` or has `workspaces`, or `packages/zaytra/package.json` exists. Do not apply this skill there; tell the user it only applies to customer projects and follow that repository's own `AGENTS.md`.

## 0. Platform contracts the code must satisfy

`specs/system/` holds the platform specs installed with the package. The shared ones below apply to project code. Read the requirement (`grep -n "^### BR-" specs/system/canonical/shared/<file>.md`) before writing that kind of code, include the spec id in your feature spec when it applies, and check the code against it before the gate (`zaytra-saas-app`, Phase 6a).

| Spec (id) | What it means in your code |
| --- | --- |
| `tenant-isolation` (t9b6) | every query filters by `project_id` from the trusted scope; another tenant's id answers `null`/not found, never "forbidden" |
| `durable-workflow` (5085) | writes in workflows; deterministic body; ids, time, HTTP in `@WorkflowStep`; DB writes in `@TransactionalStep`; events after commit; semantic idempotency keys; results read from domain tables, not DBOS history; scheduled work once per period |
| `mutation-atomicity` (m7q4) | validate every input before the first write; a user error commits nothing |
| `admin-query-resolver` (6ce4) | resolvers are thin adapters over use cases; global ids decoded at the boundary; **collections bounded and returned as a Relay connection built with `createRelayQuery()`**; reads by key through the request DataLoader; errors keep the GraphQL contract (bad cursor → `BAD_USER_INPUT`, not an internal error) |
| `admin-where-filters` (3i6u), `admin-filter-expression` (x8d2) | only if a list takes `where`: filters stay inside the project, run before pagination, have limited complexity |
| `admin-localization` (s9l2) | admin: every string in `locales/en.json`; the English catalog is the fallback |
| `command-application-recovery` (cmr1) | commands with external effects: store the "applied" fact with the change, recover by completing the original effects |
| `media-file-reference-cleanup` (q8fd) | only if you store File ids: clean references on `fileDeleted` |
| `rich-text` (rct1) | only for rich text fields |
| `project-structure` (pj7s), `executable-specifications` (sx1s) | layout and names discovered by directory; every behaviour change carries its spec; accepted scenarios need tests |

Platform specs of single services (`specs/system/canonical/services/<platform-service>/`) describe what a platform service guarantees to you (events, notifications, media); read the one you call.

## Layout: the CLI discovers components by directory

```text
services/<name>/
  package.json                       # "imports": { "#service": "./src/generated/service.ts" }; no deps here
  migrations/domains/NNNN_<slug>/NNNN_<slug>__<part>.sql
  src/
    service.ts                       # defineServiceOptions({...}): declaration, factories, http, contributions
    models/*.ts                      # Drizzle tables (pgSchema("<name_with_underscores>"))
    repositories/<Entity>Repository.ts   # → this.repos.<entity>
    use-cases/*.ts                   # UseCase classes
    workflows/*.ts                   # any file with @Workflow on run()
    handlers/*.ts                    # ServiceEventHandlers with @EventHandler
    actions/*.ts                     # ServiceActions with @Action (broker actions for other services)
    schedules/*.ts                   # ServiceSchedule with @Cron / @Interval
    loaders/*.ts                     # DataLoader classes → ctx.loaders.<name>
    api/graphql-admin/schema/*.graphql
    api/graphql-admin/resolvers.ts   # default export: Apollo resolver map
    generated/                       # written by `zaytra codegen`; never edit
```

`npx zaytra codegen -s <name>` regenerates `src/generated/*` and the GraphQL types; run it after adding or renaming any component, then `npx zaytra build -s <name>`.

Import rules: base classes, `ServiceContext`, `TransactionalStep`, `Cron`, `Interval`, `service`, `defineServiceOptions` from `#service`; `Workflow`, `Policy`, `WorkflowStep`, `DBOS`, `emitEvent`, `EventHandler`, `EventHandlerParams`, `Action` from `zaytra/runtime`; `DomainEvent`, `AuditedPayload`, `aggregateMutationAudit`, `EventHandlerResponse`, platform event types from `zaytra/events`; `encodeGlobalIdByType`, `decodeGlobalIdByType` from `zaytra/graphql`; `runtimeOfContext`, `runtimeOf`, `ServiceRuntime` from `zaytra/service`.

## 1. Data: migration + model

Every business table is project-scoped. Template:

```sql
-- migrations/domains/0001_monitors/0001_monitors__tables.sql
CREATE TABLE monitors.monitors (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  name text NOT NULL,
  url text NOT NULL,
  status text NOT NULL DEFAULT 'UNKNOWN',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, id),
  UNIQUE (project_id, name)
);
CREATE INDEX monitors_project_idx ON monitors.monitors (project_id);
```

- Schema name = service name with `-` → `_`; `0000_foundation` (from the template) creates it.
- Owned child tables carry `project_id` too and reference the parent with `FOREIGN KEY (project_id, parent_id) REFERENCES <parent>(project_id, id)`.
- No version columns, no compare-and-set: the platform bans optimistic locking.
- Store workflow outcomes that anyone reads later in a domain table, never in DBOS history (`durable-workflow` contract).
- Never edit an applied migration; add `NNNN+1`.

```ts
// src/models/schema.ts
import { pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
export const monitorsSchema = pgSchema("monitors");
export const monitors = monitorsSchema.table("monitors", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  projectId: uuid("project_id").notNull(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  status: text("status").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});
export type MonitorRow = typeof monitors.$inferSelect;
```

## 2. Repositories

```ts
import { and, eq } from "drizzle-orm";
import { createQuery, createRelayQuery } from "zaytra/drizzle";
import { ServiceRepository } from "#service";
import { monitors, type MonitorRow } from "../models/schema.js";

// Bounded, cursor-paginated list (platform contract 6ce4, BR-7685).
const monitorPages = createRelayQuery(
  createQuery(monitors).defaultOrder({ field: "name", direction: "asc" }).maxLimit(100),
  { tieBreaker: "id" });

// Relay rows come back as JSON: timestamp columns are Postgres text ("2026-12-11 19:39:09.437+00"),
// although the types say Date. Convert them, or the API returns non-ISO DateTime values.
const toDate = (value: unknown) => (value == null ? null : new Date(value as string | Date));
const fromPage = (row: MonitorRow): MonitorRow =>
  ({ ...row, createdAt: toDate(row.createdAt)!, updatedAt: toDate(row.updatedAt)! });

export class MonitorRepository extends ServiceRepository {   // → this.repos.monitor
  async page(projectId: string, args: { first?: number | null; after?: string | null }) {
    const scope = { projectId: { _eq: projectId } };          // trusted condition, ANDed
    const [result, totalCount] = await Promise.all([
      monitorPages.execute(this.connection, { first: args.first ?? 50, after: args.after, scope }),
      monitorPages.count(this.connection, { scope }),
    ]);
    return { edges: result.edges.map((e) => ({ cursor: e.cursor, node: fromPage(e.node) })),
             pageInfo: result.pageInfo, totalCount };
  }
  async findById(projectId: string, id: string): Promise<MonitorRow | null> {
    const [row] = await this.connection.select().from(monitors)
      .where(and(eq(monitors.projectId, projectId), eq(monitors.id, id)));
    return row ?? null;
  }
}
```

- Always query through `this.connection` (active transaction or pool).
- Lists that reach the API go through `createRelayQuery()`; plain unbounded `select()` lists are only for internal use with a known small bound (one tenant's handful of settings rows).
- `invalid cursor` and `limit above maxLimit` throw `InvalidCursorError` / `MaxLimitExceededError` (from `zaytra/drizzle`); the resolver maps them to `BAD_USER_INPUT` (below).
- Every read and write filters by `project_id`; take it from `this.ctx.scope.projectId` or an explicit argument, never from client input. Lookups by id always include the project.

## 3. Reads: use cases

```ts
import { UseCase } from "#service";
import type { MonitorRepository } from "../repositories/MonitorRepository.js";

export type MonitorPage = Awaited<ReturnType<MonitorRepository["page"]>>;
export class ListMonitors extends UseCase<{ first?: number | null; after?: string | null }, MonitorPage> {
  static readOnly = true;                          // no transaction
  async execute(input: { first?: number | null; after?: string | null }): Promise<MonitorPage> {
    const projectId = this.ctx.scope.projectId;
    if (!projectId) throw new Error("A project is required");
    return this.repos.monitor.page(projectId, input);
  }
}
```

`ctx.scope` (`organizationId`, `projectId`) exists in every context kind: GraphQL, action, event, workflow, schedule. `ctx.project` (full project) exists only in GraphQL.

## 4. Writes: durable workflows

Every admin write is a workflow. The path is resolver → command use case → workflow: the use case reads the trusted scope and starts the workflow with `this.workflows.<name>(input, { idempotency })`. The launcher forwards the caller's `adminContext`, so the workflow's `@Policy` is checked against the signed-in user. Per aggregate: `<aggregate>Create`, one `<aggregate>Update` with an `operations` input covering field changes, status changes and owned children, and `<aggregate>Delete`. Other mutation names need a written justification in an ADR in `specs/docs/adrs/`.

```ts
import { randomUUID } from "node:crypto";
import { aggregateMutationAudit } from "zaytra/events";
import { DBOS, emitEvent, Policy, Workflow, WorkflowStep } from "zaytra/runtime";
import { ServiceWorkflow, TransactionalStep } from "#service";
import "../contracts/events.js";

export class MonitorCreateWorkflow extends ServiceWorkflow<MonitorCreateInput, MonitorCreateOutput> {
  @Workflow("monitorCreate")                                   // → "monitors.monitorCreate"
  @Policy({ resource: "project.monitors", action: "write",
            organizationPath: "organizationId", projectPath: "projectId" })
  async run(input: MonitorCreateInput): Promise<MonitorCreateOutput> {
    if (!/^https?:\/\//.test(input.url)) {
      return { monitorId: null, userErrors: [{ code: "INVALID_URL", message: "URL must be http(s)", field: ["url"] }] };
    }
    const id = await this.allocateId();
    const row = await this.insert(input, id);
    await emitEvent(this.broker, {
      eventType: "monitorCreated",
      payload: { projectId: input.projectId, monitorId: row.id,
        audit: aggregateMutationAudit("monitorCreated", {
          projectId: input.projectId, action: "CREATE", command: "monitorCreate",
          aggregate: { type: "Monitor", id: row.id },
          operations: [{ position: 0, type: "monitorCreate", action: "CREATE",
            changes: [{ path: "name", kind: "SET", after: { state: "VISIBLE", value: row.name } }] }] }) },
      context: { organizationId: input.organizationId },
      subject: { type: "Monitor", id: row.id },
      emitKey: `monitorCreated:${row.id}`,
    }, { source: "workflow", workflowId: DBOS.workflowID!, stepId: "emitMonitorCreated",
         organizationId: input.organizationId });
    return { monitorId: row.id, userErrors: [] };
  }

  @WorkflowStep()                       // anything non-deterministic: ids, time, HTTP calls
  private async allocateId(): Promise<string> { return randomUUID(); }

  @TransactionalStep()                  // DB writes, committed with the DBOS checkpoint
  private async insert(input: MonitorCreateInput, id: string) {
    return this.repos.monitor.insert({ id, ...input });
  }
}
```

The command use case that starts it:

```ts
// src/use-cases/CreateMonitor.ts
import { randomUUID } from "node:crypto";
import { UseCase } from "#service";
import type { MonitorCreateOutput } from "../workflows/MonitorCreateWorkflow.js";

export class CreateMonitor extends UseCase<{ name: string; url: string }, MonitorCreateOutput> {
  static readOnly = true;          // the workflow owns the transaction, not the use case
  async execute(input: { name: string; url: string }): Promise<MonitorCreateOutput> {
    const { organizationId, projectId } = this.ctx.scope;
    if (!organizationId || !projectId) throw new Error("A project is required");
    return (await this.workflows.monitorCreate(
      { organizationId, projectId, name: input.name, url: input.url },
      { idempotency: { source: "content", organizationId, resourceId: projectId,
          operation: "monitorCreate", content: { ...input, requestId: this.ctx.requestId ?? randomUUID() } } },
    )) as MonitorCreateOutput;
  }
}
```

Rules:

- `@Workflow` and `@Policy` must be imported directly from `zaytra/runtime` and written as literals; the CLI reads them from the AST. `@Policy` takes data paths into the input (`organizationPath`, `projectPath`, `subjectPath`), never closures.
- The workflow input carries `organizationId` and `projectId` from the trusted scope (the command use case puts them there), never from the client's input object.
- Validation failures and business rejections are returned as `userErrors` (`code`, `message`, `field` path), not thrown. Throw only for system errors.
- Workflow bodies must be deterministic: put ids, clocks, random values and external calls in `@WorkflowStep()` methods; put DB writes in `@TransactionalStep()` methods.
- Start workflows from a use case (`this.workflows`), not from `context.workflows` in a resolver: on the GraphQL context that property is not available.
- Read the service's own `zaytra.yml` settings (`services.<name>.<key>`) with `this.config.<key>` in workflows, use cases, actions, handlers and schedules; plugins get `runtime.config`.
- A workflow with no `@Policy` is allowed: use it only for system or anonymous writes (schedules, public routes) and write the reason in an ADR.

### Audit payload

List every audited event in `contributions.auditedEvents` and give it an `audit` built with `aggregateMutationAudit()`. `aggregate.type` (and `operations[].target.type`) is a Global ID type the platform knows: a platform type or one declared in some service's `contributions.globalIdTypes` (section 5). Describe each applied operation with its field changes (`SET` / `ADD` / `REMOVE` / `MOVE`, values `VISIBLE`, `MASKED` for secrets, or `OMITTED`); an empty `operations` list is accepted but leaves the audit entry without detail.

`aggregateMutationAudit()` validates the envelope when you call it and throws `Invalid audit envelope for <event>: <path>: <issue>`: the workflow fails on the spot, so fix the payload, never catch the error. After the first write, check `audit.audit_entries` and the dev log for `Event handler reported delivery failure`.

### Update with operations

`<aggregate>Update` takes the id and an ordered list of operations, one field per operation; validate all of them before the first write. Schema, planner and audit shape: `references/update-operations.md`.

- Queued or partitioned execution: `@Workflow("name", { execution: "queued", queue, partition })` and declare the queue under `queues` in `service.ts` (see the platform `events` service for shapes).

## 5. Admin GraphQL

Namespace the root fields so subgraphs never collide:

```graphql
extend schema @link(url: "https://specs.apollo.dev/federation/v2.7", import: ["@key", "@shareable"])

type Query { monitorsQuery: MonitorsQuery! }
type Mutation { monitorsMutation: MonitorsMutation! }

type MonitorsQuery { monitors(first: Int, after: String): MonitorConnection! }
type MonitorConnection { edges: [MonitorEdge!]! pageInfo: PageInfo! totalCount: Int! }
type MonitorEdge { cursor: String! node: Monitor! }     # PageInfo comes from the platform foundation
type MonitorsMutation { monitorCreate(input: MonitorCreateInput!): MonitorCreatePayload! }

type Monitor @key(fields: "id") { id: ID! name: String! url: String! status: String! }
input MonitorCreateInput { name: String! url: String! }
type MonitorUserError { code: String! message: String! field: [String!] }
type MonitorCreatePayload { monitor: Monitor userErrors: [MonitorUserError!]! }
```

- Every mutation payload has `userErrors`. Document every type and field with `"""` descriptions.
- `DateTime` fields accept `string | Date` in the generated resolver types: return Drizzle `timestamp` values as they are.
- IDs on the wire are global IDs. The service that owns an aggregate declares its type with a permanent wire code in `contributions.globalIdTypes` of `service.ts` (codes from 1000; codes below are reserved for the platform). Every runtime registers these before modules load, so Audit and other services encode the ids too. Give each service its own block (1000, 1100...); a code or type declared twice stops bootstrap (`Services a and b both declare Global ID type`).

```ts
// src/service.ts
contributions: {
  globalIdTypes: { Monitor: 1000, MonitorCheck: 1001 },
  // ...
}
// src/contracts/registry.ts (import it from resolvers.ts): types only, no registration call
import "zaytra/graphql";
declare module "zaytra/graphql" { interface GlobalIdTypeRegistry { Monitor: true; MonitorCheck: true } }
```

Encode with `encodeGlobalIdByType(row.id, "Monitor")`, decode inputs with `decodeGlobalIdByType(id, "Monitor")`. A service that returns or accepts another service's ids only augments `GlobalIdTypeRegistry` with that type; it never declares it in its own `globalIdTypes`.

- Resolvers import `ServiceContext` from `#service` (or `../../generated/service.js`), not from `./generated/types.js`, which does not export it.
- Extend platform entities through federation (`extend type Project @key(fields: "id")`) instead of copying their data.

Resolvers (default export of `src/api/graphql-admin/resolvers.ts`) get the runtime with `runtimeOfContext(context)` and only call use cases:

```ts
import { GraphQLError } from "graphql";
import { InvalidCursorError, MaxLimitExceededError } from "zaytra/drizzle";
import { encodeGlobalIdByType } from "zaytra/graphql";
import { runtimeOfContext } from "zaytra/service";
import "../../contracts/registry.js";
import type { MonitorRow } from "../../models/schema.js";
import { CreateMonitor } from "../../use-cases/CreateMonitor.js";
import { ListMonitors } from "../../use-cases/ListMonitors.js";
import type { Resolvers } from "./generated/types.js";

const toMonitor = (row: MonitorRow) => ({ id: encodeGlobalIdByType(row.id, "Monitor"),
  name: row.name, url: row.url, status: row.status });

export default {
  Query: { monitorsQuery: () => ({}) as never },
  Mutation: { monitorsMutation: () => ({}) as never },
  MonitorsQuery: {
    monitors: async (_parent, { first, after }, context) => {
      const page = await runtimeOfContext(context).runUseCase(ListMonitors, { first, after })
        .catch((error: unknown) => {
          if (error instanceof InvalidCursorError || error instanceof MaxLimitExceededError) {
            throw new GraphQLError(error.message, { extensions: { code: "BAD_USER_INPUT" } });
          }
          throw error;
        });
      return { edges: page.edges.map((e) => ({ cursor: e.cursor, node: toMonitor(e.node) })),
               pageInfo: page.pageInfo, totalCount: page.totalCount };
    },
  },
  MonitorsMutation: {
    monitorCreate: async (_parent, { input }, context) => {
      const runtime = runtimeOfContext(context);
      const result = await runtime.runUseCase(CreateMonitor, { name: input.name, url: input.url });
      if (!result.monitorId) return { monitor: null, userErrors: result.userErrors };
      const row = await runtime.repos.monitor.findById(context.scope.projectId!, result.monitorId);
      return { monitor: row ? toMonitor(row) : null, userErrors: [] };
    },
  },
} satisfies Resolvers;
```

- `graphql.admin.requireProject: true` (default) means every call needs `x-project-name`; the gateway verifies the user and passes `adminContext`, `scope` and `project`.
- Idempotency for client commands: `source: "content"` with the request id in `content` (one execution per request), or `source: "time-window"` with `requestTimestamp` and `windowMs` to de-duplicate double clicks.
- Nested fields that read other entities by key (a monitor's incidents, an incident's monitors) use a request-scoped DataLoader (`loaders/*.ts` → `ctx.loaders.<name>`), never a query per parent row (platform contract 6ce4, BR-e5a3). Not exercised in the verified run: read `specs/system/canonical/shared/admin-query-resolver.md` before writing one.
- Read-side authorization: `requireProject`/`requireAuth` only prove the caller belongs to the project. When a query must be limited by role, check `context.adminContext` permissions (see `AdminContextAuthProvider` in `zaytra/service`) before returning data, and cover it in the spec.

## 6. service.ts: declaration and contributions

```ts
import { defineServiceOptions } from "zaytra/service";
import { publicStatusPlugin } from "./http/public-status.js";

export default defineServiceOptions({
  graphql: { admin: { requireProject: true } },
  http: {
    public: { port: { config: "public_http.port" }, roles: ["api"], surface: "public",
              plugins: [publicStatusPlugin] },
  },
  contributions: {
    globalIdTypes: { Monitor: 1000 },
    auditedEvents: ["monitorCreated"],
    rbac: {
      resources: { "project.monitors": { displayName: "Monitors", description: "Uptime monitors" } },
      roleGrants: { project: {
        admin: [{ resource: "project.monitors", action: "admin" }],
        manager: [{ resource: "project.monitors", action: "write" }],
        viewer: [{ resource: "project.monitors", action: "read" }],
      } },
    },
    notificationDefinitions: [/* inline literals; shape in zaytra-notifications */],
  },
});
```

- The CLI reads `roles`, `groups`, `queues`, `dependencies`, `contributions`, `migrations`, factory `phase`/`dependsOn`/`roles` and `graphql.admin.externalSdl` statically: write them as inline literals. No imported constants, spreads, shorthands or function calls in those fields.
- RBAC resource keys start with `project.` or `org.`; actions are `read`, `write`, `admin`. Grant only to existing roles: project `admin`, `manager`, `viewer`; organization `admin`, `member` (anything else stops bootstrap with `RBAC role "..." does not exist`). The resources are declared here only; no TypeScript augmentation of `zaytra/rbac` is needed.
- A `public_http.port` (or any custom config path) must exist under `services.<name>` in `zaytra.yml`; pick a free port above the one `add service` assigned.

## 7. Custom events and handlers

Declare each event the service publishes by augmenting the public event map (name must not collide with platform events):

```ts
// src/contracts/events.ts
import type { AuditedPayload, DomainEvent } from "zaytra/events";
export interface MonitorCreatedEvent
  extends DomainEvent<"monitorCreated", AuditedPayload & { projectId: string; monitorId: string }> {}
declare module "zaytra/events" { interface PublicEventMap { monitorCreated: MonitorCreatedEvent } }
```

React to platform or own events:

```ts
import { EventHandler, type EventHandlerParams } from "zaytra/runtime";
import type { EventHandlerResponse, ProjectCreatedEvent } from "zaytra/events";
import { ServiceEventHandlers } from "#service";

export class ProjectHandlers extends ServiceEventHandlers {
  @EventHandler("projectCreated")
  async onProjectCreated({ event }: EventHandlerParams<ProjectCreatedEvent>): Promise<EventHandlerResponse> {
    // seed defaults for the new tenant; must be idempotent (delivery is at-least-once)
    return { success: true };
  }
}
```

Handle `projectDeleted` to clean up the tenant's rows. Return `{ success: false, error: { message, code, retryable } }` for failures.

## 8. Notifications

Declare definitions in `contributions.notificationDefinitions`; the key prefix is the literal service name, hyphens included (`status-pages.incident_opened`). Enqueue from a `@WorkflowStep` with `this.broker.call("notifications.enqueue", ...)` and an idempotency key, or set `triggerEventType`. Definition shape, SMTP setup per project and checking mail: `zaytra-notifications`.

## 8a. Calls between services: broker actions

One service never reads another service's tables. The owner exposes an `@Action` in `src/actions/*.ts`, the caller uses `this.broker.call("<service>.<action>", params)` from a `@WorkflowStep`. Full example and rules: `references/broker-actions.md`.

## 9. Schedules

`ServiceSchedule` with `@Cron`/`@Interval` in `src/schedules/*.ts` starts a scheduled workflow once per period; fan out per project with a queued workflow. Example: `references/schedules.md`.

## 10. Public HTTP for end users

Declare the listener in `service.ts` (`http.public`, section 6) and follow `zaytra-public-http`: tenant by slug, use cases inside an `action` context, public writes as workflows without `@Policy`, rate limits, escaped HTML. Never mount Admin GraphQL on it.

## Checklist per service

- [ ] Migration: project-scoped tables, unique keys with `project_id`, indexes.
- [ ] Model, repository (every query filtered by project), use cases for reads.
- [ ] One workflow per command with `@Policy`, started from a command use case via `this.workflows`; user errors, `@TransactionalStep` writes, event.
- [ ] SDL with namespaced roots, descriptions, `userErrors`, global IDs; lists as Relay connections (`createRelayQuery`, `maxLimit`, `BAD_USER_INPUT` on bad cursors).
- [ ] Code checked against the platform contracts of section 0.
- [ ] `service.ts` contributions: RBAC resources and grants, audited events, notifications.
- [ ] Handlers for `projectCreated` / `projectDeleted` when the service keeps per-tenant data.
- [ ] Global ID types declared once, by the owner, in `contributions.globalIdTypes`; notification keys prefixed with the exact service name.
- [ ] `npx zaytra codegen -s <name>`, `npx zaytra build -s <name>`, `npx zaytra db migrate -s <name>`.
- [ ] Spec `implementation` lists the files; `npx zaytra specs validate` passes.
