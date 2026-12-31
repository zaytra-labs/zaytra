---
tags:
  - architecture
  - configuration
  - devops
related:
  - specs/docs/architecture/overview
  - specs/docs/architecture/service-boundaries
---

# Project configuration

## Role-based composition

Bootstrap reads `zaytra.yml` (or `CONFIG_FILE`) via `getConfig()`, substitutes environment variables
and applies `ZAYTRA_RUNTIME`. A `runtimes.<name>` entry assigns services, roles and `worker_groups`.
The old `services.<name>.runtime` field is rejected.

Before the application context is created, bootstrap checks the single API owner of each service,
group ownership, command and queue declarations, the child workflow wait graph, conflicts between
enabled listeners and shared database compatibility. A pure `runtime-declaration.ts` does not start
the service module; `runtime.ts` provides deferred loading. Executors are selected by workflow mode:
direct ones for the API, background ones by worker groups.

The API starts regular commands via `DBOS.startWorkflow` without a queue and accepts the rest via
`DBOSClient.enqueue`. An API with direct commands and a worker call `DBOS.launch` with an explicit
`listenQueues`. For an API without the worker role, this list is empty. Only the scheduler starts
scheduled commands. Metrics and utility readiness are available to all roles.

## Live and sandbox modes

`global.environment` accepts only `development`, `staging` or `production`. The mode is derived from
the environment and is not set in any other way (`deploymentMode` in `@zaytra/service-config`):

- `sandbox` — `development`: local development and e2e. Test Apps, simulators, the test action proxy
  and development encryption key values are allowed.
- `live` — `staging` and `production`. Everything needed for operation is mandatory; a missing value
  stops startup, and there are no development defaults.

In live, startup stops if:

- the runtime contains the `test` service or `services.test` is set;
- one of the `TEST_ACTION_PROXY_PORT` or `IAM_E2E_PROVIDER_VALIDATION` variables is set;
- the sandbox-only App `test-twilio` is enabled;
- `zaytra-smtp.allow_private_network` or `zaytra-smtp.allow_insecure_smtp` is enabled;
- `APPS_SECRET_MASTER_KEY`, `NOTIFICATIONS_DATA_PROTECTION_KEY`, `ZAYTRA_BROKER_TOKEN` and
  `ZAYTRA_BROKER_TOKENS` are not set;
- `APPS_PUBLIC_BASE_URL` or `IAM_PUBLIC_BASE_URL` do not use HTTPS, or IAM behind a reverse proxy
  has not received `trusted_proxy_cidrs` and `external_paths`.

Apps receive the mode in `AppDeploymentConfig.mode`; App configuration cannot override it. Code
checks the mode via `isLive` and `isSandbox`, not via `NODE_ENV` or a comparison with `production`.

## Configuration sections

- `global`: environment, log level and the selected runtime.
- `admin`: enabling the Admin UI, the internal Next listener, the public ingress and the upstream
  address of Admin GraphQL.
- `shared`: optional YAML anchors for resources.
- `services`: databases, S3, ports, Apps settings and an optional `broker_name`.
- `runtimes`: assignments of `services`, `roles`, a shared `worker_groups` list applied to the
  runtime services that support them, the API `broker.base_url`, the utility `health_port` and
  explicit `provenance` permissions for Events and Apps.
- `database`: per-process business database pool sizes — the shared service pool `pool_size`
  (default 10), the minimum number of retained connections in the shared pool `pool_min` (default 0;
  not more than the maximum) and the DBOS transactional step pool `transaction_pool_size` (default
  8). At startup the shared pool is warmed up to `pool_min`; the setting does not apply to DBOS
  pools. Services do not create their own pools to the business database, except dedicated `LISTEN`
  connections.
- `workflows`: `dbos_database_url`, the optional `dbos_pooled_database_url`, `schema`, a stable
  `app_name`, `execution_version`, `admission_secret`, `drain_timeout_ms`, system pool budgets and
  queue polling.
- `runtimes.<name>.system_database_pool_size`: an optional override of
  `workflows.system_database_pool_size` for the processes of this runtime, for example for
  background workers with many queues. The value must leave headroom above
  `system_database_polling_concurrency` and `max_concurrent_queue_dispatches`, otherwise the
  configuration is rejected.

`health_port` defaults to 8081. An API runtime must declare a broker endpoint; a background runtime
does not declare one. Service API ports of disabled roles do not take part in the conflict check;
metrics, readiness and enabled internal listeners of hosted Apps do.

## Local Redis

The Apps HTTP ingress and IAM outside sandbox environments use `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` for shared rate limits. The root Docker Compose starts `redis` and
`redis-rest`, an Upstash-compatible REST proxy; counters and Lua scripts are executed by Redis. The
local URL is `http://127.0.0.1:8079`, the token is `zaytra-local-redis-token`. The REST port is
available only via loopback; the Redis TCP port is not published externally.

The values are set in `.env.example` at the project root; copy them to `.env` next to it. The
`Run Full Dev Stack` task starts Redis together with the rest of the infrastructure and waits for a
`PONG` response from the REST proxy before running migrations and the runtime. When starting
separately, run `docker compose up -d redis-rest` before `yarn zaytra dev`. A Redis failure keeps
the regular ingress failure behaviour: request limits are not replaced by process memory.

## Apps secrets in local dev

`APPS_SECRET_MASTER_KEY` protects installation secrets and receiver tokens. The local value
`zaytra-development-apps-secret-key` matches the platform sandbox default; in live the key is
mandatory. `APPS_PUBLIC_BASE_URL` defaults to `http://localhost:10096`; for callbacks from an
external provider, replace it with the public HTTPS URL of a tunnel to port 10096. Restart the
runtime after changing env. Enabling an App in `zaytra.yml` registers it in the catalog;
installation and setup are done through Admin for a specific project.

## Admin UI in the monolithic image

Admin is part of the single immutable runtime image, but it is not a domain service and is not
included in `runtimes.<name>.services`. The `admin.enabled` field controls starting the already
built artifact. The image contents do not depend on this field: a change to the `admin/` sources
requires a new digest of the whole runtime image.

In `ZAYTRA_MODE=all` mode, the container launcher starts bootstrap, both federation gateways and the
Next standalone server. The `admin.ingress` listener is the only public entry point of Admin:
`admin.graphql.public_path` is proxied to `admin.graphql.upstream_url` over HTTP, and other requests
are routed to `admin.server`. `/live` and `/ready` belong to the launcher.

The browser client uses a relative GraphQL URL, so the same digest can be promoted between
environments. Internal upstream URLs are resolved from `zaytra.yml` at container startup and are not
embedded in the JavaScript bundle.

## Admin shell runtime configuration

The Admin shell is built once and shipped in the `zaytra` package (`dist/admin-shell/`), so nothing
from the customer configuration is baked in during `next build`: the shell has no `NEXT_PUBLIC_*`
variables. At startup the shell server reads `zaytra.yml` (`CONFIG_FILE` or an upward search from
`cwd`) and the `ZAYTRA_VERSION` env. The shell validates only `global.environment`, `admin` and
`observability` (`@zaytra/service-config/admin-shell`): it does not read the service, database and
S3 sections, and their unsubstituted `${VAR}` values in the `admin` container (swarm) do not prevent
startup. The root layout is rendered per request and passes a safe object to the browser: inline
JSON `<script id="zaytra-admin-runtime-config">` for code outside React (`getAdminRuntimeConfig()`
in `admin/src/runtime-config/client.ts`, Sentry, Apollo, remote loading) and a React context
(`useAdminRuntimeConfig()`).

| Source                                         | What the shell gets                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| `admin.graphql.public_path`                    | Browser GraphQL endpoint (HTTP)                                             |
| `admin.asset_origins`                          | Origins of extension remote modules in addition to the shell origin         |
| `.zaytra/build/admin/extensions.dev.json`      | Origin of the `zaytra admin dev` dev server, only with `ZAYTRA_ADMIN_DEV=1` |
| `admin.branding`                               | Name, logos, favicon and theme tokens                                       |
| `observability.sentry`, `observability.detail` | Sentry browser and Node ([[specs/docs/packages/observability/sentry]])      |
| `global.environment`, `ZAYTRA_VERSION`         | Environment and release                                                     |

```yaml
admin:
  asset_origins:
    - https://cdn.example.com # scheme://host[:port], no path
  branding:
    product_name: Acme Admin # <title> and logo alt; Zaytra by default
    logo_url: /brand/logo.svg # absolute http(s) URL or a path from the origin root
    logo_mark_url: /brand/mark.svg # collapsed sidebar; logo_url by default
    favicon_url: https://cdn.example.com/favicon.ico
    theme:
      color_primary: "#ff5500" # --primary of the shadcn/ui theme, hex
      border_radius: 6 # radius of regular controls in px, 0–24 (--radius is 2px larger)
      font_family: "Inter, sans-serif" # replaces the default Geist font
```

Without `admin.branding`, the shell looks like the standard Zaytra admin. The theme accepts only the
listed tokens; an unknown key, an invalid color or an origin with a path is rejected during
configuration validation. A configuration error surfaces at shell startup: Next does not prepare the
server and responds with 500.

With local `yarn dev`, Next.js accepts `/graphql` and proxies it to the Admin gateway
`http://127.0.0.1:4001/graphql` before checking page routes. The address can be overridden via
`ADMIN_GRAPHQL_UPSTREAM_URL` in the Admin process environment. This rule applies only in dev mode;
the production build uses the container launcher ingress.

## DBOS and process shutdown

In a generated project, runtime and migrations inherit the direct connection from
`shared.db.default` when `DBOS_DATABASE_URL` is unset or empty. Setting `PGDATABASE=myapp` before
the first Compose startup selects `myapp` for business data, DBOS and Workflow Control. The system
tables use the `dbos` and `workflow_runtime` schemas. To isolate them, provision
a separate database and point `workflows.dbos_database_url` at it through `DBOS_DATABASE_URL`.
Operator inspection uses its own pool on the same system database.

Before registering queues, each runtime runs the standard SDK command `dbos schema` with the
configured system database URL and schema name. It creates the system tables without starting the
executor. The runtime prepares its command windows and scheduled task buckets in `workflow_runtime`
under a transaction lock. A schema preparation error aborts startup; a pure scheduler does not call
`DBOS.launch`. The `dbos.transaction_completion` table is an exception: the datasource creates it in
the business database for atomic commit together with the domain records of a transactional step.

The monorepo and generated projects default to `postgres` in `shared.db.default.database`. Compose
forwards the optional `PGDATABASE` override and otherwise uses the image default. E2E runs provision
isolated business and system databases with unique names.

To connect through PgBouncer in `transaction` mode, pass the pooler URL via
`workflows.dbos_pooled_database_url` or the `DBOS_POOLED_DATABASE_URL` environment variable. The
`workflows` setting takes precedence over the environment variable. Both registry clients can use the pooler. The executor uses the direct URL for session-level LISTEN. Both URLs must lead to the same database on the same primary. Schema
preparation, the idempotency lock pool, scheduled task buckets and Workflow Control pools use the
direct URL. Without a pooler URL, all operations go through `dbos_database_url`.

The retention period for completed DBOS history is set by `workflows.history_retention_seconds`
(3600 seconds by default); history is kept for at least a minute regardless of the value. Service
code does not depend on the period: an outcome needed after completion is stored in domain tables
([[specs/docs/patterns/workflow-outcomes]]).

The scheduler runs cleanup every five minutes with a separate system connection and batches of
`workflows.history_retention_batch_size` rows (500 by default).

Each DBOS executor, including the API, uses `system_database_pool_size` system database connections.
Of these, at most `system_database_polling_concurrency` are occupied by DB-backed waits at the same
time. The API client
has separate `client_database_pool_size` and `client_database_polling_concurrency`. Time-window
idempotency advisory locks use `advisory_lock_pool_size`, Workflow Control uses
`workflow_control_database_pool_size`. All values are per-process limits and are multiplied
by the number of replicas.

`queue_polling_interval_ms` sets the minimum polling interval per queue name, not per worker group.
The defaults and the local, e2e and Helm profiles use the same intervals:

| Queue                    | Interval, ms |
| ------------------------ | -----------: |
| `aggregate_mutations`    |         1000 |
| `background_operations`  |         1000 |
| `background_maintenance` |        30000 |
| `bulk_operations`        |         5000 |
| `projection_updates`     |         5000 |
| `event_dispatch`         |         1000 |
| `event_delivery`         |         1000 |
| `event_handler_attempts` |         1000 |

If an explicitly set map has no entry for a queue name, bootstrap uses 1000 ms. Worker group keys
are not used. The interval is applied when the queue is registered; a configuration change requires
a runtime restart. This is a minimum polling interval, not a guarantee of when a job starts.

DBOS adds jitter and backoff under contention. `dbos schema` runs before the runtime starts; so
`DBOS.launch()` runs with `runMigrations: false` and only checks the prepared schema.

All runtimes use one system database, schema and explicit execution version. `app_name` sets the
prefix: the actual application name is `<app_name>--<runtimeName>`, identical for the replicas of
one runtime. Queues and enqueue specify the application of the assigned executor; the internal
recovery queue for direct commands stays in the API runtime application. DBOS recovers pending workflows during launch
for the same executor ID and application version. The executor ID is the runtime name followed by
a colon and the replica identity. Swarm supplies a stable task slot in `ZAYTRA_EXECUTOR_SLOT`.
Other deployments use `global.instance` by default. Keep identities unique among live replicas
and stable across replacements. Restart a compatible replica for every lost slot. Live peers
do not take over a missing slot automatically. Operator observations have no effect on recovery.

`ZAYTRA_WORKFLOW_ADMISSION_SECRET` overrides `workflows.admission_secret` and must match between the
API and workers. The secret signs the ID, operation, version and durable arguments of a command; the
worker checks the signature and its group before the workflow body.

After lifecycle hooks complete, the utility HTTP endpoint returns 204 and the API broker becomes
ready. On SIGTERM/SIGINT, readiness is withdrawn, the scheduler stops new runs, the broker stops
accepting, and DBOS stops receiving. When `drain_timeout_ms` expires, the process exits; unfinished
durable jobs remain for the next launch of that executor. A lost response does not mean a rollback.

See [[specs/docs/configuration/service-runtime-routing]] and
[[specs/docs/configuration/deployment-profiles]].

The `${NAME:-fallback}` substitution uses the fallback when NAME is missing or empty. Such a
placeholder does not require a mandatory deploy binding; a plain `${NAME}` keeps that requirement.
