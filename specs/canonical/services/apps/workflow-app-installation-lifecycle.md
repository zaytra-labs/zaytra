---
id: "55um"
type: feature
title: Workflow `appInstallationLifecycle`
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
implementation:
  - services/apps/src/runtime-declaration.ts
  - services/apps/src/control-plane/AppInstallationSecretStore.ts
  - services/apps/src/workflows/app-installation-lifecycle/AppInstallationLifecycleWorkflow.ts
  - services/apps/src/runtime/AppServingPolicy.ts
  - services/apps/src/runtime/AppCapabilityContracts.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-lcy1 — Updating an installation does not stop servicing accepted work

Callbacks, reconciliation, and completion of already accepted operations must keep working while the
installation is being updated, after a failed update (with the previously accepted manifest and
routes), and while the shutdown protocol checks obligations. New work is available only to an active
installation. Servicing is allowed only for operations that the capability owner's contract
classifies as SERVICING, and only for a pinned installation; it does not open arbitrary calls to an
inactive installation.

#### SC-lcy1 — Callback during an App update

While the installation is being updated, the capability owner calls a SERVICING operation for
already accepted work. The call is executed; new work through this installation is not accepted
until the update finishes.

### BR-lcy2 — Suspension and deletion are rejected when obligations are open

Before suspending or deleting an installation, Apps must close the admission gate of every assigned
capability whose contract declares a gate, and obtain from the owner the list of obligations that a
race with accepting new work can no longer slip past. If obligations remain, the command is rejected
with a safe list of reasons and counts, the installation returns to its previous state, and the
gates closed by the command are reopened. An update that removes a SERVICING operation needed by
existing obligations is rejected in the same way. Owner unavailability while closing a gate is a
command rejection, not a failed transition. Resuming a suspended installation opens the gates closed
by the suspension.

#### SC-lcy2 — Suspension with an open obligation

An administrator suspends an installation for which the capability owner reports an open obligation.
The command is rejected with the reason and count, the installation remains active, and accepted and
new work continue to be serviced.

#### SC-lcy3 — Concurrent work acceptance and suspension

The owner accepts new work at the moment of suspension. The work is either accepted before the gate
closes, and the suspension is rejected because of it, or it is rejected at acceptance; a suspended
installation is not left with unserviced work.
