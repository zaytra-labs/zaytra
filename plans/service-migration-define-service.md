# The `defineService` release and the original service migration plan

## Release scope decision

By decision of the task owner, built-in services **do not migrate** to `defineService`. PR #16
releases `defineService` for new and client services. Bootstrap permanently supports both the Nest
entry of built-in services and the new format; removing the first path is not planned.

- Stages 0a (core implementation), 0b and 1 are kept.
- Stages 2–9 are cancelled; their descriptions below are kept as historical context, not as a work
  queue.
- Stage 10 is replaced by preparing the client template, the public API, packaging and
  documentation. Removing Nest modules, runtime declarations and the IAM kernel is not part of the
  release.
- `zaytra add service` creates `service.ts`, models, UseCases, SDL and resolvers; a manual runtime,
  Nest module and GraphQL server are not created. `codegen`/`build` produce the entry and
  `#service`.
- Full integration acceptance of the core in both topologies remains **not done**. The ban on
  running E2E stays in place; the build and unit tests are not considered a substitute for it.
- Preparing the PR does not include publishing npm packages, assigning a version or tag, or merging.

The sections of the original plan below describe the former intent to migrate the platform and do
not override this release scope decision.

This is a continuation of `analysis/zaytra-service-authoring-options.md` (option C + D). That
document describes the model of a new service. This one describes how the existing services `audit`,
`events`, `project`, `media`, `notifications`, `workflow-control`, `apps` and `iam` move to it
without changing observable behavior. The platform extension points without which the move is
impossible are listed separately.

This is revision 2, rewritten based on the review
`analysis/zaytra-service-migration-plan-review.md`. Facts were checked against `main` (`5045003d`)
across all code in `services/*/src` and `services/bootstrap/src`, as well as in the packages
`service-runtime`, `service-config`, `workflow-runtime`, `rbac` and `event-contracts`. References of
the form `file:line` are given from the repository root or from the service directory.

## Release preparation checks

- The full `zaytra` build (including the admin shell and bundled declarations) and the CLI build
  passed.
- CLI: 88 tests passed, 2 skipped. A new test creates a client service from the template, builds it,
  checks TypeScript against the public package, the declaration and the project manifest. Bootstrap,
  the database and HTTP are not started in this test.
- CLI/bootstrap type checks, ESLint and Oxlint passed without errors.
- E2E and runtime smoke were not run. Integration acceptance of both topologies remains open.

## Status as of October 20, 2026

Basis: [PR #16](https://github.com/zaytra-labs/zaytra/pull/16), including the review fixes in commit
`67a1f4bb`. The original revision 2 plan is kept below; descriptions of the current state and
`file:line` references refer to the original base `5045003d`, not to the current code. The original
materials from `analysis/` mentioned here are not included in the attached plan and are absent from
the repository.

### Done in step 0a

- [x] Added the `defineService` core and base classes in a separate package
      `packages/service-framework` (`@zaytra/service-framework`). This refines the original
      placement in `service-runtime`; the existing runtime packages are used as dependencies.
- [x] Added service factories with infra/domain phases, repositories and lifecycle management.
- [x] Added the ALS context and GraphQL/action/workflow hooks; fixed context preservation during
      GraphQL execution and the `CacheSession` tenant scope.
- [x] Added admin GraphQL, additional HTTP listeners, sequential plugins, health/readiness, mounting
      GraphQL on a shared listener and a port conflict check.
- [x] Added schedules with a role check on every tick, a reentrancy guard and stopping.
- [x] Added database settings: separate main/listener pools and a custom transaction manager.
- [x] Added declarations and path-based policy, a platform contributions table, loading of dynamic
      declarations before the topology check; fixed passing of the workflow `configName`.
- [x] Bootstrap loads the old and new formats; resources are released on startup and shutdown
      errors.
- [x] Added regression tests and the
      [core documentation](../specs/docs/packages/service-framework/README.md).
- [x] Ran the service-framework, service-runtime and workflow-runtime tests: **333 passed, 4
      skipped**. The core build, bundled declarations generation, bootstrap type check, ESLint and
      Oxlint passed without errors. Environment: Node.js 24.19.0, Yarn 4.10.3.

### Step 0b: closed

- [x] Added an [isolated e2e test bench](../e2e/README.md): separate databases per run, real
      migrations, bootstrap, gateway and Playwright; monolith and API/background.
- [x] Captured and compared in both topologies snapshots of eight runtime declarations, the broker
      manifest, the supergraph and `pg_dump --schema-only` of two databases. The set of Apps is
      fixed by configuration.
- [x] Added checks for external HTTP contracts, anonymous IAM GraphQL requests, the notifications
      caller and absence of a workflow on denial, repeated project creation with a single read
      model, and a single audit record after Events delivery.
- [x] Recorded a discrepancy with draft `SC-r2d8`: a corrupted organization ID currently yields
      `INTERNAL_SERVER_ERROR`, not `userErrors.INVALID_ID`. A characterization test captures the
      existing response; fulfillment of the normative scenario is not claimed.
- [x] Added checks for the matrix from section 2.4: OAuth/OIDC, retry/recovery, schedules,
      policy/queue/partition, Apps ingress, S3 and notification delivery. Coverage boundaries and
      differences from the normative scenarios are listed in [e2e/README.md](../e2e/README.md).
- [x] All step 0b tests pass; a successful local run was confirmed by the task owner.
- [x] The stage was closed on 2026-10-20.

### Step 1: done

- [x] The CLI detects the new service format, statically extracts `@Workflow`/`@Policy` via AST,
      supports import aliases and multiple classes per file; non-literal values are rejected.
- [x] Generated: `declaration.json`, freshness metadata, a lightweight runtime entry, component
      registration and a typed `#service`; workflows remain lazy chunks.
- [x] Wired up `codegen`, `build`, `dev`/watch, `test`, `e2e test` preparation and the `validate`
      checks. Bootstrap checks the artifacts before loading components and merges dynamic
      declarations.
- [x] External SDL is shared by codegen and the build; enum/scalar mappings and directives are
      preserved.
- [x] The declarations of the new-format audit/events examples match the step 0b snapshot. The
      examples live in `packages/cli/test-fixtures/service-generation/`; the production services
      were not migrated (that is steps 2 and 3).
- [x] Ran the CLI, service-config and service-framework tests, the package and CLI builds, CLI and
      bootstrap types, typing of the generated facade and the build of a test service; API reports
      were updated.
- Unit check result: **162 passed, 2 skipped** (CLI 87 + service-config 33 + core 42).
- E2E was not run in this stage due to an explicit ban by the task owner; automatic CI for this
  commit was skipped because it runs the runtime smoke.

### Code review fixes

- [x] The runtime reconciles `declaration.json` with the decorators of the loaded workflow; the CLI
      rejects `run()` decorators that it cannot carry over into the declaration.
- [x] Unit tests for workflow context restoration (authorization, `execution.service`,
      `input.context`, the `context.workflow` hook) and the `WORKFLOW_EXECUTION_SCOPE` wrapper.
- [x] Schedules are stopped first when the runtime stops; a server startup error stops the runtime
      completely.
- [x] `dependsOn` is checked against roles in the CLI and at startup; `onStop` is called only after
      `onStart`.
- [x] `zaytra/service` exports only the service author API.
- [x] The CLI reads as literals only the declaration fields of `service.ts`; other code is not
      restricted.

### Open acceptance

- [ ] Full integration acceptance of 0a in both topologies. Not run due to the owner's ban.

Migrations 2–9 and removal of the Nest path from the original stage 10 are cancelled. The client
template has been moved to `defineService`; further work is determined by the release scope above.

## Principles

- Per `AGENTS.md`, backward compatibility and backfill are not allowed, and there is no production
  data. Therefore each service is moved as a whole in a single PR, with no dual mode inside a
  service.
- "Compatibility" means that the service's **observable contract** does not change:
  - the GraphQL supergraph;
  - broker actions with their options and caller checks;
  - events and handlers;
  - workflow names, queues, partitions, policies, workflowId and idempotency;
  - the database schema;
  - `config.yml` keys and env;
  - HTTP routes and response codes;
  - observability operation names.

  File structure and internal classes are not part of the contract.

- Only intentional contract changes are allowed: they are listed in the step and in the PR. There
  are three such changes in this revision:
  - observability on the conductor server and the notifications metrics server;
  - removal of the `x-interpolation` authentication bypass;
  - removal of the dead `nest` exports of apps.
- Until step 10, bootstrap loads services in both formats: the old one (`runtimeDeclaration` and
  `loadServiceModule` with a single `*Module`, `bootstrap/src/service-registry.ts:16-23,41-42`) and
  the new one (`defineService`). This is transitional code inside a single monorepo, not backward
  compatibility.

## 1. How services are built today

Bootstrap (`services/bootstrap/src/main.ts`, `bootstrap.module.ts`) is already shared by all
services. It:

- loads the configuration and declarations of **all** configured services (`main.ts:43-54`);
- checks the topology;
- fills the RBAC and audited events registries;
- brings up observability, database pools, DBOS (queues, workflow applications, conductor), the
  broker and the cache;
- wires `ScheduleModule` for the `scheduler` role and brings up the health server;
- defines the shutdown order.

Current startup order:

1. Nest provider factories run in all roles.
2. Services' `onModuleInit`: servers (almost everywhere only in the `api` role), the control plane,
   registration of App actions and workflows.
3. `onApplicationBootstrap`: `BrokerHttpServer` and `DBOS.launch`
   (`packages/workflow-runtime/src/module/WorkflowModule.ts:70-90`).
4. `markReady` is called last (`main.ts:201`).

Shutdown order:

1. `ready=false`.
2. Drain the broker and DBOS (`main.ts:184-188`).
3. `app.close()`, that is, the services' `onModuleDestroy`.
4. `onApplicationShutdown`.

Everything else each service does on its own:

| Service          | Module, Kernel, context                                                                                                                                                                                                                                                                                                                                                     | HTTP                                                                                                                                                                                                                                                                                                                                                                                                                 | Workflows and background                                                                                                                                                                                                                                                                                                                                                                         | Contributions                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| audit            | `audit.module.ts` (10). Kernel (60) without extras, created in `onModuleInit`. The context is set via `enterWith` without `CacheSession`; the project and user getters throw if the value is missing                                                                                                                                                                        | admin GraphQL (103): `requireProject: true`; `requestId` is taken from `x-idempotency-key`, otherwise `request.id`. This is the idempotency key for comments                                                                                                                                                                                                                                                         | No workflows. `@BatchEventHandler(listAuditedEventTypes())`: the list is computed on import; if it is empty, startup fails                                                                                                                                                                                                                                                                       | owner of `auditedEvents`                                             |
| events           | `events.module.ts` (38). Kernel (68) executes `TransactionScript` **functions** (`executeScript`/`executeScriptReadOnly`). No context                                                                                                                                                                                                                                       | none                                                                                                                                                                                                                                                                                                                                                                                                                 | 3 own queues. `events.cleanupGlobal` runs on the shared `background_maintenance` with `partition: "global"`. `DispatchScheduler`: two `@Interval`s, a reentrancy guard only on `enqueueCoordinators`, registered only in the `scheduler` role. `CleanupScheduler`: two `@Cron`s, registered in all roles and checks the role internally. Repository: a single 469-line class with advisory locks | —                                                                    |
| project          | `project.module.ts` (39) with a top-level await of `loadWorkerProviders()`. Kernel (125): `runScript` with `readOnly`, `runWithWorkflowContext`. Context: `projectName`, `locale`, `requestTimestamp`, `CacheSession`. `BaseScript.run()` turns an error into a `handleError()` result                                                                                      | admin GraphQL (186): 6 SDL files, one of them external (`packages/reference-data/shared-locale.graphql`); `requireProject: false`                                                                                                                                                                                                                                                                                    | 4 workflows, `ProjectUpdateWorkflow` on `AggregateUpdateWorkflow`. Policies are written twice: as paths in the declaration and as closures in `@Policy`. `@Cacheable` (`projectByName`, `projectById`), `touchProject` under `InvalidationScope`. `FileEventHandlers` (retry 10). The `getCurrentProject` and `getProjectById` actions are used by iam and notifications                         | `auditedEvents`                                                      |
| media            | `media.module.ts` (57). CDN adapters are registered as an import side effect. Two S3 objects: the minio singleton (dependency `s3`) and `S3_CLIENT` (`object-storage`). Kernel (132): `UrlUploadActivity` on raw drizzle, a synthetic project in workflows                                                                                                                  | admin GraphQL (226): multipart (50 MB, 20 files, `preValidation` → 400), query depth 8, error masking, introspection only in dev; `requireProject: false`, `requireAuth: false`; seeding of the system bucket only in `api`, an error does not crash startup (`server.ts:59-78`); subscription `fileUploadFromUrlJobActivity`                                                                                        | 12 workflows on shared queues (`queues: []`), 4 of them `direct`; 2 `AggregateUpdateWorkflow`s; GC via `@Cron(EVERY_HOUR)` through `broker.runWorkflow`                                                                                                                                                                                                                                          | `auditedEvents` (7)                                                  |
| notifications    | `notifications.module.ts` (20). Kernel is created in `onModuleInit`. The data protection key in non-live environments is a literal. A synthetic project in workflows; repos are scoped by `getContext().project.id` and receive `DataProtectionService`                                                                                                                     | admin GraphQL (140) with `normalizeAdminGraphQLError`; `requestId` is taken from `x-idempotency-key`. **A second server** on `ports.metrics` in all roles: `/metrics` and `/healthz` with `SELECT 1`, without a logger or observability                                                                                                                                                                              | 5 workflows on `background_operations`/`background_maintenance`, 4 of them with `idempotencyStrategy`. `MaterializationWorkflowBase` gets the kernel via `Kernel.getInstance()`. Project data: a snapshot in the input; ingest loads it in a separate step. Retention via `@Interval(900000)`. A handler with a dynamic list of events; if the list is empty, the handler is not registered      | owner of `notificationDefinitions`; contributor to `appCapabilities` |
| workflow-control | `workflow-control.module.ts` (87): **two own pools** to the DBOS database in all roles. The main pool is sized by `workflows.workflow_control_database_pool_size`, the LISTEN pool has max 2. No Kernel, there is `kernel/AuthProvider.ts`. Context: `broker`, `repository`, `router`. `RepositoryTransactionManager` retries 40001/40P01 up to 3 times                     | admin GraphQL (116), `requestId` is taken from `x-idempotency-key`. **Conductor server** on `ports.conductor`, only `api`: WebSocket, `/readyz` = `plane.ready`, REST `/control/v1/*` behind an API key (SHA-256 and `timingSafeEqual`, key at least 32 characters), without observability                                                                                                                           | No workflows. Control plane: `setInterval(100)`, pg LISTEN, `pg_notify('wfc_<nodeId>')`; retention in the same loop on every `api`. Starts before the GraphQL server                                                                                                                                                                                                                             | —                                                                    |
| apps             | `apps.module.ts` (92): 24 providers plus up to 8 workflows depending on role. Exports are **used by no one**. `AppsWorkflowKernel` (`workflows/`, 92) with a synthetic project. Context (76)                                                                                                                                                                                | admin GraphQL (148): `requestId` is taken from `x-idempotency-key`, `/healthz` returns 503 until `runtimeHost` is ready. App subgraph ingress: a separate Fastify on `ports.app_admin_graphql` that proxies requests to each App's Fastify on `127.0.0.1:0`. Public ingress: `node:http` with a Fastify gateway (`@fastify/rate-limit` on Upstash) and a separate Fastify per App, port `public_http.port`           | The declaration **depends on configuration**: `runtime.ts` calls `discoverApps()` via a top-level await. App workflows (`AppWorkflowActivation` + `configName`) are registered before `DBOS.launch`. App actions and workflows are registered and removed dynamically. 2 scheduler classes with 3 `@Cron`s run in all roles and check the role internally                                        | owner of `appCapabilities`; `auditedEvents`                          |
| iam              | `iam.module.ts` (181). Kernel (513) is a factory in all roles, about 20 objects. Repos (`Repository.create`) receive `auth`, the keyring and the LISTEN bus (its own `pg.Pool`, max 2); Casbin is available as `repository.casbin`. The context is built in three places: GraphQL, `createUserContext` in actions, `buildWorkflowServiceContext` with deferred side effects | A single listener on `iam_http` (101) with `trustProxy`. Registration order: OAuth/OIDC plugin (1,326 lines, hosted UI 2,229, `rawRequestBridge` 362) → e2e route → `POST /internal/admin-context/resolve` (cache envelope for the gateway) → admin GraphQL (`requireAuth: false`, gateway claims or Bearer JWT, introspection always on). Its own `GET /` and `GET /healthz`. Observability with `surface: "admin"` | 26 workflows, 3 `AggregateUpdateWorkflow`s, sagas. Workflow options exist only in the declaration; policies are written twice (12 `@Policy` closures and paths in the declaration). 3 files contain several workflow classes each. 5 cache-mutation workflows are hardcoded in `ServiceBroker.ts:602-616`                                                                                        | `notificationDefinitions`, `auditedEvents`                           |

The repeated part moves into the platform: the Nest module, per-role registration, the admin GraphQL
server, the admin context, the ALS context, Kernel and `runScript`, drizzle and `TransactionalStep`,
the `Repository` and `Loader` aggregators, `BaseResolver`, the resolver registry. Everything
non-standard in the table must map to the points in section 3; there must be no table rows without
an extension point.

## 2. Decisions before step 0

Step 0 does not start without these four decisions.

### 2.1. Policy and workflow options are specified as data in decorators

Today these are two different mechanisms:

- **Admission on the caller side.** The check uses the declaration **data**
  (`ServiceBroker.ts:659-661` → `WorkflowAdmissionPolicy.ts:32-60`). It also works in a runtime
  where the workflow class is absent.
- **Execution and recovery.** Here `@Policy` with closures does the check.

Decision: on a workflow entrypoint, `@Policy` accepts only data, exactly in the shape of
`WorkflowPolicyDeclaration`.

```ts
@Workflow("projectUpdate", {
  execution: "queued",
  queue: "aggregate_mutations",
  group: "mutations",
  waitsFor: ["events.emit"],
})
@Policy({
  resource: "project.profile",
  action: "write",
  organizationPath: "context.organizationId",
  projectPath: "projectId",
})
async run(input: ProjectUpdateInput) { … }
```

- **`@Workflow` fields:** `execution`, `queue`, `group`, `partition`, `partitionDiscriminatorPath`,
  `idempotencyStrategy`, `waitsFor`, `configName`, as well as the current `compensationRetryPolicy`
  and `onCompensationExhausted`.
- **`@Policy` fields:** `resource`, `action` or `actionRule` (`installation`,
  `installation-update`), `organizationPath`, `projectPath`, `subjectPath`, `domain`.
- **One object for both checks.** The same `@Policy` goes both into the declaration and into the
  execution-time check: `createWorkflowAdmissionTarget` starts being used on the execution side as
  well. Closures in `@Policy` are allowed only on regular methods (use case, resolver), where no
  declaration is needed.
- **Literals only.** The CLI extracts values **statically** (AST), without importing modules. A
  non-literal is a `zaytra validate` error. This closes the former risk of "static declaration
  generation".
- **Names.** The workflow name is set in the decorator and prefixed with the service name, as today.
  `className` is the actual class name. Nothing is derived from file names.
- **Multiple classes per file are allowed.** This is how 3 iam files,
  `AppEndpointChangedWorkflow.ts` and `EventDeliveryWorkflow.ts` are structured.
- **Hardcoded names do not change:** `ServiceBroker.ts:259,602-616,617-639,833-840`.
- **Per-workflow check.** The path must produce the same value as the current closure. Currently
  `@Policy` closures are on 28 workflows (iam 12, media 9, apps 4, project 3). All of them only read
  an input field or build `project:${…}`, so they map one-to-one onto
  `organizationPath`/`projectPath`/`subjectPath`. The exception is a computed action on two apps
  workflows; `actionRule` covers it. Closures are rewritten into paths from the current declaration,
  because that is what admission currently relies on.

### 2.2. Where declarations live

- The CLI generates `.zaytra/build/services/<name>/declaration.json` from `service.ts` and the
  decorators. Generation is run by `yarn zaytra dev` (including watch mode), `build`, `test` and
  `e2e`. `zaytra validate` checks the file's freshness by a hash of the sources.
- The bootstrap of each runtime reads the declarations of **all** configured services before loading
  modules, as today (`main.ts:43`). If the file is missing or stale, startup fails with a clear
  message.
- **Dynamic declarations.** A service can export a separate lightweight module
  `src/declaration.dynamic.ts` with a function `({ config }) => WorkflowDeclaration[]`. The
  bootstrap of **each** runtime calls it before resolving the topology and adds the result to the
  static declaration. The module imports only discovery, not the service code. Currently only apps
  needs this: `appWorkflowDeclarations(await discoverApps())`.
- The declaration shape does not change (`packages/service-config/src/declaration.ts`): `roles`,
  `groups`, `workflows`, `queues` (with `applicationStrategy`, `onConflict` and partition fields),
  `dependencies`, `contributions`. `validateServiceDeclarations` also stays as is.

### 2.3. Lifecycle

The order is fixed explicitly. Where the current order is visible from outside, it is preserved.

```
startup:
  config + declarations of all services + contributions registries   (bootstrap, as today)
  infra-phase services  (by dependency graph; in all roles unless specified otherwise)
  repos
  domain-phase services
  lifecycle.onStart     (with role filter)
  registration of dynamic workflows and actions (apps)
  DBOS.launch + broker listener
  servers               (with role filter; only api by default)
  markReady → lifecycle.onReady
shutdown:
  ready=false → drain broker and DBOS → servers → lifecycle.onStop → services.close (in reverse order)
```

- Servers start **after** `DBOS.launch`, whereas today some of them start earlier, in
  `onModuleInit`. This is not visible from outside: readiness is still set last.
- The workflow-control control plane stays in `onStart`, so it still starts before the GraphQL
  server.
- Apps are registered in `onStart`, that is, before `DBOS.launch` and before the servers.
  `AppsHttpIngress.mount()` throws after `start()`, so the HTTP of all Apps is mounted before the
  ingress starts.

### 2.4. Characterization tests before migration

Today there is nothing to verify the migration with:

- there is no `e2e/` directory in the repository, although `packages/cli/src/scripts/e2e.ts:22`
  expects it;
- audit and project have no unit tests at all, iam has one.

Therefore step 0b is characterization tests on the current code. The source of scenarios is
`specs/canonical/services/<svc>/` (`SC-*`). The tests work only through external boundaries and do
not depend on the file structure. They must cover:

- GraphQL through the gateway: queries, mutations, error codes, `userErrors`;
- broker actions: results, caller checks, handler retries;
- workflow startup: idempotency, policy, queues, partitions;
- schedules in the `scheduler` role: workflowId and the retained executor;
- HTTP: `/`, `/healthz`, `/readyz`, iam OAuth and the admin-context resolver, the conductor API,
  apps ingress;
- two topologies: monolith (`config.yml`) and distributed (`config.e2e.yml`).

Tests that depend on the file structure are rewritten in their service's PR, and this is not
considered a contract change. List: `RuntimeDeclarations.spec.ts`,
`FileUploadFromUrlWorkflow.test.ts`, `NotificationEventHandlers.spec.ts`,
`service-linked-resource-policy.contract.test.ts` (iam),
`admin/src/domains/media/hooks/url-upload-contract.test.ts`.

## 3. `defineService` extension points

Everything below is specified in `src/service.ts`. A service without non-standard parts does not
need this file, but there are no such services among the platform ones.

### 3.1. Services

Named factories with a lifecycle. The result is available as `this.services.<name>` in use cases,
workflows, actions, handlers, resolvers, repos and HTTP plugins; the types go into `#service`.

```ts
services: {
  liveStateBus: service({
    phase: "infra",                                   // before repos; "domain" by default
    create: ({ config }) => new PostgresApplicationAuthLiveStateInvalidation(config.db),
    start: (bus) => bus.start(),
    close: (bus) => bus.close(),
    roles: "all",                                     // "all" by default, like Nest factories today
  }),
  urlUploadActivity: service({
    create: ({ db }) => new UrlUploadActivity(db),
    close: (a) => a.close(),
  }),
}
```

- **Two phases.**
  - `infra` receives `config`, `env`, `environment`, `db`, `broker`, `logger` and other `infra`
    services.
  - `domain` receives all of the same plus `repos`.
  - Repos receive the `infra` services.

  Within a phase the order is defined by the dependency graph; a cycle is a `validate` error. iam
  needs two phases: `auth`, the keyring and the bus are created before repos, and the remaining
  services after them.

- **Observability.** `observe: { dependency }` wraps the object with observability, as
  `providerFactory` does today. The health dependency is taken from the declaration's
  `dependencies`.
- **Per-environment substitutions** are ordinary code in `create`. The iam e2e substitutions keyed
  by `IAM_E2E_PROVIDER_VALIDATION` (provider validation and email delivery) and the in-memory rate
  limiter move here.
- **Tests.** `createServiceHarness("iam", { services: { … } })` substitutes services but does not
  change behavior by default. For example, the rate limit outside dev responds with 503, as today.

### 3.2. Database

```ts
database: {
  ref: "workflows",                     // database key; services.<name>.db by default
  pools: { listener: { max: 2 } },      // → this.db.pools.listener
  poolSize: ({ config }) => config.workflows.workflow_control_database_pool_size,
  transactionManager: RetryingTransactionManager,
}
```

- The migration schema is **not derived** from the service name. Migrations do not change: schemas
  are defined in SQL and `pgSchema`, `pgmigrations` stays where it is. CLI migrate still reads
  `migrations/domains/**` with the current `build.config.json` parameters (`databaseRef`, `schema`).
  These parameters move into `service.ts` without changing their values.
- `database: false`: the service has no database of its own.

### 3.3. Context

The context is built in three places, and each has its own hook. The extension type goes into
`#service`.

```ts
context: {
  graphql: (base, request) => ({ requestHeaders: …, currentUser: … }),
  action:  (base, call)    => ({ brokerCallContext: call, locale: … }),
  workflow:(base, wfCtx)   => ({ workflowAuthorization: …,
                                 deferredApplicationAdminSideEffects: wfCtx.defer ? [] : undefined }),
}
```

- **A shared ALS store.** It is visible to services at call time, to use cases and to the workflow
  base class. Therefore the deferred side effects of iam work without changes:
  1. closures from services write to the store;
  2. the workflow drains the store inside its `@TransactionalStep`;
  3. the workflow publishes them via `@SideEffectStep`
     (`ApplicationUpdateWorkflow.ts:132-196,256-272`).

  There is no platform `afterStep` hook.

- **`ctx.scope` instead of a synthetic project.** Today, outside an HTTP request (workflow, broker
  action, handler), notifications, media, apps and project substitute a "synthetic" project: the id
  is put into `name` and `displayName`, and `"UTC"` into `timezone`
  (`media/src/kernel/Kernel.ts:88,110-121`). The only reason is the type: `ctx.project` is required
  and describes a full project. The platform does it differently:
  - `ctx.scope: { organizationId, projectId? }` is always present: in HTTP, in actions, in
    workflows. Repos and loaders are scoped by it. By a count over the code this covers almost all
    reads: `project.id` and `project.organizationId` account for 101 of 108;
  - `ctx.project` is the real project from the gateway claims. It is optional by type and present
    only in `context.graphql`. It is absent inside workflows, actions and handlers;
  - if a workflow needs real project fields, they come as a snapshot in the input or via a
    checkpointed loading step, as in notifications.

  The substituted fields cease to exist, so every read of them outside HTTP becomes a compilation
  error. Such places are sorted out in the service's PR (only a handful are expected:
  `defaultLocale`, `displayName`, `email` in notifications, `defaultLocale` in media and apps):
  - if the result is not visible from outside, the place is rewritten to use `scope` or a snapshot;
  - if the substituted value was visible from outside (for example, an id instead of a name in some
    text), this is recorded as an intentional change of the step.

  The `context.workflow` hook remains only for the service's own fields (`workflowAuthorization` and
  the deferred side effects of iam; `projectName` is not needed for project). Project loaders in
  workflows return null, as today: there is no `adminContext` there.

- **`CacheSession` is enabled by default.** Audit currently works without it, but its behavior does
  not change: audit loaders do not use the cache. The characterization tests confirm this.

### 3.4. Admin GraphQL

The server is enabled by the presence of `graphql/admin/schema/`. The defaults are as in the current
`server.ts` files: introspection enabled, no depth limit, `requireProject: true`,
`requireAuth: true`, `requestId` equal to `request.id`. A service overrides only what differs:

| Service          | Options                                                                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| audit            | `requestId: "x-idempotency-key"`                                                                                                                                                                                     |
| project          | `requireProject: false`, `externalSdl: ["@zaytra/reference-data/shared-locale.graphql"]`                                                                                                                             |
| media            | `requireProject: false`, `requireAuth: false`, `serviceName: "MEDIA"`, `queryProtection: { maxDepth: 8, maskErrors: "production" }`, `introspection: "development"`, `uploads: { maxFileSize: 50 MB, maxFiles: 20 }` |
| notifications    | `requestId: "x-idempotency-key"`, `formatError: normalizeAdminGraphQLError`                                                                                                                                          |
| workflow-control | `requestId: "x-idempotency-key"`                                                                                                                                                                                     |
| apps             | `requestId: "x-idempotency-key"`, `health: ({ services }) => services.runtimeHost.isReady()`                                                                                                                         |
| iam              | `requireAuth: false`, `bearerFallback: validateAccessJwt`, `externalSdl: [shared-locale]`, `mount: "public"` (on the `http.public` listener)                                                                         |

- As today, the platform serves `GET /` (`{status, service, environment}`) and `GET /healthz`. The
  server starts only in the `api` role, the default port is `?? 0`, the logger is pino-pretty with
  the service prefix and `disableRequestLogging`.
- `externalSdl` includes SDL that lives outside the service directory. The same list is used by
  codegen (`contextType` points to the generated `#service`, the `LocaleCode` mapping, the
  `constraint` directives) and by `zaytra schema build`.
- Subscriptions via HTTP callback and drain are always enabled. The event source for a subscription
  is an ordinary service.
- The `x-interpolation` bypass is **removed** and not carried over into the platform: today in
  project and media it disables authentication completely. This is an intentional change. The dead
  `formatError` for `FORBIDDEN` in project is removed along the way.

### 3.5. Additional HTTP servers

```ts
http: {
  public:  { port: "iam_http", roles: ["api"], trustProxy: …, surface: "admin", health: false,
             plugins: [applicationAuthHttpPlugin, e2eDeliveryPlugin, adminContextResolverPlugin] },
  metrics: { port: "metrics", roles: "all", logger: false,
             health: ({ db }) => db.execute(sql`select 1`), plugins: [notificationMetricsPlugin] },
  conductor: { port: "conductor", roles: ["api"], readiness: ({ services }) => services.controlPlane.ready,
               plugins: [conductorWebSocketPlugin, controlApiPlugin] },
  appsIngress: { port: { config: "public_http.port" }, roles: ["api"], server: createAppsHttpIngress },
  appGraphql:  { port: "app_admin_graphql", optional: true, roles: ["api"], server: createAppsGraphQLIngress },
}
```

- **Roles and order.** `roles` is required. The order of `plugins` is the registration order.
- **Health and readiness** are set via callbacks or `false` (the service declares the route itself).
  iam has its own `GET /` and `GET /healthz`, so the platform does not register a duplicate.
- **Surface.** `surface` sets the surface name in observability. For iam it is `admin` for the whole
  listener, including OAuth, as today.
- **`server` is an escape hatch** for servers that the service builds itself: the Apps gateway on
  `node:http` and Fastify, the App subgraph ingress. The platform passes the port, the logger and
  the observability hooks, and the server is responsible for its own routes, health and
  observability (Apps already have them).
- **`optional: true`**: the server does not start if the port is not set. This is how
  `app_admin_graphql` works today.
- **Ports.** A port is given by the `ports.<key>` key or by an explicit path in the configuration
  (`{ config: "public_http.port" }`). Keys are not renamed: `cli/deploy/generate.ts:38-56` and
  `infra/federation/scripts/mesh-utils.ts:113` depend on them. `validateLocalPorts` starts checking
  `public_http.port` as well.
- **Intentional change:** conductor and the notifications metrics server get platform observability,
  which they currently lack.

### 3.6. Schedules

Schedules are classes in `src/schedules/*.ts`:

```ts
export class FileGarbageCollectorSchedule extends ServiceSchedule {
  @Cron(CronExpression.EVERY_HOUR)
  async run() {
    const hour = Math.floor(Date.now() / 3_600_000);
    await this.broker.runWorkflow(
      "media.fileGarbageCollectorGlobal",
      {},
      {
        workflowId: `gc:scheduled:${hour}`,
        source: "workflow",
        stepId: "run",
      },
    );
  }
}
```

- **Role on every tick.** The classes are registered in a runtime with the `scheduler` role, and
  **every tick** checks `serviceHasRole(service, "scheduler")`. The check returns false when
  `ZAYTRA_RETAINED_EXECUTOR=true` and after `beginRuntimeShutdown`
  (`service-config/src/configLoader.ts:217-220`).
- **Reentrancy.** The platform puts a reentrancy guard on the method. Today it is hand-written only
  on `enqueueCoordinators`. Methods where reentrancy is currently possible (`collectHealth`) get
  `reentrant: true` so that behavior does not change.
- **The tick body** is moved without changes: workflowId, `source`, `stepId`, `runWorkflow` or
  `startWorkflow`, error handling.

### 3.7. Workflows and queues

- **Queues and options.** `queues` in `service.ts` is the same `QueueDeclaration`, unchanged.
  Workflow options are set in `@Workflow` and `@Policy` (section 2.1).
- **Base classes remain:** `AggregateUpdateWorkflow`, `BrokerWorkflows` and the services' abstract
  bases (`OrganizationAccessWorkflow`, `CacheMutationWorkflow`, `MaterializationWorkflowBase`). Only
  the kernel source changes: `ServiceWorkflow` instead of `Kernel.getInstance()`.
  `transactionKernel` and `TransactionalStep` become part of the base class.
- **Starting from code:** `this.workflows.<name>(input, options)`. The options are the same as those
  of `broker.startWorkflow` today:
  - `idempotency` (`source`, `content`, `requestTimestamp`, `windowMs`);
  - `adminContext` or `workflowContext`;
  - `queueName`;
  - `enqueueOptions.queuePartitionKey`;
  - `workflowId`.
- **Dynamic registration (apps)** goes through the public API: `this.workflowRegistry.register` and
  `deregister`, `this.broker.register` and `deregister`. It is available from `onStart` and from
  services. Rollback and optional Apps (`required: false`) work as today.

### 3.8. Use cases

- **Transactions.** A `UseCase` is a class with `execute()`. By default it runs in a transaction;
  with `static readOnly = true`, without one. These are the counterparts of `executeScript` and
  `executeScriptReadOnly`.
- **The error contract** is selected by a base class option:
  - `errors: "throw"`: the default, for new services;
  - `errors: "result"`: replicates `BaseScript.run()` from project: calls `handleError()`, rethrows
    the error inside `InvalidationScope`, does not log Validation and Authorization errors.

  Project and all services that currently use `BaseScript` get `"result"`.

- **Events.** `TransactionScript` functions are rewritten into `UseCase` classes one-to-one. This is
  the only structural change to business code in the plan, and the transactional behavior of each
  function must be preserved.
- **Observability.** The use case operation is named `kernel.script`, as today
  (`service-runtime/src/Kernel.ts:175`). It can be renamed by a separate decision, but not as part
  of the migration.

### 3.9. Contributions

The registries stay **platform-level**: they are filled by the bootstrap of each runtime from the
declarations of all services before loading modules, as today (`main.ts:46-50`). The reason is that
they are read not only by their owners:

- RBAC is read by `service-runtime`, `graphql-resolver`, `request-context`, `rbac` and
  `project/ProjectCreateWorkflow.ts:43`;
- audited events are checked by producers (`event-contracts/src/audit.ts:28-31`).

What changes and what is fixed:

- **Registries are described by a single table.** Today bootstrap knows the registries by name.
  Instead, the platform declares a table of registries: key, zod schema, registration function. The
  table contains `rbac`, `auditedEvents`, `notificationDefinitions` and `appCapabilities`. A new
  registry is added to the table, not to the bootstrap code.
- **Reading.** `collectContributions(key)` returns the shape `{service, value}`. The contributing
  service's name is part of the notifications data (`templates/manifest.ts:31`, `registryVersion`).
- **Handler event lists** are computed at registration, not at import:
  - audit: `@BatchEventHandler(contributions("auditedEvents"), { emptyList: "fail" })`, like
    `assertEventHandlerTypes` today;
  - notifications: `{ emptyList: "skip" }`.
- **Who contributes today:**
  - `auditedEvents`: project, media, apps, iam;
  - `notificationDefinitions`: iam;
  - `appCapabilities`: notifications;
  - `rbac`: no one yet.
- **The iam `AdminContextResolver`** still resolves permissions using the static `AllResources`
  (`:114,144`). Moving it to the registry would change the claims the gateway receives.

### 3.10. Config and env

```ts
config: z.object({ … }),                      // the services.<name> section; the result is in this.config
env: {
  IAM_APPLICATION_AUTH_ROOT_KEYS: env.secret({ required: { environments: "all", roles: "all" } }),
  ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN: env.secret({ required: { environments: "all", roles: ["api"] } }),
  NOTIFICATIONS_DATA_PROTECTION_KEY: env.secret({ required: { environments: ["live"] },
                                                  devDefault: "zaytra-development-notifications-data-protection-key" }),
}
```

- **`required` specifies environments and roles.** This way the current checks become neither
  stricter nor weaker. The iam keyring keys are required in all environments and roles. The
  admin-context token is required in all environments, but only in `api`.
- **Env variables declared in the schemas:**
  - iam: `IAM_APPLICATION_AUTH_ROOT_KEYS`, `IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION`,
    `IAM_PUBLIC_BASE_URL`, `ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN`, `IAM_E2E_PROVIDER_VALIDATION`,
    `JWT_ISSUER`, `JWT_AUDIENCE`;
  - notifications: `NOTIFICATIONS_DATA_PROTECTION_KEY`;
  - apps: `APPS_SECRET_MASTER_KEY`, `APPS_PUBLIC_BASE_URL` (https in live),
    `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (fail-closed);
  - workflow-control: `WORKFLOW_CONTROL_API_KEY` (at least 32 characters);
  - media: `MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS`.
- **Platform configuration** is what every runtime needs. It stays in the platform:
  - `resolveWorkflowControlConfig` (the DBOS conductor URL and key; `main.ts:108,123-129`);
  - `ZAYTRA_WORKFLOW_ADMISSION_SECRET`;
  - `DBOS_CONDUCTOR_KEY` and `DBOS_CONDUCTOR_URL`;
  - `ZAYTRA_RETAINED_EXECUTOR`;
  - runtime `provenance` (`callAsApp`).
- **Moving into service schemas:** `iamHttpConfiguration.ts` (iam; computed in all roles, not only
  in `api`) and `AppsHttpIngressConfiguration.ts` (apps).

### 3.11. NestJS escape hatch

`nest: { imports, providers }` stays in the API for clients, but platform services do not need it:
the apps exports have no consumers, and everything else maps to the points above. If the platform
ever needs it, that is a signal to add an extension point.

## 4. Per-service plan

Common to every step:

- Business code is moved without changing logic: repos, use cases, workflows, resolvers, actions,
  handlers, SDL, migrations. Only base classes, imports and the way dependencies are obtained
  change.
- Workflow options and policies move from `runtime-declaration.ts` into decorators (section 2.1).
- After that, `runtime-declaration.ts`, `worker-providers.ts`, `*.module.ts`, `*.nest-service.ts`,
  `kernel/*`, `context/*`, `api/graphql-admin/server.ts`, `contextMiddleware.ts`, the `Repository`
  and `Loader` aggregators, `BaseResolver` and `ResolverRegistry` are removed.
- The dead `migrate.ts` files in services are removed too: migrations are run by the CLI.

### 4.1. audit: the pilot

- `service.ts`: `graphql.admin.requestId: "x-idempotency-key"` with a fallback to `request.id`.
- `AuditEventHandlers`:
  `@BatchEventHandler(contributions("auditedEvents"), { emptyList: "fail", retry: { maxAttempts: 10 } })`.
  The `caller.kind === "event"` check and the non-retryable 23505 and Zod errors stay in the
  handler.
- The Loader takes `orgId` and `projectId` from the context at creation; today they are passed to
  the constructor.
- The step verifies: the base GraphQL server, the context, loaders, handlers, platform registries.

### 4.2. events: a service without HTTP

- `database` by default, no `graphql`. `queues`: the same three queues. `events.cleanupGlobal` stays
  on `background_maintenance` with `partition: "global"`.
- `TransactionScript` → `UseCase` (section 3.8). `EventsTransactionalStep` moves into the base
  class.
- `schedules/`:
  - `DispatchSchedule`: two `@Interval`s; a guard on `enqueueCoordinators`, `collectHealth` gets
    `reentrant: true`.
  - `CleanupSchedule`: two `@Cron`s, workflowId `events:cleanup:<kind>:<day>`, `source: "workflow"`,
    `stepId: "cleanup"`.
  - The dispatch coordinator keeps workflowId `events:dispatch:<org>:tick:<tick>`,
    `source: "content"` and `duplicationPolicy: "return-existing"`.
- The `awaitDelivery` and `dispatchMetrics` actions get `{ readOnly: true }`. Dispatch metrics
  become a shared service for the schedule and the action.
- Subscriber lookup does not change: `config.services[*].broker_name ?? name`, the batch action
  `<svc>.<type>:batch`, retry is taken from the action metadata.
- The step verifies: a service without GraphQL, its own queues, schedules with the retained
  executor, names hardcoded in `ServiceBroker`.

### 4.3. project: the reference workflow service

- `scripts/` → `use-cases/` with `errors: "result"`; `static readOnly` is kept.
- Policies: `@Policy` closures are replaced with paths from the current declaration (section 2.1).
  Each of the 4 workflows is checked.
- `ProjectUpdateWorkflow extends AggregateUpdateWorkflow` does not change.
  `ProjectRepositoryBase extends Repository` keeps `touchProject` and `@Cacheable` (`projectByName`,
  `projectById`). `InvalidationScope` is opened by the platform's `TransactionalStep`.
- Context:
  - `context.graphql`: `projectName` and `locale` from the claims, `requestTimestamp`;
  - outside HTTP: only `ctx.scope`; `projectName = projectId` is no longer substituted (section
    3.3).
- Resolvers start workflows via `this.workflows.*` with the current options: time-window
  idempotency, `adminContext`, `queueName`, `queuePartitionKey`.
- `FileEventHandlers` (retry 10, workflowId `project:fileReferencesCleanup:<fileId>`) and the
  `getCurrentProject`/`getProjectById` actions are moved without changes.
- `graphql.admin`: `requireProject: false` and the external SDL.
- Intentional changes: `x-interpolation` and the dead `FORBIDDEN` are removed.
- The step verifies: path-based policy, `AggregateUpdateWorkflow`, transactional steps, cache
  invalidation, starting a workflow from a resolver, the use case error contract. After this step,
  project serves as the example for the documentation and the `zaytra add service` template.

### 4.4. media

- `services`:
  - `minio` (infra): the minio singleton, dependency `s3`, used in 7 places;
  - `objectStorage`: the `S3_CLIENT` wrapper, dependency `object-storage`;
  - `cdnAdapters`: the adapter registry, with registration in `create` instead of an import side
    effect;
  - `privateArtifactStorage`;
  - `urlUploadActivity` (domain): works on the raw `db`; its 250 ms polling loop is closed in
    `close`.
- All 6 places with `new CdnDeliveryService(repo)` and `MediaQueryResolver.ts:106-107` take the
  registry from `this.services.cdnAdapters`.
- `graphql.admin`: options from the table in section 3.4. Multipart `preValidation` responds with
  400 only for `/graphql`. The `fileUploadFromUrlJobActivity` subscription reads
  `this.services.urlUploadActivity`.
- `lifecycle.onStart({ roles: ["api"] })`: seeding of the system bucket with
  `SYSTEM_PROJECT_ID = 0000…`. An error is logged and startup continues.
- Outside HTTP: `ctx.scope` instead of a synthetic project (section 3.3); the only read of a
  substituted field (`defaultLocale`) is sorted out in the PR. Actions pass an explicit `requestId`
  (`project-provision:<id>`).
- `schedules/FileGarbageCollectorSchedule.ts`: the example from section 3.6.
- `config`:
  - the `s3` and `secrets` sections (`EnvSecretProvider` reads `service.secrets[ref]`);
  - env `MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS`;
  - `urlFetchPolicy` depends on `isSandbox`.
- Declaration: `dependencies: ["s3", "object-storage"]`, `contributions.auditedEvents` (7 events).
- Intentional change: `x-interpolation` is removed.
- The same PR fixes the admin test that imports media sources by path.

### 4.5. notifications

- `services`:
  - `dataProtection` (infra): repos receive it in the constructor;
  - `definitions`: `TemplateDefinitionRegistry` from
    `collectContributions("notificationDefinitions")` in the shape `{service, value}`;
  - `renderer`;
  - `ingress`: `NotificationIngressService` with retryable and non-retryable codes.
- Outside HTTP: `ctx.scope` instead of a synthetic project (section 3.3); repos are scoped by
  `scope.projectId`. Reads of `displayName`, `email` and `defaultLocale` are switched to the project
  snapshot that is already in the input.
- **Project data is obtained as today:**
  - enqueue: a snapshot in the input with the `NOTIFICATION_PROJECT_SNAPSHOT_MISMATCH` check;
  - ingest: loading via a checkpointed step;
  - delivery: fields in the input.

  There are no `project.getProjectById` calls inside steps with `retriesAllowed: false`.

- `context.action`: `withProject` with `locale = project.defaultLocale`. `context.graphql`:
  `locale`.
- The broker in use cases keeps the service identity. Two checks rely on this:
  - the self-call of `notifications.sendTest` (`caller.service === "notifications"`);
  - `enqueue` (`caller.service === definition.service`).
- `http.metrics`: roles `all`, `logger: false`, `health` via `SELECT 1`, drizzle `db`. The port is
  `ports.metrics`. It is not in `config.yml`, so `?? 0` remains.
- `graphql.admin`: `formatError: normalizeAdminGraphQLError`, `requestId: "x-idempotency-key"` (this
  is the idempotency key of `sendTest`).
- `NotificationEventHandlers`:
  `@EventHandler(contributions(...trigger types), { emptyList: "skip", retry: { maxAttempts: 5 } })`
  and the runtime filter `definitions.forEvent`.
- `MaterializationWorkflowBase` takes the kernel from `ServiceWorkflow`.
- `schedules/RetentionSchedule.ts`: `@Interval(900000)`, `startWorkflow`, workflowId
  `notifications:retention:<period>`, `stepId: "cleanup"`.
- Declaration: `contributions.appCapabilities` unchanged.
- Intentional change: the metrics server gets observability.

### 4.6. workflow-control

- `database`:
  - `ref: "workflows"`: the current name, known to CLI migrate and to `control_plane.database_ref`
    in the application row;
  - the `main` pool (size from `workflows.workflow_control_database_pool_size`) and the `listener`
    pool (max 2) in all roles;
  - `transactionManager: RetryingTransactionManager`: 3 attempts, no retry inside an outer
    transaction;
  - raw queries to `<systemSchema>.workflow_status` stay in `WorkflowRunRepository`.
- `services.controlPlane`: `ConductorControlPlane`, `CommandRouter`, dispatcher. `appNames` is
  computed from the whole topology; the keys are `workflowConductorKey` for each application.
- `lifecycle.onStart({ roles: ["api"] })` calls `initialize()`. `close` stops the interval, LISTEN
  and the pools. Retention stays in the control plane loop.
- `http.conductor`: roles `api`, `readiness` = `plane.ready`. The API key is checked as today.
- `graphql.admin`: `requestId: "x-idempotency-key"`. `context.graphql` adds `router`; the Loader
  receives `router`. `AuthProvider` becomes part of the platform resolver authorization.
- `resolveWorkflowControlConfig` stays in `service-config`.
- Intentional change: conductor gets observability, and `/control/*` gets into the route map.

### 4.7. apps

- `declaration.dynamic.ts`: `appWorkflowDeclarations(await discoverApps())` (section 2.2).
- `services` (`runtimeHost` in all roles):
  - `installations`;
  - `secrets` (`APPS_SECRET_MASTER_KEY`);
  - `receiverTokens`;
  - `registry`, `router`;
  - `brokerFacadeFactory`;
  - `contracts` (`collectContributions("appCapabilities")`);
  - `subgraphRegistry`;
  - `runtimeHost`.

  The App host, as today, receives the shared `DATABASE_CLIENT` and `DBOS_DATASOURCE`.

- `lifecycle.onStart` (all roles) calls `runtimeHost.start()`. It registers App actions and
  workflows before `DBOS.launch` and mounts the Apps' HTTP before the ingress starts. Role branching
  inside `registerDurableContract` and `startDefinition`, rollback and optional Apps are preserved.
- `onStop` / `close`: `runtimeHost.stop()` after the servers stop.
- HTTP servers: `http.appsIngress` (`server`, `public_http.port`) and `http.appGraphql` (`server`,
  `app_admin_graphql`, `optional`).
- `graphql.admin`: `requestId: "x-idempotency-key"`, `health` = `runtimeHost.isReady()`.
- Outside HTTP: `ctx.scope` instead of a synthetic project (section 3.3); `AppsWorkflowKernel`
  becomes `ServiceWorkflow`.
- `schedules/`:
  - `AppScheduleDispatcher`: 1 `@Cron`, reads `listSchedules()` and `runtimeHost.isReady()`;
  - `ReceiverTokenMaintenanceSchedule`: 2 `@Cron`s.
- `database` unchanged: migrations write to `apps` and `dbos` (`transaction_completion`), App
  migrations to `app_<code>`.
- `provenance: [apps]` remains runtime configuration.
- Intentional change: the unused `AppsModule` exports are removed.

### 4.8. iam: last

- **`services`, infra phase:**
  - `auth`: better-auth with `scopedDrizzleAdapter`; the global `getDatabase()` is replaced by
    passing `db`;
  - `keyring`;
  - `liveStateBus`: its own `pg.Pool` (max 2) from `config.db`, `start()` on creation;
  - `httpConfiguration`: in all roles.
- **Repos** (`Repository.create` becomes a repos factory). Kept: `forPlatform()`/`forApplication()`,
  its own `TransactionManager`, Casbin as `repos.casbin` with `initialize()`, and the models in
  `repositories/models/`.
- **`services`, domain phase:**
  - `keyringReady` (`assertKeyringReady`);
  - `applicationAuth`;
  - `rateLimiter`: in-memory in dev; outside dev, the current mode (503 and emergency buffers);
  - `emailDelivery` and `providerValidation`: e2e substitutions keyed by
    `IAM_E2E_PROVIDER_VALIDATION`;
  - `audit`, `adminAudit`;
  - `oauthClientManagement`, `adminManagement`;
  - `tokenValidation`;
  - `provisioning`, `secretRotation`, `applicationUserLifecycle`.
- **Close order:** `applicationAuth.clear`, `tokenValidation.close`, closing the bus.
- **Optional ports** (`EMAIL_DELIVERY`, `RATE_LIMIT`, etc.) become services with the current
  defaults. The SMS ports are exported but never injected anywhere; they are removed as dead code.
- **The `kernel` facade.** HTTP plugins (OAuth, hosted UI, the admin-context resolver) and
  `AuthProvider` access `kernel.repository.*`, `kernel.applicationAuthRateLimiter` and other fields
  in dozens of places. For the duration of the step, the plugins get a facade of the same shape
  assembled from `services` and `repos`, and their code does not change. The facade is removed in a
  separate PR after the step.
- **`http.public`:** `iam_http`, roles `api`, `trustProxy`, `surface: "admin"`, `health: false`.
  Plugins are registered in the current order; admin GraphQL is mounted on the same listener. The
  `ports.admin_graphql` alias and the conflict check are kept.
- **Context:**
  - `context.graphql`: `currentUser`, `requestHeaders`, `adminContext`;
  - `context.action`: `brokerCallContext` (`createUserContext`);
  - `context.workflow`: `workflowAuthorization` and, if `withContext({ defer: true })` is set, the
    collector of deferred side effects. Publishing side effects does not change (section 3.3).
- **Workflows.** Options move from the declaration into 26 decorators; 12 `@Policy` closures are
  replaced with paths. Files with multiple classes remain; the names of the 5 cache-mutation
  workflows do not change. `CacheMutationWorkflows` stops being imported unconditionally and is
  loaded per role, like the others.
- **`config` and `env`**: per section 3.10. The HTTP configuration is computed in all roles.
- **Declaration:** `contributions.notificationDefinitions` and `auditedEvents`. iam does not
  contribute to RBAC, and `AdminContextResolver` still relies on `AllResources`.
- **Tests and scripts.** `service-linked-resource-policy.contract.test.ts` and
  `scripts/generate-application-auth-openapi.ts` are switched to the new paths.

## 5. How compatibility is verified

For each service, before merging:

1. **Declaration.** In step 0 a snapshot of the current declarations of all services is taken (the
   `runtimeDeclaration` value after loading; for apps, with a fixed `config.yml`). The generated
   declaration (static plus dynamic) is compared with the snapshot. Only intentional differences are
   allowed.
2. **Admission.** For each workflow with a policy, the same matrix of inputs and contexts yields the
   same decision before and after: path-based `@Policy` versus the current declaration.
3. **GraphQL.** `zaytra schema build` before and after: the supergraph diff is empty, taking the
   external SDL into account.
4. **Broker.** The manifest (`BrokerManifestStore`) matches before and after: actions with options
   (`readOnly`, ZodSchema), handlers and retry. For apps, with a fixed set of Apps.
5. **Database.** Migrations do not change. `db migrate` on a clean database produces the same
   schema: the `pg_dump --schema-only` diff is empty across all schemas, including `apps`, `dbos`,
   `app_*`, `workflow_control`, `iam`, `notifications`.
6. **Configuration.** The same `config.yml`, `config.e2e.yml` and set of env variables start all
   runtimes. If an env variable is missing, the error occurs in the same environments and roles as
   today.
7. **Behavior.** The step 0b characterization tests pass without changes in both topologies. Tests
   tied to the structure are rewritten in the service's PR (section 2.4).
8. **HTTP.** Routes, response codes of `/`, `/healthz`, `/readyz` and server ports do not change,
   except for intentional changes.
9. **Observability.** Operation names (`kernel.script`, workflows, actions) and surfaces stay the
   same. Only intentional additions are allowed: conductor and metrics.

## 6. Work order

| Step | Status                                           | What                                                                                                                                                                                                                                                                                                   | Done when                                                                                         |
| ---- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| 0a   | Implemented; full integration acceptance is open | The `defineService` core in `service-runtime`: base classes, services in two phases, a context with three hooks, admin GraphQL, HTTP servers, schedules, lifecycle in the order of section 2.3, the platform registry table, path-based `@Policy`, `declaration.dynamic`. Bootstrap loads both formats | core unit tests are green; a test service on `defineService` passes all checks of section 5       |
| 0b   | Closed                                           | Characterization tests based on `specs/canonical` on the current code; snapshots of declarations, the manifest, the supergraph and the database schemas                                                                                                                                                | tests are green in both topologies on `main`                                                      |
| 1    | Done                                             | CLI: directory traversal, static extraction of decorators, `declaration.json`, `#service`, codegen with external SDL, `validate` checks, generation in `dev`/`build`/`test`                                                                                                                            | the audit and events `declaration.json` match the snapshot                                        |
| 2    | Cancelled in its original form                   | audit                                                                                                                                                                                                                                                                                                  | the checks of section 5 pass                                                                      |
| 3    | Cancelled in its original form                   | events                                                                                                                                                                                                                                                                                                 | same, plus schedules and the retained executor                                                    |
| 4    | Cancelled in its original form                   | project                                                                                                                                                                                                                                                                                                | same, plus admission policy; there is an example for the documentation and the template           |
| 5    | Cancelled in its original form                   | media                                                                                                                                                                                                                                                                                                  | same, plus uploads, subscription, GC, bucket seeding in `api`                                     |
| 6    | Cancelled in its original form                   | notifications                                                                                                                                                                                                                                                                                          | same, plus the metrics server, registries, the project snapshot                                   |
| 7    | Cancelled in its original form                   | workflow-control                                                                                                                                                                                                                                                                                       | same, plus conductor, a separate database, readiness                                              |
| 8    | Cancelled in its original form                   | apps                                                                                                                                                                                                                                                                                                   | same, plus dynamic declarations, registration of Apps before `DBOS.launch`, ingress, App subgraph |
| 9    | Cancelled in its original form                   | iam                                                                                                                                                                                                                                                                                                    | same, plus OAuth/OIDC, the admin-context resolver, sign-in, deferred side effects                 |
| 10   | Cancelled in its original form                   | Removal of the old path in bootstrap (`loadServiceModule`, `services.<name>.package`) and of the kernel facade in iam; the client template                                                                                                                                                             | the monorepo has no service `*.module.ts` and no `runtime-declaration.ts`                         |

Steps 0a, 0b and 1 come before phase 4 of the delivery plan (CLI). Steps 2–9 can run in parallel
with phases 2–3, and step 10 coincides with phase 3. Each of steps 2–9 is a separate PR after which
the platform is fully working.

If the next service lacks a point from section 3, it is added to the core **before** that service is
migrated, rather than worked around via `nest`.

## 7. Risks

- **iam.** OAuth, hosted UI and the admin-context resolver work with the raw request bridge and
  response-time equalization. Therefore the plugins do not change in this step and get their
  dependencies through the kernel facade. Before step 9, characterization tests for the application
  OAuth flow and for the admin-context resolver (cache envelope for the gateway) are mandatory.
- **Startup order.** Servers start after `DBOS.launch`, not in `onModuleInit`. This is not visible
  from outside, but readiness must be checked in both topologies. Recovery of App workflows after a
  restart is checked separately: they are registered before launch.
- **Policy.** Moving the project closures to paths may change the decision for edge-case inputs, so
  the matrix from check 5.2 is mandatory.
- **Declarations in dev.** A stale `declaration.json` leads to silent discrepancies. The safeguard
  is a hash check at startup and in `validate`.
- **Dropping the synthetic project.** Code that read the substituted `name`, `timezone` or
  `defaultLocale` outside HTTP is caught by the compiler. The risk is that the substituted value was
  visible from outside; such places are recorded as intentional changes and covered by
  characterization tests.
