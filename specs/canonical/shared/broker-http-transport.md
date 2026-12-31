---
id: "d7q2"
type: shared
title: Shared HTTP transport contract of the service broker
status: verified
owners:
  - service-runtime
depends_on:
  - "[[specs/canonical/shared/service-runtime-routing]]"
related:
  - "[[specs/docs/packages/service-runtime/service-broker]]"
  - "[[specs/docs/architecture/service-boundaries]]"
tags:
  - broker
  - http
  - transport
  - runtime
implementation:
  - packages/service-runtime/src/broker/BrokerCallContext.ts
  - packages/service-runtime/src/broker/ServiceBroker.ts
  - packages/service-runtime/src/broker/BrokerHttpServer.ts
  - packages/service-runtime/src/broker/BrokerHttpClient.ts
  - packages/service-runtime/src/broker/BrokerRuntimeTypes.ts
  - packages/service-runtime/src/broker/__tests__/BrokerHttpRuntime.spec.ts
---

## Requirements

### BR-t4n8 — The transport is hidden behind a single broker interface

A service's business code must invoke actions, events, and workflows through the single service
broker interface and must not choose the HTTP client, the runtime address, or the local dispatch
method. The same typed invocation must preserve the observable contract when services are co-located
and when they are deployed separately. A successful action must return its domain value directly as
the result, without additional dependency metadata.

#### SC-v6c1 — The same invocation in two topologies

One qualified invocation runs first with the calling and target services co-located, then with the
target service deployed in another runtime. Both executions accept the same parameters and return
the same domain result or an equivalent domain error, and the business code gets no transport
dependencies.

### BR-p3h7 — The route is determined by the API owner of the target service

The broker must extract the target service from the qualified operation name and resolve its API
placement. If the current runtime is assigned as the API owner, local dispatch must be chosen;
otherwise, the configured HTTP endpoint of the API owner must be used. Loading a worker of the same
service must not change the route. Automatic fallback is not allowed.

#### SC-k8m2 — The implementation is in a worker, but the API is remote

The current runtime contains a worker of the target service and an in-memory implementation with the
same name. Its role does not include the API of this service. The broker sends the action or the
workflow acceptance request to the API owner without running the local handler.

### BR-r5w9 — An incoming HTTP invocation terminates at the API owner

The receiving runtime must resolve only API operations of services for which it is assigned the
`api` role, and pass the validated invocation to the local action or command acceptance handler.
Durably enqueueing a workflow is not considered repeated HTTP routing. Forwarding an incoming
invocation again through the outgoing broker interface is not allowed.

#### SC-d2f6 — The request is addressed to another API owner

A runtime receives an HTTP request for an operation of a service whose API is assigned to another
runtime. The request is rejected as a routing error before the handler is invoked and is not
forwarded to the next runtime.

### BR-a8j4 — The caller identity is created by the infrastructure

The receiving runtime must authenticate the calling runtime and verify its explicit right to
represent the specified service with the assigned role. The API, worker, and scheduler of one
service may have this right regardless of API placement, but a role assignment does not cancel
authorization of the target operation. An unverified caller, event producer, and App provenance from
the payload must not create a trusted identity. The right to create event provenance is allowed only
for authorized Events roles, and App provenance only for authorized Apps roles.

#### SC-u3x7 — Spoofing the calling service

An authenticated runtime without a Notifications assignment passes `caller.service: notifications`.
The receiver rejects the invocation before the target operation runs.

#### SC-z2r1 — A worker represents its own service

A Notifications worker invokes a Media action with the trusted Notifications identity. The receiver
confirms the worker assignment for Notifications and performs the regular operation authorization;
the caller lacking the API role is not considered service spoofing.

### BR-s6e4 — The broker endpoint is available only within the internal network

The broker HTTP endpoint must not be published through an external Ingress or a public gateway. The
runtime must accept it on a separate internal listener, and the deployment policy must allow access
only to authenticated Zaytra runtime workloads.

#### SC-l9c3 — An external client accesses the broker endpoint

An unauthenticated client tries to invoke the internal broker endpoint through a public route or a
direct network address. The request does not reach the handler and does not reveal the list of
operations, metadata, or runtime details.

### BR-c9l2 — The wire protocol is versioned and portable

The HTTP envelope must contain a supported protocol version, the qualified operation name,
JSON-compatible parameters, a request identifier, and an absolute deadline. An unknown version, an
unqualified name, a non-portable value, or exceeding the configured size must lead to an explicit
protocol error before the handler is invoked.

#### SC-g4u8 — An unsupported version is received

A runtime receives a correctly authenticated envelope with an unknown protocol version. It returns a
stable incompatibility error and does not invoke the local handler.

### BR-e6s3 — Errors preserve their semantics across the transport boundary

A remote response must distinguish domain, validation, authorization, protocol, and transient
infrastructure errors, pass a stable code and a retryable flag, and must not reveal the stack trace,
secrets, or internal data. The calling broker must restore known public error types the same way as
for a local invocation.

#### SC-n7v5 — Remote authorization error

The target handler rejects the request with a known authorization error. The calling service gets
the same public code and structured user errors as with local execution, without the remote stack
trace. A denied workflow start retains the public admission reason in the first error line.

### BR-h2y6 — A timeout does not determine the operation outcome

An action caller may supply an absolute deadline in Unix milliseconds. The broker must reject an
expired call before dispatch, bound the local wait and use the earlier of the supplied deadline and
the transport deadline for remote calls. The receiving handler must see that effective deadline.

A deadline or a connection break after the request has been sent must report an unknown outcome to
the caller, unless the infrastructure has proven that the handler did not start executing. Such a
result must not be automatically classified as safe to retry for a mutating operation.

#### SC-b7dl — The caller limits the action wait

A local action takes longer than its caller's budget. The caller receives a deadline error. An
already expired invocation never enters the handler. A remote handler receives the shortened
deadline from the validated transport envelope.

#### SC-q5t9 — The response is lost after execution

The remote handler completed the change, but the connection broke before the response was received.
The caller gets an unknown-outcome error and does not treat the absence of a response as proof of a
rollback.

### BR-m4d7 — The correlation identity passes through the runtime boundary

An incoming request must continue the passed trusted correlation identity or create one at the first
transport boundary. The same identity must be used in logs, nested broker invocations, and workflow
starts without including the varying value in semantic idempotency.

#### SC-z8r1 — Nested remote invocation

The first runtime accepts a request with a correlation identity and invokes an operation of the
second runtime, which calls the third. All three runtimes tie observability to one identity, while
workflow IDs and idempotency keys stay stable regardless of it.
