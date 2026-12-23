---
id: "8q3d"
type: feature
title: "`authDelivery` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/services/SystemMail.ts
  - services/iam/src/infrastructure/notifications/PlatformDeliveryAdapter.ts
  - services/iam/src/actions/index.ts
  - services/iam/src/workflows/auth-delivery/AuthDeliveryWorkflow.ts
  - services/iam/src/workflows/auth-delivery/dto/DeliveryAttempt.ts
  - services/iam/src/services/DurableAuthDelivery.ts
  - services/iam/src/iam.nest-service.ts
  - services/iam/src/worker-providers.ts
  - services/iam/src/runtime-declaration.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
related:
  - "[[specs/canonical/services/iam/contract-security-audit]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
  - "[[specs/canonical/services/iam/contract-realm-account]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-application-auth-notifications]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-8qd1 — A committed message survives the loss of its dispatcher

IAM must commit the time-limited encrypted message with its verification record. Only committed rows
may be claimed. Each attempt must use a bounded lease and a durable identity made from the row ID
and attempt number. A new lease must supersede the previous one. An older completion must not
cancel, resend or acknowledge a newer attempt. A lost workflow start acknowledgement must leave the
current lease intact even on the last attempt. The direct `iam.authDelivery` workflow keeps its
attempt identity separate from command recovery for `iam.applicationUpdate`.

The scheduler must be able to dispatch `iam.authDelivery` directly without an Admin GraphQL request,
an organization selection or an organization update command. Ownership invitations and transfer
proposals must not consume an authentication delivery lease.

#### SC-8qd1 — The scheduler stops after claiming a message

The first scheduler stops before the workflow starts. After the lease expires, a second scheduler
starts another attempt for the same message. A late retry result from the first lease leaves the
second attempt unchanged. Late success and cancellation have the same effect. A rolled-back message
never appears in the queue.

### BR-8qd2 — The last transport step alone receives the proof

The workflow must use only a row ID and attempt number as input. IAM must check the realm, purpose,
recipient, current verification, credential version when applicable and expiry on every attempt. The
external step must return only the outcome. A platform delivery must use system SMTP. An application
delivery must pass a reference to Notifications and retain the encrypted content only until a
terminal outcome, cancellation or expiry. For headless application sign-in, a verification link must
use the validated verification page supplied by the application. The OAuth code callback must never
be used as a fallback verification page. For an email or phone code, the current verification must
match both the delivery purpose and the recipient address even when the account has yet to be
created.

A service that can resolve historical project ownership for file cleanup has no delivery authority
from that lookup. The delivery action must independently verify its caller.

IAM must obtain an Audit receipt before it rate limits a platform email request or queues a
verification message. If delivery is unavailable, the attempt must record that reason without
including the recipient address or proof. A delivery retry must not start another sign-in attempt.

#### SC-8qd2 — The SMTP response is lost

A retry sends the same one-time link with the same Message-ID and original deadline. The history
contains no code, link, message body or provider exception. Only one confirmation may succeed.

#### SC-8qd3 — An application proof is replaced before the provider runs

A new request supersedes a queued code. The provider cannot open the first reference even when it
presents the original project and recipient. The current request is independent.

### BR-8qd3 — Delivery ends within the ticket lifetime

IAM must bound retries, stop on cancellation or expiry and delete protected content at completion. A
terminal delivery failure must cancel the undelivered proof. A failed address change must retain the
current address and clear only its own pending request. Completion with a delivery ID must match the
exact binding. Completion without one must match only unbound content. A possible provider
acceptance releases the envelope but preserves the proof until use, replacement or expiration.

#### SC-8qd9 — Rendering fails before the delivery is bound

A terminal template failure cancels the unbound proof and clears its pending address. A late failure
from another attempt leaves content already bound to a delivery intact.

#### SC-8qd4 — A retry would occur after expiration

An unavailable transport returns a retryable failure too close to the deadline. The dispatch ends
without another send. No encrypted message remains, the ticket cannot be redeemed and the current
address remains usable.

### BR-op68 — Instance mail has its own delivery status

A scheduled instance notice must use the platform mail channel. A repeated dispatch of the same
notice must retain the original recipient set and individual delivery results across restarts.

IAM must queue operator invitations, security notices and test mail independently of projects, Apps
and tenant quotas. Only a committed change can initiate delivery. IAM must retry transient transport
errors within the delivery deadline and preserve terminal status. An expired or superseded
invitation must not be sent.

An invitation must not be sent after the assignment of the Owner who issued it has expired.

#### SC-op68 — An invitation survives a restart

A deployment without a project invites a verified account. The first attempt times out. A different
worker sends the pending message through system SMTP with the same message identifier and original
expiry instant. A stale acknowledgement cannot overwrite the latest result. A permanent SMTP
rejection ends in failure. A superseded invitation ends in cancellation. A transient failure whose
next retry would reach the expiry time ends immediately in failure.
