---
tags: [service-runtime, workflow-runtime, extensions]
---

# Neutral execution extensions

Extensions are wired in the composition root. Their contracts do not import observability,
Prometheus or Sentry. Application scripts, handlers, resolvers, repositories and workflow bodies do
not receive extra arguments or methods for sending telemetry.

## Observers

`ExecutionObserver` receives `onStart` and `onComplete`. Metadata contains the static operation
name, the boundary, timing and, when available, the service, a safe correlation ID, the attempt
number and the phase. Events are frozen; inputs, outputs, exception messages and SQL are absent.
`reportError` is a separate trusted port for the original exception. The composition root assigns it
a single responsible boundary; the adapter must perform redaction before export.

Callback errors are isolated. Returned promises are handled without being awaited in the request or
transaction, including rejected promises. An observer must synchronously enqueue its work into its
own bounded queue. A single handle completes once; repeating the same observer in the array does not
produce a second call. JavaScript cannot interrupt synchronous infinite work in an extension.

| Boundary           | Wiring                                                                     | Completion semantics                                                                                         |
| ------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Kernel             | Fourth constructor argument or `configureExtensions` before work starts    | Completion of the script body; does not confirm the commit of the outer transaction                          |
| TransactionManager | Second constructor argument or `configureExtensions`                       | Completion of `db.transaction`; nested calls do not produce a second event                                   |
| Broker             | `BrokerModule.forFeature({ serviceName, extensions: { client, server } })` | Client covers the call; server belongs to the handler registration by the target service                     |
| Workflow           | `WorkflowModuleConfig.extensions`                                          | The `body` phase covers the shared executor, including compensation; it is not a DBOS durable terminal event |
| Regular step       | The same workflow observer                                                 | A separate `attempt` phase for each DBOS callback and one `durable` phase per step call                      |
| Transactional step | The same workflow observer                                                 | The datasource callback is `attempt`; a successful datasource return is `committed` or `replayed`            |

The kernel maps functions/classes to static names via `operations: ReadonlyMap<Function, string>`.
An unregistered operation gets `unknown`, not a dynamic name. Shared service kernels call this
boundary from `runScript`; the configuration is not passed to the script.

`runWithExistingTransaction` does not report a commit: DBOS owns the transaction, so its outcome is
observed outside, in the shared transactional step executor. A commit or infrastructure error gets
`unknown`; it must not be declared a successful rollback. For steps, successfully obtaining a result
without invoking the callback means `replayed`. An error before the callback does not by itself
prove a replay. Re-executing the workflow body does not count as a new durable business outcome.
Observing the final workflow status and queue state via DBOS belongs to the stage 3 adapters.

The broker carries an optional `transportContext` with bounded `traceparent` and `tracestate`, as
well as the existing correlation ID. Local nested calls use AsyncLocalStorage; remote ones use the
existing JSON envelope. On input, the transport carrier is normalized again. The carrier contains no
credentials, does not take part in authorization and is not added to observer events. An adapter can
read it via `currentBrokerTransportContext` in the handler context.

## Servers

GraphQL factories accept optional `ServerExtensions`: `fastify` — installers of standard hooks and
plugins, `graphql` — typed Apollo plugins. Installers run after Fastify is created, before routes
are registered and Apollo is started. IAM accepts them in `IamHttpServerOptions.extensions`. Hosted
Apps accept options as the fourth argument of `AppGraphQLServerFactory.create`.

An installer receives the root Fastify instance: for example, `app => { app.addHook(...); }`. When
using `app.register`, take Fastify's standard encapsulation into account. Resources are released by
the standard `onClose`/Apollo drain hooks. A failed native plugin installation remains a server
configuration error; `ExecutionObserver` isolation does not replace the framework contract. Gateway
exports `createGatewayConfig(plugins)` for standard Hive plugins.

Bootstrap sets process defaults via `configureRuntimeServerExtensions`, including the shared logger.
`BrokerCoreModuleOptions.extensions` provides an observer factory for service broker instances;
`configureBrokerCorrelationSource` connects the HTTP context to the outgoing broker carrier. All
registrations return a disposer. Opt-in and the shared process lifecycle are described in
[[specs/docs/packages/observability/runtime]].

## Factories and DI

`providerFactory` creates a Nest provider and applies explicit `ProviderFactoryExtension<T>` to the
existing interface. An additional optional DI token is built via
`getProviderExtensionsToken("service.dependency")`; its value is an array of decorators. This wiring
is used to attach adapters to service provider interfaces. The adapter constructor must return an
implementation of the original interface; its configuration errors are not masked. Handling of
export failures inside adapter methods uses observer isolation.

`ServiceExtensionsModule.forFeature` publishes `SERVICE_DESCRIPTOR` and `SERVICE_EXTENSIONS` in DI.
The descriptor contains the service, runtime, roles, a static catalog of operations and the names of
shared resources. Bootstrap creates descriptors from the actual assignments, including processes
with only the worker role; `BootstrapModuleOptions.extensions` allows passing a prepared catalog and
extensions. The default catalog includes the declared workflows; exact kernel operations are set by
the composition root when the corresponding adapter is wired.

The lifecycle owns `attach/start/stop/dispose`. Repeated lifecycle calls are idempotent; `stop`
precedes `dispose`, even if the callbacks are asynchronous or fail. Waiting for an async lifecycle
callback is limited to one second. An extension must cancel its own background work: the wait
timeout cannot cancel an arbitrary promise. Shared process-wide resources must have a single owner
rather than being registered by a separate adapter in each service descriptor.

## Checks

Contract fixtures are located in `packages/service-runtime/src/extensions/lifecycle.test.ts`,
`packages/service-runtime/src/broker/__tests__/BrokerObservers.spec.ts` and
`packages/workflow-runtime/src/lifecycle/*.test.ts`. They cover empty configuration, observer errors
and hangs, commit/rollback/indeterminate outcome, retries/replay, broker context, single completion
and lifecycle release. The tests use DBOS mocks and do not require a monitoring stack.

Related plan: [[specs/docs/architecture/production-observability-implementation-plan]].

Static `providerFactory.operations`, `ExecutionObserver.onDefinition` and workflow/step adapters are
described in [[specs/docs/packages/observability/infrastructure]]. `onDefinition` is called when a
workflow is registered and receives only service/workflow/steps from trusted declarations and
decorator metadata.
