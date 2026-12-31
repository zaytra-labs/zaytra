---
id: "cpc7"
type: feature
title: Capability contracts published by their owners
status: verified
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
implementation:
  - packages/app-graphql-runtime/src/AppGraphQLServerFactory.ts
  - services/apps/src/runtime/AppContextRunner.ts
  - services/apps/src/runtime/AppBrokerFacadeFactory.ts
  - services/apps/src/runtime/ProtectedNotification.ts
  - packages/app-sdk/src/capabilities.ts
  - services/apps/src/runtime/AppCapabilityContracts.ts
  - services/apps/src/control-plane/AppsPlatformActions.ts
tags:
  - capability
  - app-sdk
related:
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-cap1 — Capability rules are defined by its owner

The rules of a specific capability (the required routing and assignment mode, the allowed
operations, the operations for SERVICING and CONFIGURATION assignments, the error propagation mode,
and the admission gate) must be described by a contract that the capability's owner service
publishes in its service declaration (`contributions.appCapabilities`). App SDK and Apps must not
contain the rules of specific capabilities. Apps must know the contracts of all configured services,
including those running in other processes. At startup, Apps must reject an App whose manifest
violates a published contract. A capability without a published contract is served only for
ADMISSION, with any routing and assignment mode, without an admission gate, and with App errors
passed through unchanged; Apps logs a warning about such a manifest.

Only Audit may ask Apps to validate a comment target. Apps must validate the installation, project
and organization UUIDs before looking up an installation. An uninstalled or mismatched installation
cannot receive comments.

#### SC-cap1 — Call not for ADMISSION

The capability owner calls an operation of a pinned installation with the SERVICING assignment. An
operation that the owner's contract does not classify as SERVICING, and an operation of a capability
without a contract, are rejected before the App is called. An operation from the contract's
SERVICING list is executed.

#### SC-cap4 — Manifest violates the contract

The owner's contract requires broadcast routing, but the App declares the capability with `single`
routing. Apps startup rejects the App with a list of violations; the App does not become available
to the runtime.

### BR-cap2 — App errors are propagated according to the contract mode

For a capability with the `structured` error mode, Apps must pass to the calling service only the
code, the retry flag, and the effect of the App error; the message and cause of the error must not
leave Apps. An error without a structured code is passed as `APP_IMPLEMENTATION_EXCEPTION` with an
unknown effect. In the `passthrough` mode (the default), the App error is passed through unchanged;
the code, the message and the details that it declares must also reach a calling service that runs
in another process.

#### SC-cap2 — Structured App error

The App rejects an operation of a capability in `structured` mode with an error that has a code and
a message containing provider data. The calling service receives only the error code, without the
App message.

#### SC-cap3 — Error of a capability without a contract

An App operation of a capability without a published contract fails with an error. The calling
service receives the original App error.

#### SC-cap6 — Declared App error for a service in another process

An App of a capability in `passthrough` mode refuses an operation with a code and details that name
a wrong configuration. The calling service runs in another process and receives the same code and
details, not an internal broker error with an unknown outcome.

### BR-cap3 — Secret revocation checks owners' obligations

Before revoking an installation secret, Apps must close the admission gate of every assigned
capability whose contract declares a gate. If the gate is already held by another request, or the
owner reports open obligations, the secret is not revoked. Gates closed by the revocation request
must be reopened on any outcome, including recovery after a failure. An installation without such
capabilities revokes the secret without calling the owners.

#### SC-cap5 — Secret revocation with an open obligation

An administrator revokes the secret of an installation whose capability has an open obligation
reported by the owner. The secret remains active, and the owner's gate is reopened.

### BR-d9s5 — A selected installation can send a protected message

Apps must accept protected sends only from Notifications for the active installation, project and
delivery. Only the invocation of that installation can resolve the short-lived content. The final
message must replace the reference in text and encode links safely in HTML. The broker must carry
neither the plaintext content nor arbitrary provider responses. Local and remote calls must return
the same failure classification to Notifications. Only a safe temporary failure permits a retry.
Possible provider acceptance must prevent retries.

#### SC-d9s5 — A caller reuses the reference outside a dispatch

The selected handler receives a six-digit code during a valid send. Calling a handler directly with
copied metadata, a different installation or a different recipient produces no protected message. A
subsequent provider failure does not expose the code to the caller.

#### SC-d9s7 — A remote provider reports a temporary rejection or possible acceptance

An SMTP provider rejects the first attempt with a temporary error. Notifications receives a
retryable failure over the HTTP broker and can send the same message again. If the provider may
already have accepted the message, Notifications receives an unknown outcome and stops retrying.
Neither result includes the provider response or the sign-in link.

#### SC-d9s8 — A template places a protected reference in markup

Only an ordinary HTML text node can receive a login code. A link may also replace the complete
`href` of an HTML anchor. The provider receives no message if any reference occurs in a comment, a
different attribute, raw text, a template or foreign markup. Quoted punctuation cannot change the
parsed position of a reference.
