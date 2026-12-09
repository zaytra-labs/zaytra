---
id: "cpc7"
type: feature
title: Capability contracts published by their owners
status: draft
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
implementation:
  - packages/app-sdk/src/capabilities.ts
  - services/apps/src/runtime/AppCapabilityContracts.ts
  - services/apps/src/control-plane/AppsPlatformActions.ts
tags:
  - capability
  - app-sdk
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
unknown effect. In the `passthrough` mode (the default), the App error is passed through unchanged.

#### SC-cap2 — Structured App error

The App rejects an operation of a capability in `structured` mode with an error that has a code and
a message containing provider data. The calling service receives only the error code, without the
App message.

#### SC-cap3 — Error of a capability without a contract

An App operation of a capability without a published contract fails with an error. The calling
service receives the original App error.

### BR-cap3 — Secret revocation checks owners' obligations

Before revoking an installation secret, Apps must close the admission gate of every assigned
capability whose contract declares a gate. If the gate is already held by another request, or the
owner reports open obligations, the secret is not revoked. Gates closed by the revocation request
must be reopened on any outcome, including recovery after a failure. An installation without such
capabilities revokes the secret without calling the owners.

#### SC-cap5 — Secret revocation with an open obligation

An administrator revokes the secret of an installation whose capability has an open obligation
reported by the owner. The secret remains active, and the owner's gate is reopened.
