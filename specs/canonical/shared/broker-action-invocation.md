---
id: "j4u8"
type: shared
title: Contract for local and remote broker action invocation
status: verified
owners:
  - service-runtime
includes:
  - spec: "d7q2"
    ref: "[[specs/canonical/shared/broker-http-transport]]"
related:
  - "[[specs/docs/packages/service-runtime/service-broker]]"
tags:
  - broker
  - action
  - http
---

## Requirements

### BR-q7n3 — An action is invoked only by its qualified name

An action invocation must use a name of the form `<service>.<action>`. The first segment must
unambiguously identify the target service and must not be overridden by parameters, transport
metadata, or the response of a remote process.

#### SC-a5v9 — Parameters contain a different service name

A `media.resolveFiles` call contains a field inside params naming Notifications as the owner of the
operation. The route remains assigned to Media, and the params field does not affect the choice of
process or the identity of the caller.

### BR-d6m2 — Local and remote actions use one dispatcher

Decorator registration, input contract validation, authorization, handler invocation, and result
conversion must belong to the shared local dispatcher. The HTTP adapter must only validate the
transport envelope and pass the trusted invocation to it. A remote invocation must use
`POST /internal/broker/v1/actions/call` and wait for the handler's typed result.

#### SC-x4h8 — Identical validation error

Invalid parameters are passed to one action locally and over HTTP. In both cases, the dispatcher
does not run the business logic and returns the same validation error code, fields, and messages.

### BR-w8p5 — The action catalog does not depend on process availability

The presence of an action and its metadata must be determined by the owner's versioned manifest, not
by a successful health check or a network request during a business operation. Local registration
must be checked against the manifest, and an unknown action must fail with an explicit contract
error.

#### SC-c3k7 — A process with a declared action is unavailable

The manifest declares an action and its metadata, but the owning process is temporarily unavailable.
`hasAction` keeps confirming that the contract exists, and an execution attempt returns a transient
transport error instead of an `action not found` result.

### BR-n2f4 — Action metadata is identical in all processes

Action properties, including `readOnly` and the retry policy, must come from a single manifest and
have the same value for local callers, remote callers, and the Events service. A remote process must
not change metadata only for its own HTTP endpoint.

#### SC-r9s6 — Events reads the retry policy of a remote handler

An event handler is hosted in a remote process and declares its own retry policy. Events gets it
from the manifest and creates a delivery with the same parameters that would be used if they were
co-located.

### BR-f4c7 — A dynamic manifest is updated with an atomic version

A process that owns dynamically registered actions must publish them through an authoritative
versioned manifest. Adding, replacing, or removing a set must become visible to other processes
atomically; a partially updated set must not take part in routing or in event handler discovery.

#### SC-u8n2 — Apps replaces the version of an action set

Apps activates a new version of an application with a changed set of actions. Other processes see
either the full previous manifest or the full new manifest, and do not invoke a mix of operations
from two versions.

### BR-v5g1 — Automatic action retry takes its effects into account

The transport may automatically retry an action only when the manifest marks it as read-only or the
operation contract provides stable idempotency for the same request. An action that may cause a
change and has an unknown outcome must not be retried merely because of a network error.

#### SC-h7d3 — The response of a mutating action is lost

A mutating action does not declare an idempotent contract and finishes its work before the
connection is lost. The transport returns an unknown outcome and does not send the action again.

### BR-b9t6 — Process shutdown takes active action invocations into account

A process that has stopped accepting new requests must wait for active local and HTTP handlers
within the configured shutdown period. After it expires, unfinished remote invocations must report
an unknown outcome, not a successful result or a proven rollback.

#### SC-m3q8 — Stopping during an action

A process receives a shutdown signal while a remote action is running. Readiness is withdrawn before
new invocations are accepted; the active handler gets a period to finish, and its caller gets the
actual result or an unknown outcome.
