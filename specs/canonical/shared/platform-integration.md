---
id: "zx00"
type: shared
title: Platform integration contracts
status: verified
owners:
  - bootstrap
  - iam
  - workflow-control
related:
  - "[[specs/canonical/shared/runtime-horizontal-scaling]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-zx11 — Admin context resolution

The resolver must authenticate the calling service before validating the payload. It must confirm
the selected tenant against live access and distinguish invalid requests from invalid tokens.

#### SC-zx11 — Owner and outsider select the same project

The owner receives the confirmed project, catalog fingerprint and bounded cache dependencies.
Live authorization marks the envelope incomplete. The outsider receives a scope error with HTTP 403.

#### SC-zx12 — Missing caller credential

An empty request without a service credential returns HTTP 401 with UNAUTHORIZED.

#### SC-zx13 — Missing payload fields

An authenticated caller sends an empty payload and receives HTTP 400 with INVALID_REQUEST.

#### SC-zx14 — Invalid user token

An authenticated caller sends a request ID and an invalid access token and receives HTTP 401 with
TOKEN_INVALID.

### BR-zx15 — Account access without a tenant

Platform account access must survive refresh within the same login and end on logout.

#### SC-zx15 — Refresh and logout before organization selection

A new user reads the current device without receiving a session token. After refresh the device
keeps its ID. Logout invalidates subsequent access to the device list.

### BR-zx21 — Runtime parity

Both runtime topologies must expose the same declared contracts and health endpoints.

#### SC-zx21 — Contract snapshots

The running system's broker manifest, declarations, composed schema and database structure match
the reviewed baseline.

#### SC-zx22 — Service identity after readiness

After startup, the root and health endpoints of Apps, Audit, IAM, Media and Notifications return
HTTP 200 with the expected service identity and healthy status.

#### SC-zx23 — Conductor health boundary

Conductor reports readiness and health while the operator protocol and command routes return 404.

### BR-zx31 — Workflow execution across runtime roles

The runtime must allow provisioning to make progress while parents wait for assignments. Only
active schedulers may initiate maintenance work. Removed commands must be unavailable to callers.

#### SC-zx31 — Full provisioning concurrency

Thirty-two concurrent organization creations, including invited owners, wait for their assignments.
All finish with provisioned organizations and corresponding assignments.

#### SC-zx32 — Maintenance boundary

At the 03:00 tick, event dead-letter cleanup and Media garbage collection run once with deterministic
identities and global partitions on the maintenance queue. A retained executor starts neither job.

#### SC-zx33 — Removed IAM commands

The broker rejects the former standalone role, member, ownership transfer and organization field
workflows as unknown. They leave no workflow records.

### BR-zx41 — Platform mail retry

A retryable SMTP rejection must preserve message identity and keep authentication material out of
workflow history.

#### SC-zx41 — Retry a login code and request password recovery

After one rejection the repeated message has the same body and Message-ID. The user completes
sign-in with the code and requests a password reset. Workflow history does not reveal the code
or reset proof.
