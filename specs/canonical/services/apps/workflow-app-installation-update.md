---
id: "mm7z"
type: feature
title: Workflow `appInstallationUpdate`
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
api:
  - Mutation.appInstallationUpdate
implementation:
  - services/apps/src/workflows/CommandEffects.ts
  - services/apps/migrations/domains/0700_commands/0700_commands__results.sql
  - services/apps/src/repositories/Repository.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/apps/src/workflows/app-installation-update/AppInstallationUpdateWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
related:
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-aps1 — Generic secret writes are limited to platform names

The generic secret operation during installation and update must accept only names that the App
manifest declared as `secrets.adminWritable`. All other names belong to the App: a request with such
a name must be rejected on the backend, not only in the interface. The secret value must not get
into the input, output, or history of a durable workflow: the authorized request stores the
ciphertext in the input staging, and the workflow receives only a handle bound to the project, the
App, and the actor.

#### SC-aps1 — Attempt to overwrite a key generation through Admin

An administrator passes a generic secret with the name of an App key generation. The request is
rejected with a field error; the secret and the installation configuration do not change.

#### SC-aps2 — Platform secret set through Admin

An administrator sets a platform secret. The installation gets the new value, and the workflow input
and history contain only the handle and the fingerprint, without the secret value.

### BR-aps2 — A key generation is activated under a new immutable name

Activating an App's staged secret must create a new name and must not overwrite or reuse an existing
name, including a revoked one. Repeating the activation with the same request key must return the
same name without requiring the already consumed handle to be read again. The ciphertext must be
bound to the purpose, the installation, and the name: moving the ciphertext to another installation
or under another name must not yield a decrypted secret.

#### SC-aps3 — Reusing the name of a revoked key

After a generation is revoked, the App tries to activate a new key under the same name. The
activation is rejected; the new key requires a new name.

#### SC-aps4 — Ciphertext copied to another installation

The secret ciphertext of one installation is written into the row of another installation. Reading
the secret in the second installation fails with an error, and the value is not disclosed.

### BR-rtk1 — Emergency receiver token revocation is separate from scheduled rotation

A scheduled rotation must keep accepting the previous addresses until their lease and grace period
end. An emergency revocation after a compromise must immediately stop accepting all previous
addresses, issue a new token, be recorded in the audit with a separate operation type, and notify of
the revocation the owner of every assigned capability whose contract declares a reconciliation
action, so that the owner reconciles the installation's open obligations.

#### SC-rtk1 — Revoking a compromised token

An administrator revokes a token as compromised. Callbacks to the previous address get 404, the App
receives a notification about the address change, and capability owners with a reconciliation action
receive a reconciliation request with the reason `RECEIVER_TOKEN_REVOKED`.

### BR-aic9 — Independent operations have durable results

Validation and each operation position have separate command results. The service commits a position
with its result and preserves the outcomes of other positions on a business refusal.

#### SC-aic9 — A committed position is retried

A retry with the same command identity reuses the recorded position and continues pending effects
without applying that position again.
