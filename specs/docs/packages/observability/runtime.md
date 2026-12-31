---
tags: [observability, runtime, configuration, logging]
related:
  - specs/docs/architecture/production-observability-implementation-plan
  - specs/docs/packages/service-runtime/extensions
  - specs/docs/packages/service-runtime/logging
---

# Runtime observability: stage 2

## Owner and lifecycle

`createObservabilityRuntime` creates an object without a registry, timers, or collectors. When
metrics are explicitly enabled, `init()` creates one registry per process; a repeated `init` by the
same owner adds nothing, and a second active owner is rejected. `dispose()` releases the event-loop
monitor and the registry; a repeated call is safe. After dispose, a new owner can start from
scratch. Importing the root package does not attach the Sentry SDK and does not register metrics.

Bootstrap initializes the adapters before service modules are loaded. One health server serves all
assigned services and roles. `ready` becomes true after Nest, workflows, and the broker are
initialized; on shutdown it is cleared before drain. Service listeners are closed first, then the
health server and shared extensions. A startup error releases observability resources. External
telemetry backends do not take part in this lifecycle.

`configureRuntimeServerExtensions` sets a neutral defaults factory for the process's servers and
returns an unregister function. Explicit options of a specific server factory take precedence. The
attachment covers Fastify, Apollo, IAM HTTP, hosted Apps, and Apps ingress. No application handler,
resolver, script, workflow, or repository receives a telemetry API.

## Configuration

The `observability` section is optional. Without it, or with `enabled: false`, no extensions are
created, and the regular logger and health keep working. Metrics and JSON logging are enabled
independently:

```yaml
observability:
  enabled: true
  metrics:
    enabled: true
  logging:
    enabled: true
    level: info

runtimes:
  core:
    services: [iam, media]
    roles: [api]
    broker:
      base_url: http://core:10000
    health_host: 0.0.0.0
    health_port: 8081
```

This is a fragment of the shared configuration; the other required application fields are set
separately. `health_host` defaults to `0.0.0.0`, the port to `8081`. `global.environment` accepts a
name of letters, digits, `_`, and `-`, starting with a letter, up to 64 characters long. The
environment name does not enable adapters. The version and commit are taken from `ZAYTRA_VERSION`
and `ZAYTRA_COMMIT`; without values, `development` and `unknown` are used. The JSON logger uses the
shared `global.runtime`.

The schema reserves parameters for the following stages: `collectors.interval_ms` (15000 by
default), `timeout_ms` (5000, less than the interval), `concurrency` (1–8), `shutdown_timeout_ms`
(1–10000). It also validates `sentry.enabled`, `dsn`, and independent `errors`/`traces` with
`enabled` and a required `sample_rate` in `[0,1]` for an enabled event type. Their adapters are not
attached in stage 2: enabling Sentry and DBOS collectors belongs to stages 3–4. Disabled adapters do
not require secrets and do not validate unused values.

## Health and gateways

| Request                    | Response                                                                   |
| -------------------------- | -------------------------------------------------------------------------- |
| `GET /live`                | 204 while the process responds                                             |
| `GET /ready`               | 204 after startup, otherwise 503                                           |
| `GET /metrics`             | 200 with the Prometheus content type if metrics are enabled, otherwise 404 |
| Unknown path               | 404                                                                        |
| Method other than GET/HEAD | 405                                                                        |

The query string does not affect route selection. HEAD returns the same headers without a body. The
exposition does not run SQL and does not access the network. The readiness gauge is updated by the
lifecycle, regardless of whether anyone has requested `/ready`.

Gateway processes use the same optional schema via variables:

- `ZAYTRA_OBSERVABILITY_ENABLED=true` — general opt-in;
- `ZAYTRA_METRICS_ENABLED=true` — metrics;
- `ZAYTRA_LOGGING_ENABLED=true`, `ZAYTRA_LOG_LEVEL=info` — JSON logging;
- `ZAYTRA_ADMIN_HEALTH_PORT=4101` — gateway health server port;
- `ZAYTRA_HEALTH_HOST=0.0.0.0` — health server address;
- `ZAYTRA_ENVIRONMENT`, `ZAYTRA_VERSION`, `ZAYTRA_COMMIT` — gateway context.

Boolean vars accept only `true`/`false`; absence means false. Port values outside `[1,65535]` are
rejected before the listener is opened. The gateway explicitly awaits `init()` in the composition
root: the async `onYogaInit` is not used because Yoga does not await it. The schema hook clears the
initial not-ready state; the standard `onDispose` closes the health listener, removes abort
subscriptions, and releases the registry. Gateways keep their separate HTTP ports.

## Operations and metrics

A GraphQL operation is determined by `resolveOperation(operationName, document)` from the root
schema field in the executed operation: `Query.files`, `Mutation.fileCreate`,
`Subscription.<field>`. Fields from fragment spreads and inline fragments at the root level are
taken into account; aliases and `__typename` are ignored. Several distinct root fields yield `<Root>.*`, an
operation with only `__typename` yields `<Root>.__typename`. If `operationName` matches no operation
in the document, the label is `unknown`.

The label is computed after document validation, so a client cannot obtain a value outside the set
of root schema fields. Operation manifests are not used. The client-provided operation name, the
document hash, and GraphQL variables do not end up in labels.

An HTTP operation is determined by a static route table; other routes yield `unknown`. The static
values `graphql`, `health`, `app_graphql` contain no IDs from the URL. The HTTP active gauge is
decremented exactly once, including on connection abort. Apollo counts a request when the response
is sent, including on parse/validation failure; the gateway counts execution completion. A
subscription execution describes the creation of the stream, not each subscription event.

The broker counts one client boundary, the same way for local and remote calls; the server boundary
does not duplicate totals. The name is taken from the ActionRegistry or the authenticated runtime
manifest; unknown names are normalized to `unknown`. `source_service` and `target_service` are
limited to the configuration's composition and the declared broker names.

Process collectors publish CPU seconds, the start timestamp, RSS/heap/external bytes, and event-loop
lag with the `zaytra_runtime_` prefix. A custom managed Node collector is used: the standard
`prom-client.collectDefaultMetrics` does not provide dispose for GC/event-loop observers. `version`
and `commit` are present only in `zaytra_runtime_info`; there are no target labels.

For estimating the series budget: the HTTP counter is at most `S × U × R × 8 × 6 × 4`, duration is
`S × U × R × 8 × 4 × 16`, active is `S × U`. Here `S` is the number of declared services, `U` is
surfaces, `R` is static operations plus unknown; 16 is the buckets with +Inf, sum, and count. The
GraphQL counter is `U × (F+2) × 4 × 3`, duration is that number ×16, where `F` is the number of root
schema fields of the surface; 2 is the values `*` and `unknown`. The registry creates series only
for observed combinations. A fixture with 100 random operation names checks two outcome series and
an exposition smaller than 25 KB.

## Logs and context

### Detail mode

`observability.detail` selects the projection of logs and Sentry events: `redacted` (default) or
`diagnostic`. Gateways read `ZAYTRA_OBSERVABILITY_DETAIL`. The mode is set explicitly and is not
derived from the environment name; the deploy profile rejects `diagnostic` for
`ZAYTRA_ENVIRONMENT=production`.

`diagnostic` is intended for environments without real data (stage). It keeps the original `message`
(up to 2048 characters) and all structured fields (depth 6, up to 100 keys, arrays up to 50
elements, strings up to 4096 characters). `error`/`err` are serialized as `type`, `message`, `code`,
`status_code`, GraphQL `extensions`, other own properties in `details`, the full `stack` (up to 50
frames), the `cause`/`originalError` chain (up to 5 levels), and `errors` of an `AggregateError`.
Values of keys such as `password`, `secret`, `token`, `authorization`, `cookie`, `apiKey`,
`privateKey`, `credential`, `signature`, `dsn`, `cvv`, `cardNumber`, `iban`, `ticket`, `otp` and
`code_verifier` are replaced with `[REDACTED]`. Text masking covers `Bearer`/`Basic` credentials,
userinfo in URLs, password and token assignments, one-time codes and tickets, and the token segment
of recovery paths. HTTP request, reply, and stream objects are reduced to `method`, `url` without
the query, `route`, `status_code`. The `x-zaytra-e2e-test` header (URI-encoded test name) goes into
the `e2e_test` field.

The projection runs once in `formatters.log`: `logMethod` passes the original fields, and a mixin
adds context. Previously, the repeated projection lost the stack in `redacted` mode as well.

### Redacted

A single JSON sink is attached to the Nest logger, Fastify child loggers, and the standard Hive
writer. In `redacted` mode the logger keeps only allowed scalar metadata; nested
params/context/input/output, credentials, request/response, variables, and SQL are not serialized.
Unknown errors get a safe type/message/code and shortened code locations without the original
message and causes. Free text is length-limited; URLs, emails, Bearer tokens, and typical secret
assignments are masked. Existing logger calls must not pass PII in free text: full semantic
redaction of such text is impossible without a contract.

The HTTP callback scope keeps the request/trace context via AsyncLocalStorage. The boundary accepts
a UUID or 16 to 32 lowercase hexadecimal characters as the request ID. It creates a new UUID if
the header is absent or invalid. Invalid trace parents are discarded. The gateway carries
the context into subgraph headers, Fastify into the broker context source, and the broker into the
existing transport envelope. The logger also reads the incoming broker scope. Startup and background
logs do not create request IDs. The execution observer adds operation/result_code/duration_ms to
broker completion logs.

### Which errors are logged

| Source                                             | Record                                                                                                    | Level                                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| HTTP access log                                    | `HTTP request completed` with `method`, `route`, `status_code`, `result_code`                             | info / warn for 4xx and GraphQL business errors / error for 5xx and GraphQL system errors |
| Fastify `onError`                                  | `HTTP handler failed` with the original error, before custom error handlers                               | error / warn                                                                              |
| Apollo `didEncounterErrors`                        | `GraphQL operation failed` with `path` and `originalError`; `formatError` masks the response, not the log | error / warn                                                                              |
| Gateway, its own GraphQL errors                    | `GraphQL operation failed`; subgraph errors are logged by the subgraph                                    | error / warn                                                                              |
| Broker, kernel, provider, workflow (`reportError`) | `Operation failed` with the exception                                                                     | error for system, warn for expected                                                       |
| Step attempt                                       | `Step attempt failed` on every attempt                                                                    | warn                                                                                      |
| Execution completion                               | `Runtime operation completed`                                                                             | info / warn for system_error                                                              |
| `uncaughtException`, `unhandledRejection`          | `Uncaught exception` / `Unhandled promise rejection`                                                      | fatal                                                                                     |

Process errors are logged independently of Sentry; the rules for installing the `unhandledRejection`
listener are the same as for the Sentry monitor. The Nest adapter supports `error(message, stack)`,
`error(error)`, `error({ error, ...fields }, message)`, and `warn(message, { ...fields })`; the last
string argument in Nest is `context`. Pass the error as an object in the `error` field, not as
`error.message`.

Launchers (`deploy/framework/runtime/launch.cjs`, the `zaytra-runtime` bin of the `zaytra` package)
add `--enable-source-maps` to `NODE_OPTIONS`, so stack frames point to the TypeScript sources.

## Consolidation and tests

The infrastructural Apps metrics server (`zaytra_apps_up`) and its local port in the e2e config have
been removed. It has been replaced by the shared runtime info/ready. The existing Notifications
domain endpoints and specialized domain diagnostics are unchanged. The unused async-SLI publisher
has been removed; domain/SLO metrics are not registered in the new registry.

Contract tests: `packages/observability/test/stage2.test.ts`. They do not open TCP listeners and do
not use a browser, a database, or a telemetry backend. They check the lifecycle, opt-in, health
routes, ports, signatures/cardinality, Fastify injection, Apollo execution, nested broker calls,
correlation isolation, JSON projection, and logger sink failure.
