---
tags: [architecture, observability, runtime, metrics, logging, sentry]
related:
  - specs/docs/packages/service-runtime/logging
  - specs/docs/architecture/dbos-postgres-load-review
---

# Plan for extending the application code for observability

Original plan date: September 18, 2026. Scope refined on September 20, 2026: this plan describes
only changes to the Zaytra code and the verification of those changes. The kernel, runtime, and
services provide neutral extension points; observability is attached through external adapters and
plugins without telemetry insertions in business methods.

Deployment and configuration of monitoring systems are entirely excluded: they are not stages,
dependencies, or completion criteria of this plan. Code acceptance does not require a ready
monitoring stack or an external provider account.

## 1. Outcome

After implementation, the application can, given explicit configuration, publish infrastructure
metrics, write structured logs, and send errors and performance traces through the Sentry SDK. The
integration is attached in composition roots and does not change business results or transactions.

Without observability configuration, the application works normally in any environment. An invalid
configuration of an enabled adapter stops bootstrap with safe diagnostics; an unavailable telemetry
backend with a correct configuration does not prevent the application from starting and running.

The outcome of the plan is verified code and a documented attachment contract, not a deployed
monitoring setup or confirmation of its production readiness.

## 2. Initial state and required changes

The inventory of September 20, 2026 recorded `packages/observability`, a gateway plugin, Admin
Sentry instrumentation, and platform Kubernetes manifests. The Kubernetes and Helm configurations
were later removed from the repository. The presence of instrumentation does not confirm compliance
with the accepted opt-in/lifecycle contract or Swarm readiness.

Confirmed gaps: metric registration on import, no shared optional config contract, unconditional
attachment of gateway/Admin instrumentation, no error sampling and suppression of backend Sentry
init errors, a path-insensitive bootstrap health server. A detailed inventory of sources, adapters,
and further work is given in stage 0.

The new code does not support legacy Moleculer metric names; dashboards are out of scope. Only
infrastructure instrumentation is moved into the shared contract. The existing Notifications domain
metrics are not moved or reworked within this plan. Removing their endpoints requires a separate
decision if other tasks continue to use them.

## 3. Boundaries and decisions made

### 3.1. In scope

- neutral extension contracts of the shared kernel, runtime, and services;
- optional configuration, validation, and lifecycle of adapters;
- a single process registry and `/metrics`, independent `/live` and `/ready`;
- Fastify/GraphQL/gateway plugins, broker and dependency adapters;
- DBOS workflow/step/queue instrumentation;
- infrastructure background collectors over system data;
- JSON logger adapter, redaction, and correlation context;
- Backend/Admin Sentry error tracking and performance tracing through SDK adapters;
- independent error/traces sampling vars and safe handling of export errors;
- unit/contract/integration tests, dependency and configuration schema checks in CI;
- documentation of programming interfaces and opt-in configuration examples.

### 3.2. Out of scope

- installing and configuring Prometheus, Grafana, Loki, Alloy, Alertmanager, and external exporters;
- platform IaC, Helm/Swarm manifests, scrape discovery, PodMonitor, ServiceMonitor, and
  NetworkPolicy;
- recording/alert rules, dashboards, datasources, receivers, on-call, and runbooks;
- synthetic probes, log canary, stage soak, and operational drills;
- HA, SSO/RBAC, ingress, storage, retention, backup/restore, and network security configuration;
- creating and configuring Sentry Cloud, CI releases/source-map upload;
- SLOs, error budgets, burn-rate alerts, and a durable async SLI exporter;
- domain metrics, business indicators, and business-data collectors;
- changes to business methods, transactions, routing, or physical placement of the application.

### 3.3. Sources of truth

| Area                        | Source of truth                                                  |
| --------------------------- | ---------------------------------------------------------------- |
| Extension contracts         | Shared kernel/runtime packages and server factories              |
| Adapters and metric schemas | `packages/observability` and shared infrastructure modules       |
| Attaching extensions        | Bootstrap and composition roots of services/gateway/Admin        |
| Configuration               | Shared application schema; vars/secrets values come from outside |
| Behavior guarantees         | Contract tests, fixtures, and this plan                          |

### 3.4. Independence from placement

Application instrumentation does not depend on Kubernetes/Swarm or self-hosted/cloud. The code has
no branches by orchestrator, node addresses, or chosen monitoring provider. The Sentry adapter is
intended to connect to an existing Sentry Cloud; configuring it is not part of the plan.

The previously adopted external direction is retained: first launch on Docker Swarm, self-hosted
Prometheus/Grafana/Loki, a basic split between API/direct and background. This is compatibility
context, not an implementation task or gate. Runtime descriptors follow the actual assignments and
allow observing monolithic and split execution without changing instrumentation. Changing the
`aggregate_mutations` limits or dedicating services to nodes is done separately.

### 3.5. Extension through adapters and plugins

The kernel and services provide shared extension points, and observability implements them with
external adapters, plugins, observers, and collectors. Attachment is done only in the composition
root: bootstrap, Nest modules, factories of the kernel, servers, and infrastructure clients.

The prohibition on changes inside production code means a prohibition on telemetry insertions into
existing transaction scripts, domain/application services, handlers, resolvers, workflow/step
bodies, and repository methods. Their algorithms, signatures, results, errors, transaction
boundaries, and order of side effects remain unchanged. Imports of the observability SDK, calls to
counters, timers, Sentry, `kernel.observability.record()`, telemetry decorators, and monitoring flag
checks are not allowed in them.

Infrastructure changes are allowed: neutral extension contracts and lifecycle hooks in the shared
kernel/runtime, plugin options of shared Fastify/GraphQL factories, registration of adapters in DI,
and the service's composition root. Extension contracts belong to the components being extended and
do not depend on `packages/observability`, Prometheus, Pino, or Sentry. Observability depends on
these contracts, not the other way round. Monkey patching and hidden replacement of SDK/service
methods are not allowed.

Each change group lists the affected extension points and confirms that application method bodies
are unchanged. The absence of a needed business fact does not permit adding a telemetry call to a
business operation: such a gap is recorded separately under the rules of section 5.5.

### 3.6. Programmatic contract for external attachment

The application accepts from outside the address/port of its observability server, runtime
descriptors, environment/release, flags, and Sentry DSN/sampling. The schema and validation are
implemented in the application. Concrete addresses, secret values, and the ways they are delivered
are not fixed in the code.

The application provides exposition, JSON stdout/stderr, and the SDK transport. The deploy framework
consumes this contract; changes to the deploy framework and configuration of external systems are
not tasks of this plan. Target labels are added by the external collector; application labels are
set by the adapters.

## 4. Attachment architecture in code

```text
Runtime configuration
  └─ Bootstrap / composition root
       ├─ validation and opt-in
       ├─ kernel/runtime/server extension points
       │    └─ metrics / logger / context / error / tracing adapters
       └─ lifecycle attach/start/stop/dispose

Application outputs:
  /metrics          → Prometheus-compatible exposition
  stdout/stderr     → JSON log records
  Sentry transport  → safe errors and performance traces

Without opt-in: regular logger and /live, /ready; observability adapters are not created.
```

## 5. Shared observability package

Bring the `packages/observability` package to a set of attachable adapters and plugins. Independent
registries and inconsistent logger instances in services are not allowed. Importing the package does
not start the SDK, collectors, timers, or endpoints and does not register metrics: initialization is
performed explicitly in the composition root, once per process.

The package provides:

- one `prom-client.Registry` per process;
- process/default metrics with the `zaytra_runtime_` prefix;
- NestJS/Fastify/GraphQL instrumentation;
- broker client/server instrumentation;
- DBOS workflow/step/queue instrumentation;
- a JSON logger factory and redact policy;
- request/trace/workflow context propagation;
- Sentry initialization and safe error normalization;
- an API for registering infrastructure counters, gauges, and histograms for shared adapters;
- an API for background collectors for DB-derived gauges;
- test helpers for checking metric names, labels, and exposition.

### 5.1. Single process endpoint

The bootstrap health server on `health_port` becomes path-aware:

| Path       | Purpose                                           | Response                                   |
| ---------- | ------------------------------------------------- | ------------------------------------------ |
| `/live`    | The process is alive and the event loop responds  | `204` or `503`                             |
| `/ready`   | The runtime is ready to take on its assigned role | `204` or `503`                             |
| `/metrics` | Prometheus exposition                             | `200`, OpenMetrics/Prometheus content type |

Worker and API runtimes use one process endpoint regardless of the number of loaded services.
Separate infrastructure metrics servers and ports are removed after migration; the endpoints of
existing domain metrics are not changed within this plan. Application exposition contains no target
labels, including `runtime`. `version` and `commit` are published only through
`zaytra_runtime_info`, not on every series. The server address and port are set by configuration.
The Admin gateway is a separate process: with a shared network namespace it is assigned a separate
port; this is checked by configuration fixtures. `surface` remains an application label; the
external collector can use `target_surface` without a name conflict. Configuring discovery itself is
not part of the plan.

### 5.2. DB-derived gauges

Infrastructure DB-derived gauges use DBOS system data. A scrape must not create unbounded load on
the database; domain SQL collectors are excluded from the plan.

DB-derived collectors must:

- refresh a local snapshot in the background no more than once per scrape interval;
- have a timeout and a separate small concurrency budget;
- return the last successful snapshot without blocking `/metrics`;
- export `zaytra_observability_collector_last_success_timestamp_seconds`;
- export `zaytra_observability_collector_errors_total`;
- not hide a stale snapshot: the timestamp of the last success is available to the consumer and is
  checked by fixtures.

### 5.3. Kernel and service extension points

| Component               | Neutral extension point                                                                                     | Observability adapter                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Shared kernel           | Observer of the start/end of a registered operation's execution and of the commit/rollback result           | Duration, outcome, correlation context                          |
| Service/Nest module     | Registration of extensions in the composition root, start/stop lifecycle, infrastructure diagnostic ports   | Attaching shared adapters and the static operation catalog      |
| Fastify factory         | List of plugins and standard request/response/error hooks                                                   | HTTP metrics, active requests, and request context              |
| GraphQL factory/gateway | List of plugins and execution/error hooks                                                                   | Operation registry, GraphQL metrics, and error classification   |
| ServiceBroker           | Client/server interceptors and transport context carrier                                                    | Broker metrics and propagation of correlation context           |
| Workflow runtime        | Lifecycle observers of the shared workflow/step executor distinguishing attempt, replay, and terminal state | DBOS metrics and error reporting                                |
| Logger factory          | Substituting the implementation of the existing Logger contract                                             | JSON, redaction, and context without changing logger call sites |
| Provider client factory | Registering a decorator of the existing client interface                                                    | Dependency metrics and normalization of technical errors        |

A service provides a declarative extension descriptor separate from business operations: static
names, bindings to interfaces, read-only sources, and lifecycle. It does not get telemetry-sending
methods in `BaseKernelServices`. The descriptor is not passed as an argument to every business call.
Hooks receive minimal immutable metadata: the registered name, time, a classified result, and the
available safe correlation context. Arbitrary inputs/outputs, GraphQL variables, and SQL parameters
are not passed. The error contract separates the trusted error reporter's access to the original
exception from the safe metadata of other observers; redaction is mandatory before export.

An observer cannot replace a result or exception, cancel execution, change the retry policy, or
change the transaction outcome. The completion hook is called exactly once per observed attempt;
commit is distinguished from completion of the operation body, and a replay does not count as a new
durable business outcome. Observer failures are isolated by the shared extension point. Network
export is not awaited within a request or transaction; queues and shutdown flush are bounded by a
budget. For Sentry, a single responsible error capture boundary is assigned so that GraphQL, the
broker, and the kernel do not send the same exception multiple times.

### 5.4. Opt-in and lifecycle

Neutral extension points work with an empty set of plugins/observers. Their absence preserves the
application's behavior and requires no branching in business code. Bootstrap attaches observability
according to runtime configuration; enabling metrics, structured logging, and Sentry is controlled
separately. Without enabling, the registry, SDK, and background tasks of the corresponding adapter
are not created.

`observability.enabled` is the shared opt-in. The configuration contract is fixed in section 10. In
any environment, the absence of the observability section means the extension is disabled and the
application works normally. The environment name does not enable adapters automatically and does not
make them mandatory. Without configuration, no telemetry secrets, endpoints, or sampling vars are
required; no observability SDKs, registries, collectors, timers, or exporters are created. The
regular logger and `/live`/`/ready` work independently of opt-in. With metrics disabled, `/metrics`
returns `404`; the application does not manage scrape targets. Making readiness depend on the
availability of Prometheus, Loki, or Sentry is not allowed.

The composition root owns one-time attach/start and stop/dispose, releasing subscriptions and
stopping collectors. Attaching several services in one process does not create duplicate hooks,
registries, or exporters. A change in the set of extensions takes effect on the next runtime start.

Opt-in is a supported mode of operation, not just a way to roll out in stages. Configuration checks
and coverage checks of attached observability apply when it is explicitly enabled. Missing
configuration is not an error and does not block rollout, readiness, or workflow execution. With
observability explicitly enabled, an invalid configuration stops the process with a non-zero exit
code before readiness and before processing requests/queues begins. The check is performed in
bootstrap even if the deploy framework's preliminary check did not run. The error names the
problematic parameter and the reason without printing secret values. Missing required parameters of
an enabled adapter, a wrong format, or sampling outside `[0, 1]` do not lead to silently disabling
the adapter or substituting another value. Parameters of disabled adapters do not become required.
Unavailability of an external telemetry backend with a correct configuration blocks neither startup,
nor readiness, nor processing of requests and workflows. This rule applies at startup and while the
process is running. The configuration check does not require a successful network connection to the
telemetry backend. Export errors are isolated from application operations; buffers, retries,
timeouts, and shutdown flush are bounded so that an observability failure does not lead to unbounded
resource consumption. Diagnostics of the failure are available through the local logger and
applicable technical metrics; delivering an alert through an unavailable telemetry backend is not a
condition for continued operation.

### 5.5. Boundary of infrastructure observability

Domain metrics and business indicators are excluded from the plan. No collectors are created for the
statuses of notifications, App installations, files, or other domain entities; queries against
business tables, domain read-only ports, and telemetry projections for these purposes are not added.

General execution mechanisms are observed: HTTP/GraphQL, broker, runtime/process, DBOS workflow/step
attempts, retries, technical execution states, and queues. The sources are neutral hooks,
infrastructure APIs, and DBOS system data with bounded read-only queries. A workflow's duration and
technical result are not interpreted as the success of sending a notification, uploading a file, or
any other business operation.

Breakdown by service, static operation/workflow name, or queue serves technical diagnostics and does
not introduce business indicators. Limitations of available hooks and infrastructure sources are
recorded during the inventory without changing business code.

## 6. Metrics contract

### 6.1. Naming

- prefix: `zaytra_`;
- counters end with `_total`;
- durations are measured in seconds and end with `_duration_seconds`;
- sizes are measured in bytes;
- timestamps end with `_timestamp_seconds`;
- current values and backlog are gauges and have no `_total` suffix;
- the metric name describes a fact, a label describes a bounded dimension of that fact;
- HELP and TYPE are mandatory for every metric.

Infrastructure gauges of the form `*_total` that are a current `count(*)` must be renamed to
`*_current`. Applying `rate()` or `increase()` to such gauges is not allowed.

### 6.2. Label policy

Labels are divided into three classes and checked independently:

1. **Target labels**, added by discovery/relabeling: the common `environment`, `cluster`,
   `orchestrator`, `runtime`, `container`, `target_surface`; for Kubernetes — `namespace`, `pod`;
   for Swarm — `stack`, `swarm_service`, `task`. They describe the scrape target but are not passed
   manually when registering an application metric. These labels are absent from application
   exposition; configuring how the external collector adds and aggregates them is not part of the
   plan.
2. **Application labels**, allowed only in the explicitly described schema of a specific metric:
   `service`, `surface`, `role`, `operation`, `method`, `status_class`, `outcome`, `error_code`,
   `workflow`, `step`, `queue`, `provider`, `phase`, `status`, `kind`, `reason`, `type`,
   `source_service`, `target_service`, `dependency`, `state`, `event_type`, `channel`.
3. **Info labels** `version` and `commit`, allowed only on `zaytra_runtime_info`.

`operation`, `workflow`, `step`, `queue`, `provider`, `dependency`, and `event_type` are taken from
static registries/enums in the source code. Each metric defines its own subset of labels; the
presence of a name in the shared list does not permit adding it to an arbitrary metric. A value
taken directly from an HTTP path, GraphQL document/`operationName`, workflow input, or provider
response never becomes a label without normalization through such a registry.

Not allowed in metric labels:

- `organization_id`, `project_id`, `user_id`;
- file/member/resource ID;
- request, correlation, workflow execution, and trace ID;
- URL, raw GraphQL query, SQL text, error message;
- email, IP, user agent, and provider response.

Each new metric documents the expected number of series. CI rejects dynamic label values built from
request input or an exception message, and rejects a label absent from the specific metric's schema.
Exposition fixtures forbid target labels and the spread of `version` and `commit` to all application
series.

### 6.3. Base catalog

#### Runtime and HTTP

```text
zaytra_runtime_info{role,version,commit} 1
zaytra_runtime_ready{role}
zaytra_http_server_requests_total{service,surface,operation,method,status_class,outcome}
zaytra_http_server_request_duration_seconds{service,surface,operation,method,outcome}
zaytra_http_server_active_requests{service,surface}
zaytra_graphql_operations_total{surface,operation,type,outcome}
zaytra_graphql_operation_duration_seconds{surface,operation,type,outcome}
zaytra_graphql_resolver_errors_total{service,surface,error_code}
zaytra_graphql_unknown_operations_total{surface}
```

The GraphQL `operation` is computed from the executed document after validation: the label is the
schema root field (`Query.mediaQuery`, `Mutation.iamMutation`); several root fields give `<Root>.*`.
The set of values is bounded by the surface schema, so operation manifests and a server-side
registry are not needed. The client's `operationName` is used only to select the operation in the
document; if it does not match any operation, the label is `unknown`. Query text, document hash, and
the original `operationName` are not used as labels. An integration test sends many random operation
names and confirms that the number of series does not grow.

#### Broker and dependencies

```text
zaytra_broker_requests_total{source_service,target_service,operation,outcome}
zaytra_broker_request_duration_seconds{source_service,target_service,operation,outcome}
zaytra_broker_active_requests{source_service,target_service}
zaytra_dependency_requests_total{service,dependency,operation,outcome}
zaytra_dependency_request_duration_seconds{service,dependency,operation,outcome}
```

#### DBOS and asynchronous processing

```text
zaytra_workflow_started_total{service,workflow}
zaytra_workflow_completed_total{service,workflow,outcome}
zaytra_workflow_duration_seconds{service,workflow,outcome}
zaytra_workflow_active{service,workflow}
zaytra_workflow_queue_depth{queue}
zaytra_workflow_queue_oldest_age_seconds{queue}
zaytra_workflow_step_attempts_total{service,workflow,step,outcome}
zaytra_workflow_step_duration_seconds{service,workflow,step,outcome}
```

`workflow` and `step` are registered at bootstrap. Creating a label from arbitrary workflow input is
not allowed.

Workflow counters describe observed attempts and results according to the hooks contract. Collectors
of technical queue depth/age use DBOS system data; for each collector, the rules for aggregating
replicas and detecting stale/no-data are set explicitly.

### 6.4. Histogram buckets

HTTP and GraphQL use a shared set of seconds:

```text
0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 1.5, 2.5, 5, 10, 30
```

Provider and long-running operations use separate buckets up to 120 seconds. Workflow duration is
not mixed with the HTTP histogram and gets separate technical buckets. Changing buckets requires
updating exposition fixtures and estimating the series count; the impact on external consumers is
documented without configuring dashboards/rules in this plan.

## 7. Structured logs

### 7.1. JSON log contract

Production writes one JSON record per line. `pino-pretty` is allowed only locally.

The contract is provided by a logger adapter through the existing Logger interface and the shared
factory. Mandatory context fields are added by the adapter and lifecycle observers; mass rewriting
of existing logger calls in handlers, resolvers, and workflows is not part of the migration. Missing
operation/result metadata is produced at registered execution boundaries without guessing the
business result from the message text.

Mandatory fields of every record:

```json
{
  "timestamp": "2026-09-18T12:00:00.000Z",
  "level": "info",
  "message": "HTTP request completed",
  "environment": "production",
  "service": "notifications",
  "runtime": "background-workers",
  "version": "git-sha-or-release"
}
```

Records about an application operation must include a bounded `operation` and `result_code`. The
context fields `request_id`, `trace_id`, `span_id`, `workflow_id`, `workflow_name`, `step`,
`event_id`, `diagnostic_id`, `provider`, `attempt`, and `duration_ms` are added only when the
corresponding context exists. Startup, shutdown, and background maintenance do not create fake
request/trace IDs. Context fields remain fields of the log entry and are not promoted to Loki
labels.

An error is written as an `error` object with normalized `type`, `message`, `code`, and `stack`. An
unknown error object is serialized safely; the logger must not crash on a circular reference.

### 7.2. Redaction

The central logger removes or masks:

- authorization, cookies, API keys, tokens, and secrets;
- password, OTP, private/public key material;
- provider credentials;
- email, phone, address, and arbitrary GraphQL variables;
- raw request/response bodies;
- signed URLs and storage credentials;
- SQL parameters, if they can contain personal data.

Safe entity IDs are allowed in log fields only when needed for investigation and never become
labels. For user data, a `diagnostic_id` linking a safe API error to an internal event is preferred.

## 8. Sentry Cloud

### 8.1. Integration boundary

Stage 0 decision of September 20, 2026: the plan includes only connecting Backend and Admin to an
existing Sentry Cloud through secrets/vars and shared SDK adapters. Creating and configuring the
organization, region, projects, plan, quotas, member access, issue ownership, and notification rules
in Sentry Cloud are outside this plan. Agreeing on them is not a stage 0 gate.

DSNs for Backend and Admin come through secrets; environment, release, SDK enablement, and sampling
parameters through vars. Values are set at deployment; secrets are not recorded in the document.
Configuring CI releases/source-map upload is also not part of this plan.

Confirmed in stage 0: the integration includes Backend/Admin error tracking and performance tracing.
Tracing is attached through bootstrap adapters, server/framework hooks, and neutral runtime
extension points. Telemetry insertions into business methods are not allowed. Tracing enablement and
sampling are set through vars independently for each environment per section 8.4. Redaction extends
to spans, their attributes, and breadcrumbs; full payloads and GraphQL variables are not sent. A
trace export failure does not change the result or transactional semantics of the operation.

### 8.2. Backend

Sentry is initialized by the attached bootstrap adapter before the Nest application context is
created. Capture is performed by server plugins and error observers of shared runtime components;
adding `captureException` and additional try/catch to application methods is not allowed. The
integration captures:

- uncaught exceptions and unhandled rejections;
- GraphQL resolver/system errors;
- Fastify transport errors;
- failed broker boundaries;
- exhausted DBOS retries and permanent workflow failures;
- provider integration failures after redaction.

Business validation, expected `NOT_FOUND`, authorization denial, and rate limiting do not create a
Sentry issue. They are accounted for by metrics with controlled error codes.

Sentry tags are limited to `environment`, `service`, `runtime`, `release`, `operation`,
`error_code`, and `provider`. Request/workflow/diagnostic IDs are passed in the context, not as
tags.

### 8.3. Admin frontend

Admin integrates the browser and server-side SDKs:

- React error boundaries;
- Next.js server/client errors;
- failed GraphQL transport and unexpected protocol errors;
- route and release context;
- obtaining the DSN and SDK parameters through build/runtime configuration for the corresponding
  environment.

Session Replay is disabled pending a separate privacy review. If it is enabled, masking all
text/input and a network-body denylist are mandatory.

### 8.4. Releases and sampling

- the release ID equals the immutable application version/git SHA;
- the environment is set by configuration; environment names are not limited to `stage` and
  `production`;
- environment, release, and sampling parameters are passed through vars;
- the error sample rate and traces sample rate are set by separate vars in the range `[0, 1]`,
  independently of each other and separately for each environment. The environment name does not
  select the value, default, or sampling policy. For enabled error tracking/tracing, the
  corresponding value is set explicitly; a missing or invalid value is rejected in bootstrap and
  stops startup; `0` disables selection of events of the corresponding type, `1` selects all
  matching events;
- expected-error classification and redaction apply regardless of sampling: a value of `1` does not
  permit sending business errors or PII. Sentry sampling does not apply to Prometheus counters and
  technical aggregations;
- known slow/critical transactions may have a separate bounded sampler;
- `beforeSend` removes PII, secrets, request bodies, and unsafe breadcrumbs;
- the runtime gets the DSN through an external secret source according to the application schema;
- a Sentry management auth token is not required for connecting and is not passed to the
  application;
- a Sentry outage does not block a request, workflow, or graceful shutdown.

Configuring Sentry notification delivery is done outside this plan and is not an acceptance
criterion for the application integration. SDK checks use a test transport without a real Sentry
project.

## 9. Code checks and CI

All implementation checks are added through the project's standard `yarn zaytra`. They do not
require deploying a monitoring stack. Sentry is checked through a test transport, metrics through
exposition, logs through a captured stream, and system collectors through fixtures and the test DBOS
dependencies of the existing test harness.

### 9.1. Static checks

- extension contracts do not import the observability SDK;
- domain/application code does not import telemetry and contains no telemetry calls;
- composition roots are the only places where adapters are attached;
- the optional config schema allows the integration to be absent and validates enabled adapters;
- metric names, labels, static registries, and series budgets match the contract;
- secret values are not present in sources or configuration examples.

### 9.2. Behavioral checks

- an empty, an enabled, and a failing observer preserve the result, exception, commit/rollback, and
  the number of application calls;
- attach/start/stop/dispose do not create duplicate hooks, registries, or subscription leaks;
- importing the package and the absence of opt-in do not create an SDK, registry, timers, or
  exporters;
- an invalid configuration of an enabled adapter stops bootstrap before ready/listenQueues;
- an unavailable telemetry transport does not prevent startup or operations;
  buffers/retries/shutdown are bounded;
- the regular logger and health endpoints work without observability; a disabled `/metrics` responds
  with 404;
- HTTP/GraphQL/broker success/failure is correctly reflected in exposition with HELP/TYPE;
- unknown GraphQL operation names and document substitution do not increase cardinality;
- technical attempts/replay/commit/terminal state are distinguished, and an error is captured once;
- logger and Sentry redaction cover secrets, PII, payload, breadcrumbs, and span attributes;
- error/traces sampling are checked independently at 0 and 1, with an arbitrary environment and
  invalid vars;
- collectors are covered by timeout/cancellation/stale/recovery fixtures; a scrape does not run SQL;
- several services in a process and several replicas do not duplicate the shared snapshot;
- representative fixtures confirm bounded series count, exposition size, and hook cost.

## 10. Application configuration contract

- The observability section is optional in all environments.
- The shared opt-in and metrics/logging/Sentry flags are set explicitly; disabled adapters require
  no vars.
- Server address and port, collector interval/timeout, and resource budgets are validated in the
  shared schema.
- Runtime descriptors are taken from assignments; their composition is not tied to the number of
  physical nodes.
- Environment is an arbitrary valid name; release/version/commit come from build/runtime vars.
- The Sentry DSN is a secret; error/traces rates `[0, 1]` are required only for the enabled event
  type.
- The sampling policy is not derived from the environment; validation does not check network
  reachability.
- Config examples contain placeholders and do not contain deployment manifests or secret values.
- Concrete schema keys and vars mapping are documented in the shared configuration during
  implementation.

## 11. Code implementation stages

### Stage 0. Contracts and inventory

Production code does not change at this stage. Outcome:

- a list of runtimes, gateways, shared components, and external clients;
- a catalog of existing and missing neutral extension points;
- a mapping of each technical metric to an adapter and a bounded metadata source;
- the optional config contract, privacy baseline, sampling, and error classification;
- a list of files and infrastructure gaps for the following stages.

Completion criterion: the inventory has been checked against the sources, and the boundaries and
contracts are recorded. No external systems, accounts, secret values, or chosen placement are needed
for this.

#### Stage 0 decision log

Status as of September 20, 2026: stage 0 within the agreed application scope is complete. The
entries below reflect decisions confirmed by the user; the inventory and implementation tasks are
given after the log. This is not a production monitoring readiness status.

| Date               | Question                         | Decision made                                                                                                                                                                                                               |
| ------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| September 20, 2026 | Code changes only                | Configuring and deploying monitoring systems, platform manifests, alerts/dashboards, and operational acceptance are excluded. Completion is verified by code tests without an external monitoring stack.                    |
| September 20, 2026 | Sentry scope                     | Only connecting Backend/Admin through secrets/vars and SDK adapters; configuring Sentry Cloud and CI releases/source-map upload is excluded from the plan.                                                                  |
| September 20, 2026 | Sentry SDK capabilities          | Backend/Admin error tracking and performance tracing through adapters/hooks; enablement and sampling are controlled by vars without telemetry insertions in business code.                                                  |
| September 20, 2026 | Sampling per environment         | The error sample rate and traces sample rate are set by separate vars independently for each environment; the environment name does not determine the percentage or policy. Fixed values for stage/production were removed. |
| September 20, 2026 | SLO                              | Excluded from the plan: targets, error budgets, burn-rate alerts, and a separate durable async SLI exporter. The application's technical metrics are retained; alert configuration is out of scope.                         |
| September 20, 2026 | Domain indicators                | Domain metrics, business indicators, and business-data collectors are excluded. The plan covers only shared infrastructure observability through extension points.                                                          |
| September 20, 2026 | Missing configuration            | The application works normally without observability in any environment; adapters are not started, telemetry secrets/vars are not required, and the absence of the integration does not block rollout or readiness.         |
| September 20, 2026 | Invalid configuration            | Explicitly enabled observability with invalid or missing required parameters stops startup with a non-zero exit code and a clear error without secret values.                                                               |
| September 20, 2026 | Telemetry backend unavailability | With a correct configuration, the application continues to work normally, including startup; a network failure does not change readiness or operation results, and export and retries are bounded.                          |
| September 20, 2026 | Sentry error classification      | Expected NOT_FOUND, validation, authorization denial, and rate limit are not sent; unexpected system errors are sent with the configured error sampling.                                                                    |

#### Stage 0 inventory

Checked by reading the sources on September 20, 2026. This is an inventory of contracts and future
work, not a confirmation that the integration works. Secrets, real addresses, and deployment
topology are not recorded; tests, builds, and infrastructure were not run at this stage.

##### Runtimes, gateways, and dependencies

| Object                             | Source in the repository                                                                                                         | Inventory result                                                                                                                                                                                                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service composition                | `services/bootstrap/src/service-registry.ts`                                                                                     | 9 services: apps, audit, bootstrap, events, iam, media, notifications, project, workflow-control. `test` is a separate test module. Coverage is determined by the runtime assignment, without a list of business indicators per service.                                               |
| Runtime topology                   | `packages/service-config/src/{runtime,declaration,schema}.ts`, `zaytra.yml`                                                      | Roles `api`, `worker`, `scheduler`; the local `monolith` combines roles. The target API/background minimum is an input of the deploy framework, not an already applied production configuration.                                                                                       |
| Runtime bootstrap                  | `services/bootstrap/src/{main,bootstrap.module}.ts`                                                                              | The shared point for config validation, DI, DBOS launch, and shutdown. The current health server responds the same way on all paths; a path-aware contract and conditional metrics attachment are required.                                                                            |
| Gateways                           | `infra/federation/gateway-admin.config.ts`, `gateway-observability.ts`                                                           | One process for the `admin` surface. The plugin already exists and is attached without the shared opt-in; its creation/shutdown needs to be brought to the optional lifecycle.                                                                                                         |
| Subgraphs and HTTP                 | `services/*/src/api/graphql-*/server.ts`, `packages/app-graphql-runtime/src/AppGraphQLServerFactory.ts`                          | There are server composition roots with Fastify/Apollo plugins; for example, a service creates its server locally with `ServerConfig { port }`. A single neutral extension contract is still required; resolvers are not changed.                                                      |
| Admin                              | `admin/src/instrumentation.ts`, `instrumentation-client.ts`, `admin/sentry.*.config.ts`                                          | Sentry is already attached for browser/node/edge. Conditional init, unified validation, and independent error/traces rates without a fixed default are needed.                                                                                                                         |
| Internal transport                 | `packages/service-runtime/src/broker/{ServiceBroker,BrokerHttpClient,BrokerHttpServer,ActionRegistry}.ts`                        | The shared client/server and local dispatch boundaries, the action catalog, and the health snapshot are suitable for neutral observers.                                                                                                                                                |
| DBOS system DB and control plane   | `packages/workflow-runtime/src/module/WorkflowModule.ts`, `services/workflow-control/src/api/websocket/conductorControlPlane.ts` | Separate parameters for system/client/advisory pools, launch/shutdown, and the conductor connection; technical states are tracked, not business results.                                                                                                                               |
| Object storage                     | `services/media/src/infrastructure/s3/client.ts`, `S3Client.ts`                                                                  | S3-compatible MinIO client; observability is attached through the client factory/adapter, without bucket/object IDs and signed URLs in labels.                                                                                                                                         |
| Cache                              | `packages/cache/`, `services/iam/src/cache/`, `services/project/src/cache/`                                                      | The codebase contains Upstash Redis and cache-manager; the presence of the package does not prove an external Redis target in every environment. Actual targets are set by configuration.                                                                                              |
| Hosted apps and external providers | `services/apps/src/runtime/{AppsRuntimeHost,AppsRuntimeRouter,AppBrokerFacadeFactory}.ts`, service declarations                  | The composition depends on the connected apps. Shared transport/client boundaries with an allowlist of dependency names are observed; arbitrary provider URLs and responses are not exported. Uncovered direct calls are recorded as a limitation; business methods are not rewritten. |
| Deploy framework                   | `deploy/framework/README.md`, `deploy/framework/runtime/`                                                                        | A Swarm/Terraform bundle generator already exists; discovery, secrets, networks, and the platform stack belong to separate work outside the plan. The presence of Helm manifests does not prove Swarm monitoring readiness.                                                            |

##### Catalog of extension points and metrics

Each row covers all the listed metrics. Extending the contract of a specific metric requires naming
the shared adapter and a bounded metadata source; the absence of a ready hook is a task for the
infrastructure layer, not permission to instrument a business method.

| Metrics / signal                                                                                                                                                  | Shared attachment point and adapter                                                        | Allowed metadata source and gap                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zaytra_runtime_info`, `zaytra_runtime_ready`, `zaytra_runtime_*` default metrics                                                                                 | Bootstrap lifecycle + process collector, `packages/observability/src/{registry,server}.ts` | Roles from the assignment, version/commit from vars; readiness from the lifecycle. Creating the registry/default metrics must become explicit and conditional.                                                                                     |
| `zaytra_http_server_requests_total`, `zaytra_http_server_request_duration_seconds`, `zaytra_http_server_active_requests`                                          | Fastify/server plugins and gateway request/response hooks                                  | Service/surface descriptor, route registry, bounded method/status/outcome; the raw URL is not used. A shared server extension contract needs to be added.                                                                                          |
| `zaytra_graphql_operations_total`, `zaytra_graphql_operation_duration_seconds`, `zaytra_graphql_resolver_errors_total`, `zaytra_graphql_unknown_operations_total` | Apollo/Yoga execution plugins                                                              | The schema root field from the validated document, the operation type enum, and an allowlist of error codes. The gateway and subgraph adapters use a shared `resolveOperation`.                                                                    |
| `zaytra_broker_requests_total`, `zaytra_broker_request_duration_seconds`, `zaytra_broker_active_requests`                                                         | Observers of the shared `ServiceBroker`, `BrokerHttpClient`, `BrokerHttpServer`            | ActionRegistry, source/target service descriptor, and bounded outcome; neutral options/lifecycle are needed without making the broker depend on the SDK.                                                                                           |
| `zaytra_dependency_requests_total`, `zaytra_dependency_request_duration_seconds`                                                                                  | Adapters of external HTTP/storage/cache client factories                                   | An explicit dependency/operation registry and the technical result; shared full coverage of all external calls is not currently confirmed. Only public hooks or explicit factory options, without monkey patching.                                 |
| `zaytra_workflow_started_total`, `zaytra_workflow_completed_total`, `zaytra_workflow_duration_seconds`, `zaytra_workflow_active`                                  | `WorkflowModule`, the shared workflow executor/registry                                    | Workflow declarations and the technical result enum. Lifecycle observers distinguishing attempt/replay are needed; workflow input data is not passed.                                                                                              |
| `zaytra_workflow_step_attempts_total`, `zaytra_workflow_step_duration_seconds`                                                                                    | The shared `runStep`, `runTransactionalStep`, and transaction datasource                   | Static step descriptor; a generated DBOS name with an execution ID does not become a label. Neutral hooks are required, without changing application step bodies.                                                                                  |
| `zaytra_workflow_queue_depth`, `zaytra_workflow_queue_oldest_age_seconds`                                                                                         | DBOS system-data collector                                                                 | Queue registry and system status; bounded read-only queries, cached snapshot, timeout. The shared snapshot is not summed across replicas.                                                                                                          |
| `zaytra_observability_collector_last_success_timestamp_seconds`, `zaytra_observability_collector_errors_total`                                                    | Lifecycle infrastructure collectors                                                        | Registered service/operation and bounded error codes. `collector.ts` already has timeout/cancellation; import-time metrics registration must be removed.                                                                                           |
| JSON logs and correlation                                                                                                                                         | Logger interface, the shared Nest logger provider, server/broker context boundaries        | `Logger`, `NestLogger`, a JSON factory, and AsyncLocalStorage context exist. A safe adapter and a metadata allowlist are needed; the current Kernel passes `params/context` to the debug logger, so raw objects must not reach the telemetry sink. |
| Sentry errors and performance traces                                                                                                                              | Bootstrap, Apollo/Yoga/Fastify hooks, workflow observers, and Next instrumentation         | Only safe descriptors, release/environment, correlation, and classified errors. An unknown error is a system error; an expected one is excluded before error sampling. One capture owner per exception.                                            |

The Kernel and TransactionManager provide only a neutral lifecycle and the context of shared
boundaries; they do not get counters/Sentry APIs. Public DBOS hooks that do not exist yet are added
by a separate infrastructure change group; their future implementation is not counted as a stage 0
outcome.

##### Discrepancies between the current code and the decisions made

1. `packages/observability/src/registry.ts` creates a registry on import; `metrics.ts` registers
   metrics at the top level, and `index.ts` re-exports them. An explicit factory/init/dispose is
   required.
2. `metrics.ts` and `async-sli.ts` contain domain/SLO artifacts. They must not be included in the
   new infrastructure adapter; removal or separation is done after checking consumers and does not
   require implementing the excluded collectors.
3. `initializeBackendSentry` has no error sample rate and suppresses all init errors. Separate
   validation before init is needed: configuration errors are fatal, network export errors are
   isolated.
4. Admin calls Sentry init without the shared opt-in, has a default traces rate of `0.02`, and does
   not set a separate error rate. A unified browser/node/edge contract is required; invalid browser
   vars are checked in the build/startup configuration before serving users.
5. `ConfigSchema.global.environment` is limited to `development|staging|production`, and there is no
   observability section. The new telemetry contract does not derive policy from the environment; if
   the shared field is used, infrastructure support for an arbitrary valid environment name is
   required.
6. The bootstrap health server does not yet distinguish paths. Gateway observability is created
   without opt-in; startup/shutdown and the behavior of disabled endpoints need to be unified.
7. `admin/next.config.ts` already contains a source-map upload wrapper. This is an existing external
   pipeline, not a task of this plan; attaching the SDK must not require `SENTRY_AUTH_TOKEN`,
   org/project, or a successful source map upload.
8. The presence of a ready SDK, plugin, or manifest does not prove complete coverage. Closing gaps
   and contract tests belong to the following stages; changing the deploy framework is out of scope.

##### Configuration contract and accepted constraints

- The observability section is optional. The shared opt-in and enabling metrics/logging/Sentry are
  set explicitly; missing configuration keeps the regular logger and health lifecycle without the
  SDK and background adapters.
- The deploy framework passes addresses/ports, runtime descriptors, environment/release, and
  secrets. Concrete env var names and schema keys are aligned with the shared configuration during
  implementation; this is a technical mapping, not a new product setting.
- Sentry errors and traces need independent rates `[0, 1]` for each environment. An unknown
  environment name is allowed; the validator does not substitute sampling based on its name.
- Validation of enabled adapters is performed before ready/listenQueues. A configuration error stops
  startup, but the check does not require network or telemetry backend availability.
- The privacy baseline is taken from [[specs/docs/packages/service-runtime/logging]]: no secrets,
  PII, payload, SQL/params, or entity IDs; safe correlation IDs do not become metric/Loki labels.
  This plan does not request exceptions to the existing privacy policy.
- Platform storage, receivers, on-call, HA, and physical placement are handed over to the deploy
  framework and operations. Names of specific responsible teams are not hardcoded in the
  application.
- SLOs and business indicators are excluded; their sources, deadlines, and collectors are not a
  gate.

Stage 0 within the agreed application scope is complete: decisions are recorded, the composition of
runtimes and dependencies is described, metric families are mapped to adapters and metadata sources,
and gaps are moved to implementation. This is not a confirmation that the adapter code is ready; its
implementation and verification follow below.

### Stage 1. Neutral extension points

1. Add kernel/transaction lifecycle observers without SDK dependencies.
2. Add optional plugins to the shared Fastify/GraphQL factories and gateway composition roots.
3. Add broker client/server and workflow/step extension contracts.
4. Provide provider factory hooks through public interfaces.
5. Add service descriptors and registration of extensions in DI/composition roots.
6. Check an empty set and failing observers, commit/rollback/replay, and that hooks fire once.

Completion criterion: the extension points work without observability; business methods are
unchanged.

Attachment contracts and hook semantics are described in
[[specs/docs/packages/service-runtime/extensions]]. Contract fixtures are located next to the shared
executors in `packages/service-runtime` and `packages/workflow-runtime`.

### Stage 2. Observability package and runtime attachment

1. Implement explicit factory/init/dispose without import side effects.
2. Add the optional schema and validation of enabled adapters before the application is ready.
3. Attach one process registry, default metrics, and runtime descriptors.
4. Make the health server path-aware; metrics can be disabled independently of health.
5. Attach Fastify/GraphQL/gateway/broker adapters and operation registries.
6. Attach the JSON logger adapter and context propagation through shared boundaries.
7. Check start/stop of several services and independent ports of two gateways.
8. Consolidate infrastructure metrics endpoints; do not migrate domain endpoints.

Completion criterion: exposition and logs pass fixtures; opt-in, no-config, and config errors work
according to the contract without a deployed monitoring stack.

The stage 2 implementation and the configuration contract are described in
[[specs/docs/packages/observability/runtime]]. The checks are in
`packages/observability/test/stage2.test.ts`. Sentry, DBOS, and dependency collectors are not
included in this stage.

### Stage 3. DBOS and external dependencies

1. Attach DBOS workflow/step/queue instrumentation without editing application workflows.
2. Implement background collectors over system data with a timeout and cached snapshot.
3. Attach dependency adapters through the available public client hooks.
4. Document coverage boundaries and snapshot semantics with several replicas.
5. Check attempts, retries, queue depth/age, collector failure/stale/recovery.

Completion criterion: technical metrics are verified by fixtures; a scrape does not query the
database, shared resources are not duplicated per service, and business tables and transactions do
not change.

The stage 3 implementation, exact coverage of public APIs, and the semantics of shared resources and
replicas are described in [[specs/docs/packages/observability/infrastructure]]. Contract fixtures
are in `packages/observability/test/stage3.test.ts`. Limitations of DBOS terminal hooks are recorded
explicitly; unavailable indicators are not replaced with zero series.

### Stage 4. Backend/Admin Sentry adapters

1. Attach the SDK through bootstrap, server plugins, and Next.js framework hooks.
2. Add error tracking and performance tracing with independent flags/rates.
3. Implement classification, redaction, and single capture at the responsible boundary.
4. Pass environment/release and safe correlation context.
5. Check browser/node/edge configuration, sampling, and transport failure.

Completion criterion: the test transport receives the expected events/spans without PII; disabling
or failure of the SDK does not change the application's behavior. A real Sentry project and source
maps are not required.

### Stage 5. Integration checks and completing the changes

1. Hook the static and behavioral checks of section 9 into the standard CLI/CI workflow.
2. Check the modes without config, with valid/invalid config, and with an unavailable transport.
3. Check the absence of SDK dependencies and telemetry insertions in business code.
4. Check cardinality, resource budgets, and release of resources on fixtures.
5. Update the documentation of hooks, descriptors, schema, and opt-in examples.
6. Remove replaced infrastructure wiring after checking consumers; do not remove platform artifacts
   and existing domain metrics servers within this plan.

Completion criterion: section 12 is satisfied. Deployment and operational acceptance of external
systems are not part of the criteria and do not block completion of the code changes.

## 12. Code acceptance criteria

- All declared runtime/server boundaries have neutral extension contracts and wiring.
- Business methods do not change; adapters are attached only through composition roots.
- No-config works in all environments without SDK/timers/exporters and without required secrets.
- An invalid config of an enabled adapter stops bootstrap with a safe error.
- Telemetry backend unavailability does not change startup/readiness, results, or transactions.
- Metrics are valid, labels are bounded; the registry and shared resources are not duplicated.
- Health and the regular logger are independent of opt-in; `/metrics` has the defined semantics.
- Correlation is carried across supported boundaries; secrets/PII do not reach sinks.
- Backend/Admin errors and traces are verified with a test transport with independent sampling.
- Collectors are bounded by timeout/concurrency; stale is distinguished from zero.
- All lifecycle subscriptions, timers, and buffers are released on stop/dispose.
- The section 9 checks pass without running Prometheus/Grafana/Loki/Alertmanager/Sentry Cloud.

## 13. Service attachment readiness

A service is ready for observability when it provides a descriptor and lifecycle, uses the shared
server/client factories, and contains no telemetry calls in application methods. For applicable
extensions, metrics, logging, correlation, and error classification are verified. Unsupported
boundaries are listed explicitly; the presence of an SDK by itself does not prove full coverage.

## 14. Sequence of changes in the repository

1. Neutral contracts/hook options of the shared kernel/runtime and contract tests.
2. Server/broker/workflow extension points and service descriptors.
3. `packages/observability` factories, lifecycle, and the optional configuration schema.
4. Bootstrap wiring and the path-aware health/metrics server.
5. Fastify/GraphQL/gateway/broker adapters and bounded GraphQL operation labels by schema root
   fields.
6. Logger/context adapters and synchronization of the logging documentation.
7. DBOS/dependency adapters and infrastructure collectors.
8. Backend/Admin Sentry adapters and the application's secrets/vars mapping.
9. Integration fixtures, CLI/CI code checks, and attachment documentation.
10. Removal of only the replaced infrastructure wiring after checking consumers.

Each group is verifiable separately. Preparing extension points and attaching adapters are done as
separate changes. No tasks for configuring the monitoring stack, the deploy framework, or business
methods are added.

## 15. Implementation risks

| Risk                                        | Control                                                          |
| ------------------------------------------- | ---------------------------------------------------------------- |
| Telemetry leaks into business code          | Dependency checks, neutral contracts, and review of changes      |
| An observer changes an operation's result   | Error isolation, commit/rollback/replay tests                    |
| High cardinality                            | Static registries, label schemas, and series-count fixtures      |
| A scrape loads the database                 | Cached collectors, timeout/cancellation, and a concurrency limit |
| A shared snapshot is counted several times  | A single resource descriptor and multi-runtime fixtures          |
| Secrets/PII reach sinks                     | Metadata allowlist, redaction fixtures for logs/errors/spans     |
| The SDK blocks the application              | Bounded buffers/retries/flush and fault-injection tests          |
| Configuration errors are hidden             | Validation before ready without network checks                   |
| An error is sent several times              | A single capture owner and fixtures for nested boundaries        |
| Import or repeated attach creates resources | Explicit factories and lifecycle tests                           |

## 16. Reference sources for implementation

- [Prometheus: histograms and summaries](https://prometheus.io/docs/practices/histograms/)
- [Sentry for Node.js](https://docs.sentry.io/platforms/javascript/guides/node/)
- [Sentry for Next.js](https://docs.sentry.io/platforms/javascript/guides/nextjs/)
- [OpenTelemetry semantic conventions](https://opentelemetry.io/docs/specs/semconv/)
