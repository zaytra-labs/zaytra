---
tags: [observability, sentry, backend, admin]
related:
  - specs/docs/architecture/production-observability-implementation-plan
  - specs/docs/packages/observability/runtime
---

# Sentry for Backend and Admin

## Setup

Bootstrap loads `@sentry/node` dynamically when `observability.enabled: true` and
`sentry.enabled: true`, before the Nest context is created. Importing observability by itself does
not initialize the SDK. Metrics, logging, errors, and traces are enabled independently. Server
factories receive the standard Fastify/Apollo plugins; the broker, provider factory, and workflow
runtime receive observers and `reportError`. Application handlers, resolvers, scripts, and workflow
bodies do not change.

```yaml
observability:
  enabled: true
  shutdown_timeout_ms: 1000
  sentry:
    enabled: true
    dsn: "${SENTRY_DSN}"
    errors:
      enabled: true
      sample_rate: "${SENTRY_ERRORS_SAMPLE_RATE}"
    traces:
      enabled: true
      sample_rate: "${SENTRY_TRACES_SAMPLE_RATE}"
```

The DSN is substituted from an external configuration source; the example contains no working
secret. The environment is taken from `global.environment`, the runtime from `global.runtime`. A
release is required when Sentry is enabled: `ZAYTRA_VERSION`, or else `ZAYTRA_COMMIT`. The
environment does not select sampling. Rates are required only for an enabled channel, in the range
`[0,1]`; a disabled channel gets `0`. The configuration is validated before readiness without any
network access.

## Admin: browser and Node

The Admin shell is built once and shipped in the `zaytra` package, so Sentry for admin is configured
by the same `observability.sentry` block in `zaytra.yml` as bootstrap, not by environment variables
and not by values baked in at `next build`. The environment is taken from `global.environment`, the
release from `ZAYTRA_VERSION` (`development` by default), sampling from
`sentry.errors`/`sentry.traces`; `detail` and `expected_errors` work the same way as in the backend.

- Node: `instrumentation.ts` reads `zaytra.yml` on server start
  (`admin/src/runtime-config/server.ts`) and initializes the SDK. A configuration error surfaces at
  startup: Next does not prepare the server and responds with 500. The shell does not use the Edge
  runtime.
- Browser: the root layout passes a browser-safe runtime configuration object into the HTML
  (`<script id="zaytra-admin-runtime-config" type="application/json">`), and
  `instrumentation-client.ts` initializes the SDK from it before hydration. The object contains only
  the DSN, environment, release, rates, and policy flags.
- `tracePropagationTargets` — the shell paths and `admin.graphql.public_path`.

The SDK is loaded only on opt-in. The shared policy lives in the dependency-free module
`packages/observability/src/sentry-policy.ts`; the browser does not import the Node adapter. Session
Replay, automatic session tracking, and Sentry Logs are disabled. `withSentryConfig` is always
applied with fixed options and does not depend on the build environment; release creation and source
map upload are disabled, and no auth token is required.

The React global error boundary uses the shared capture adapter. Next.js request and router
transition hooks delegate to the standard SDK. A separate Apollo ErrorLink reports
transport/protocol errors while preserving the existing refresh flow. GraphQL resolver errors belong
to the backend. A Next.js hook may pass the route template and a valid request ID; the raw request
URL is not exported.

## Diagnostic detail and expected errors

With `observability.detail: diagnostic` (gateway: `ZAYTRA_OBSERVABILITY_DETAIL`), `beforeSend` keeps
the original exception type and message (up to 2048 characters). Messages and fingerprints mask
credentials and one-time authentication links. For frames the policy keeps `filename`, `abs_path`,
`module`, `function`, line/column. The `e2e_test` tag is taken from the `x-zaytra-e2e-test` header.
Other privacy rules do not change.

`sentry.expected_errors: true` (gateway: `SENTRY_EXPECTED_ERRORS_ENABLED=true`) sends expected
errors at the `warning` level instead of dropping them. Disabled by default.

## Classification, privacy, and ownership

Expected GraphQL validation/auth/not-found/rate-limit codes, HTTP 400/401/403/404/422/429, and
`ValidationError`/`AuthorizationError`/`ZodError` are not sent unless `expected_errors` is enabled.
An unknown type is treated as a system error. Errors are filtered before capture and again before
sending. GraphQL `originalError` is unwrapped; a WeakSet does not retain exceptions after GC and
suppresses repeated capture of the same object at nested boundaries within a process. This is not
global deduplication across independent processes.

In `redacted` mode the policy builds the exported event from an allowlist. Original exception
messages, filesystem paths, request data/headers/cookies/URL, user, extra, breadcrumbs, attachments,
and arbitrary contexts are removed. Stack frames keep line/column numbers and the
application/dependency flag. Tags: `environment`, `release`, `runtime`, `service`, `operation`,
`error_code`, `provider`; the operation is taken from trusted descriptors, limited to 2000 names.
Automatic spans with an unknown name get `application`; SQL, HTTP URLs, GraphQL document/variables,
and span attributes are not exported.

The correlation context allows only the listed request/trace/span/workflow/event/diagnostic IDs in
UUID/hex format. The backend reads HTTP and broker context at capture time. Identifiers are not
turned into tags. Sampling `1` does not weaken redaction.

Provider/broker errors inside a workflow are not captured on every retry attempt. An error that
escapes the outer workflow body after retries are handled belongs to the workflow reporter. Steps do
not create separate issues. The current workflow hook reports completion of the **body**, not the
durable terminal status of DBOS: a worker crash outside the body or a failure to write the terminal
state are not covered by a separate hook. This adapter should not be treated as confirmation of a
durable terminal failure.

## Failures and shutdown

Capture does not wait for the transport. The SDK buffer is limited to 30 envelopes; dispose is
limited by `shutdown_timeout_ms`, and repeated dispose is safe. A transport rejection/timeout does
not change the response, the result of a broker operation, or the original exception. The process
error monitor is removed on dispose. The backend uses `uncaughtExceptionMonitor`, preserving the
standard Node behaviour for fatal exceptions and unhandled rejections in the default throw/strict
mode; fatal export remains best-effort without extending the process lifetime. Custom rejection
handlers or Node warn mode are not covered by this monitor.

## Tests

`packages/observability/test/stage4.test.ts` contains fixtures with the real Node SDK and a local
transport: independent rates 0/1, envelope privacy, classification, nested capture, Fastify/Apollo,
workflow retry ownership, and a rejecting/hanging transport. Admin tests in
`admin/src/observability/sentry.test.ts` check hooks, mapping of public/server vars, and the shared
policy for browser/node/edge via a substituted SDK. A real browser and Edge deployment are not run.
The fixtures do not require Sentry Cloud, source maps, a database, or a dev server.
