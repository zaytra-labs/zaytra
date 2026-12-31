---
tags:
  - architecture
  - configuration
related:
  - specs/docs/configuration/bootstrap-config
  - specs/docs/architecture/runtime-execution-roles
---

# The `defineService` service core

`@zaytra/service-framework` provides a new runtime-entry format. Bootstrap supports it alongside the
Nest entry of built-in services. Both formats are supported permanently; built-in services do not
migrate. The CLI generates the entry, the declaration, and a typed facade from the service
structure. A direct `ServiceDefinition` is used in core tests and when components are attached
explicitly.

Client code imports the core from `zaytra/service` (or the typed facade `#service`), and the
`@Workflow`, `@Policy`, and `@Action` decorators from `zaytra/runtime`. `zaytra/service` contains
only the service author API; `ServiceHost`, the Nest module, server startup, and platform registries
remain in the internal `@zaytra/service-framework` and are used by bootstrap.

## Context and workflows

GraphQL creates the context after the claims are validated and `context.graphql` completes, then
runs the Apollo handler inside `ContextStore.run`. Asynchronous hooks do not break the resolvers'
ALS scope. Actions, handlers, and workflows use the same mechanism. Each context gets its own
request-scoped loaders.

The host rebuilds the workflow context for each start, recovery and compensation. `execution.scope`
supplies the deployment and optional organization and project. `execution.authorization` supplies
the user and session when present. It takes the request ID from `input.context.requestId` or the
DBOS workflow ID. The `context.workflow` hook can supply extra fields but cannot override the
admitted binding. The hook runs outside a DBOS step and must be safe to repeat.

`ctx.workflows.<name>` preserves the parent execution for child starts. For a service-only workflow,
declare `serviceAccess` on `@Workflow` with the permitted callers and scope. See
[workflow admission](../service-runtime/service-broker.md#runworkflow) for examples. Event handlers
take the organization, user and correlation ID from `event.context` if the call has no admin
context.

The host passes `configName` from the declaration to the workflow constructor; without it,
`className` is used. A custom workflow constructor, if declared, must pass the received name to
`super(configuredInstanceName)`. This way DBOS enqueue, admission, and recovery see the same name.

## Dynamic declaration

A lightweight `src/declaration.dynamic.ts` default-exports a function
`({ config }) => WorkflowDeclaration[]` that may return an asynchronous result. It must not import
the service's executable classes. The runtime entry attaches it explicitly:

```ts
export default defineService({
  name: "example",
  options: {},
  declaration: staticDeclaration,
  loadDynamicDeclaration: () => import("./declaration.dynamic.js"),
});
```

Bootstrap loads the declarations of all configured services in every runtime, merges static and
dynamic workflows, and only then validates the topology and fills contributions. Duplicate workflow
names are rejected. The static object is not modified. This is a runtime contract; the CLI
automatically attaches this module in the generated lightweight entry.

## Schedules

Classes extend `ServiceSchedule`, are listed in `definition.schedules`, and use `Cron`/`Interval`
from `@zaytra/service-framework`:

```ts
class CleanupSchedule extends ServiceSchedule {
  @Cron("0 * * * *", { timeZone: "UTC" })
  async cleanup() {
    // Broker call with a stable workflowId for the logical period.
  }

  @Interval(15_000, { reentrant: true })
  async collectHealth() {
    // Re-entry is explicitly allowed.
  }
}
```

A tick that starts a workflow uses scheduled task buckets: `startScheduledWorkflow` claims the
period's bucket before starting, so a repeated tick, a second instance, or a restart does not run
the bucket's work a second time, even after the DBOS history is deleted. The workflow calls
`completeScheduledTask` as its last step. Built-in Nest services use the same broker method
([[specs/docs/patterns/workflow-outcomes]]).

```ts
class CleanupSchedule extends ServiceSchedule {
  @Cron("0 * * * *", { timeZone: "UTC" })
  async cleanup() {
    await this.broker.startScheduledWorkflow("billing.cleanup", {
      periodMs: 3_600_000,
      leaseMs: 30 * 60_000,
      input: (run) => ({ run }),
    });
  }
}

class CleanupWorkflow extends ServiceWorkflow<{ run: ScheduledTaskRun }> {
  @Workflow("cleanup")
  async run(input: { run: ScheduledTaskRun }) {
    // ...bucket work...
    await this.broker.completeScheduledTask(input.run);
  }
}
```

Schedules are activated in the ready phase after DBOS and the servers start, and only in the
scheduler role. Runtime shutdown begins with schedules: new ticks do not start, and ticks already
started complete before the broker and DBOS drain. Each tick checks `serviceHasRole`, including the
retained executor and the start of shutdown. By default a repeated tick is skipped while the
previous one has not completed. Errors are logged; shutdown clears the timers and waits for handlers
that are already running. The tick context has `kind: "schedule"`.

## HTTP listeners

`options.http` defines named listeners. `roles` is required. `port: "metrics"` reads
`services.<name>.ports.metrics`, and `port: { config: "public_http.port" }` reads an arbitrary path
inside the service section. A missing port means `0`; with `optional: true` the listener is not
started. A zero port is chosen by the OS and does not take part in the conflict check.

```ts
http: {
  metrics: {
    port: "metrics",
    roles: "all",
    logger: false,
    health: async ({ db }) => db.execute(sql`select 1`),
    plugins: [async (app, runtime) => {
      app.get("/metrics", async () => runtime.services.metrics.render());
    }],
  },
}
```

Plugins run sequentially before `listen`. The platform installs observability; `surface` is chosen
from `admin`, `internal`, `public` (`internal` by default). `health` reports success if it does not
throw and does not return `false`; otherwise `/healthz` responds with 503. `health: false` leaves
the route to the service. `readiness` adds `/readyz` with code 200 or 503. `graphql.admin.health`
may also be asynchronous; an error in it yields 503.

`graphql.admin.mount: "public"` mounts GraphQL on the `http.public` Fastify listener, after its
plugins. The root GraphQL health routes are not added in that case. A separate admin listener is
started only in the api role. The original configuration section determines the ports regardless of
which fields the user's Zod schema kept.

For a non-standard server, `server({ runtime, port, host, extensions })` is set. The factory returns
an object with `close()`, installs the passed observability extensions itself, and is responsible
for its own routes. Platform GraphQL must not be mounted on such a listener. All listeners are
closed before `lifecycle.onStop` and services.

## Database and resource cleanup

By default the service uses the shared business pool of `DatabaseModule`. `database: false` disables
the database. Dedicated pools and the transaction manager are set explicitly:

```ts
database: {
  ref: "workflows",
  poolSize: ({ config }) => config.workflows.workflow_control_database_pool_size,
  pools: { listener: { max: 2 } },
  transactionManager: RetryingTransactionManager,
}
```

`ref: "workflows"` selects `workflows.dbos_database_url`. `ref: "service"` uses the business
database; additional pools are attached via `services.<name>.db`. The main and additional pools are
available as `db.pools.main` and `db.pools.<name>`. The `poolSize` callback receives the full
platform configuration. The transaction manager is created with the drizzle database; its retry
behaviour is defined by the passed class. The shared DBOS datasource applies only to the business
database and is not used with `ref: "workflows"`.

Infra factories are created and started before repos, domain factories after repos. A dependency
from `dependsOn` must be created in the same or an earlier phase and in all roles of the dependent
factory: otherwise startup fails, and `validate` reports it in advance. `lifecycle.onStop` is called
only if `onStart` completed. On a failed start, already created resources are released. On shutdown,
an error in one close does not skip the others: servers, onStop, workflows, services, and dedicated
pools are released, and then the errors are reported. The shared business pool remains owned by
`DatabaseModule`.

## CLI generation (step 1)

A new service is discovered in `services/<name>/src/`. `src/service.ts` is optional; if present, it
default-exports `defineServiceOptions({...})` or an object. An existing `src/runtime.ts` without
`service.ts` remains the marker of a service with a manual runtime entry. Platform and client
service names still must not overlap.

```ts
import { defineServiceOptions, service } from "zaytra/service";

export default defineServiceOptions({
  roles: ["api", "worker", "scheduler"],
  services: {
    clock: service({ phase: "infra", create: () => ({ now: () => Date.now() }) }),
  },
  graphql: { admin: { externalSdl: ["../../../shared/extra.graphql"] } },
});
```

In the monorepo the core is imported from `@zaytra/service-framework`. The `externalSdl` path is
relative to the `src/service.ts` directory. The CLI uses this list for codegen, for copying SDL into
`schema/__external__/`, and for checking declaration freshness. Shared scalars, `LocaleCode`, and
directives keep their previous settings.

The CLI walks the sources recursively, excluding tests and `generated`/`__generated__` directories:

| Directory                                    | Registration                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `repositories/`                              | Named exported concrete classes; `FileRepository` → `repos.file`                           |
| `models/`, `repositories/models/`            | Drizzle model exports                                                                      |
| `actions/`, `handlers/`, `schedules/`        | Exported concrete classes of the corresponding components                                  |
| `loaders/`                                   | Classes with a `({ repos, services, ctx })` constructor; `FileLoader` → `ctx.loaders.file` |
| `resolvers/`, `api/graphql-admin/resolvers/` | Class registry; `FileResolver` → `this.resolvers.file`                                     |
| Any source file                              | Exported workflow classes with `@Workflow` on the `run` method                             |

Abstract bases are not registered. One file may export several classes; the workflow name is taken
only from the decorator, `className` from the class declaration. `QueryResolver` and
`MutationResolver` form the GraphQL root map. For scalars, `__resolveReference`, polymorphic types,
and any other custom map, the default export of `src/api/graphql-admin/resolvers.ts` is used. The
class registry is still generated in that case.

`@Workflow` and `@Policy` are imported from `@zaytra/service-runtime`, `@zaytra/workflow-runtime`,
`zaytra/runtime`, `zaytra/workflow`, or `@zaytra/rbac`/`zaytra/rbac` for policies. Named aliases and
namespace imports are supported. Decorators are read via the AST; service modules are not executed.
Only such `@Workflow` and `@Policy({...})` are allowed on a workflow's `run()`: a decorator from
another module, a re-export, or a constant like `const Guard = Policy({...})` is rejected, because
the CLI cannot carry them into the declaration. A `ServiceWorkflow` subclass without a recognized
`@Workflow` is also an error. When registering a workflow, the runtime additionally reconciles the
declaration with the decorators of the loaded class (name, execution, queue, group, partition,
`configName`, idempotency, `waitsFor`, policies) and does not start on a mismatch.

In `service.ts` the CLI reads only the declaration fields (`roles`, `groups`, `queues`,
`dependencies`, `contributions`, `migrations`), `services` (the phase, `dependsOn`, and `roles` of
factories), and `graphql.admin.externalSdl`. They must be literals of the form `key: value`:
imported constants, shorthands, calls, and closures in them are rejected with the file and position.
Other fields may be arbitrary code: `{ config, env }` shorthands, `create() {}` methods, hooks. A
spread at the options, factory, or `graphql.admin` level is not allowed, because it can hide a
declaration field. `@Policy` on regular methods is not extracted.

The CLI checks duplicate workflows and component keys, queues, groups, the options shape, and
factory dependencies (including cycles, an infra dependency on domain, and role coverage). An Admin
GraphQL schema without `resolvers.ts` and root resolvers is a generation error. Full validation of
the topology and contributions remains in bootstrap after the static and dynamic declarations are
merged.

### Artifacts and `#service`

- `.zaytra/build/services/<name>/declaration.json` contains the original `ServiceDeclaration`
  without internal fields; `declaration.meta.json` contains the format version, the source hash, and
  the declaration checksum. When packaging, both files are copied next to the runtime assets.
- `src/generated/runtime.ts` — the lightweight entry of the declaration and lazy loaders.
- `src/generated/definition.ts` — registration of components and lazy workflows.
- `src/generated/service.ts` — typed base classes, services, repos, loaders, the resolver registry,
  and context extensions. The CLI adds `"imports": { "#service": "./src/generated/service.ts" }` to
  the service's `package.json`; an existing different mapping is an error.

Service sources import base classes and `ServiceContext` from `#service`. Unknown fields of
`this.services` and `this.repos` are caught by TypeScript. Context hook fields are optional, because
hooks are called at different boundaries. Generated files are not edited by hand and are not part of
their own hash. Regeneration does not rewrite unchanged files.

`zaytra codegen`, `build`, `dev` (including rebuilds), `test`, and `e2e test` preparation generate
the artifacts. `zaytra test [-s <services...>]` runs only the `test` scripts of the selected
services. `validate` first checks the sources and artifact freshness even with a clean Git diff and
does not silently fix stale results. Use `codegen` or `build` to update them.

Bootstrap reads the declarations of all services before loading their executable components; the
dynamic module is discovered automatically via `src/declaration.dynamic.ts`. Component modules are
loaded only for the services of the current runtime, and workflows when they are registered by role.
In a checkout, the current source hash is checked (including added/removed files and external SDL).
In a distribution without sources, the metadata version, the hash embedded in the entry, and the
declaration checksum are checked. A missing or stale artifact stops startup with the recovery
command indicated.

### Stage tests

CLI unit tests compare the generation result of individual audit/events examples with the saved
`e2e/snapshots/declarations.json`. This reads a JSON snapshot; it does not run E2E. Examples of the
new format are in `packages/cli/test-fixtures/service-generation/`; built-in services keep the Nest
format.

A new client service is created with `zaytra add service <name>`. The template includes
`service.ts`, an example `UseCase`, models, SDL, and a default export of resolvers. After
`zaytra codegen` the typed facade is available via `#service`; no manual runtime entry is needed.
AST diagnostics, the lazy entry, freshness, and facade types are tested separately.

## Operator GraphQL

Place Ops SDL in `src/api/graphql-ops/schema/` and export a default resolver map from
`src/api/graphql-ops/resolvers.ts`. Declare a capability for every root, for example
`graphql: { ops: { capabilities: { "Query.serviceHealth": "health:read" } } }`. Configure a private
`ports.ops_graphql` listener. Codegen emits `generated/types.ts` beside the schema. The generated
runtime binds the resolver map and the manifest names the Ops SDL. The schema build writes
`supergraph-ops.graphql` and `ops-routes.json` in `.zaytra/build`. The route file names the private
endpoint for each operator root.

The gateway accepts a single named root field and forwards only the signed request. Read
`ctx.operatorContext` for the verified actor and optional target. The runtime checks the root
capability with IAM before invoking the resolver. A target grants no tenant permission.
