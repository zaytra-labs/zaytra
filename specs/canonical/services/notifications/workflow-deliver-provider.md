---
id: "4rql"
type: feature
title: Workflow `deliverProvider`
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
implementation:
  - services/notifications/src/workflows/NotificationProviderDeliveryWorkflow.ts
  - services/notifications/src/workflows/NotificationDeliveryWorkflow.ts
  - services/notifications/src/repositories/deliveries/DeliveryRepository.ts
  - apps/zaytra-smtp/src/delivery.ts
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

### BR-d7p2 — One delivery through one installation is sent at most once

For a pair of a delivery and a provider installation, `deliverProvider` must send the message to the
provider only if the pair has no attempt that is accepted, delivered, completed with an unknown
outcome, or still running. If such an attempt exists, a repeated run does not create a new attempt
and does not call the provider: an accepted or delivered attempt returns its outcome with the
provider message identifier when available, an unknown one returns the outcome `UNKNOWN`, and
another running one returns the outcome `UNKNOWN` with the code `PROVIDER_ATTEMPT_IN_PROGRESS`. The
rule must hold both after the history of a completed workflow is deleted and with parallel runs: the
storage allows at most one such attempt per pair. An attempt that failed with an error does not
block a retry: a scheduled retry after a transient error or rate limiting creates a new attempt and
sends the message again.

#### SC-d7p3 — A retry after the history is deleted does not resend the email

The provider accepted the delivery's email, the attempt is recorded as accepted, and the
`deliverProvider` history is deleted. The recovered `deliver` runs `deliverProvider` for the same
installation again. The provider is not called, no new attempt appears, and `deliver` gets the
outcome `ACCEPTED` with the previous message identifier and completes the delivery successfully.

#### SC-d7p6 — A retry after an unknown outcome does not send the SMS

A request to the SMS provider timed out, and the attempt is recorded with an unknown outcome. A
repeated run of `deliverProvider` for the same delivery and installation does not call the provider
and returns `UNKNOWN`.

#### SC-d7p7 — A retry after a transient error sends the message

The provider responded with a transient error, the attempt failed with an error, and a retry is
scheduled. When the time comes, `deliverProvider` creates the next attempt with an incremented
number and calls the provider again.

### BR-d7p8 — The provider receives a deterministic idempotency key

`deliverProvider` must pass to the provider an idempotency key unambiguously derived from the
delivery identifier and the installation identifier, the same for all attempts of this pair. The
SMTP provider must derive from this key the email's `Message-ID` header on the domain of the sender
address. A provider whose API does not accept an idempotency key relies only on rule BR-d7p2.

#### SC-d7p9 — A resent email carries the same Message-ID

Sending an email through an SMTP installation is retried after a connection error. Both emails
passed to the SMTP server contain the same `Message-ID`, built from the delivery identifier and the
installation identifier, while emails of other deliveries or installations have a different
`Message-ID`.

### BR-d7pc — A delivery goes only to the channel's providers

If the route of the `notifications` capability includes several installations, a delivery must go
only to the installations whose capabilities declare the delivery channel. An installation whose
capabilities could not be read stays in the route and itself responds `UNSUPPORTED` if the channel
is not supported. If no installation declares the channel, the delivery completes with the status
`BLOCKED_NO_PROVIDER` and the code `NO_PROVIDER_SUPPORTS_CHANNEL`.

#### SC-d7pd — An SMS does not go to the SMTP provider

The project has an SMTP App with the EMAIL channel and an SMS provider with the SMS channel
installed. An SMS delivery is sent only through the SMS provider; no attempt is created for the SMTP
installation.

### BR-d7pe — Sender identity comes from channel configuration

When the email channel has a sender address, Notifications must send that address to the provider.
Otherwise it must omit the sender and let the provider apply its own requirements.

#### SC-d7pf — A sender is required by SMTP

The email channel has no sender address and its SMTP provider requires one. The provider reports a
configuration failure without inventing a project address. The attempt is recorded as failed, not as
unknown, and is not repeated.

### BR-d9s4 — Protected attempts retain only classified results

For a protected delivery the workflow must omit free-form provider diagnostics and message
identifiers. The outcome and retry decision must be independent of any secret reflected by the
provider. The durable invocation and result must not contain a rendered authentication secret. A
failure during rendering before content binding must create no provider attempt.

#### SC-d9s4 — A provider quotes the message body in its response

An error includes a login code and a subsequent success contains the link in a receipt. The two
attempts record their outcomes without retaining the code or link.

#### SC-d9sa — The worker cannot confirm the provider result

A transport error known to precede execution permits a bounded retry. A step timeout, unknown
transport outcome or possible provider acceptance produces `UNKNOWN` and no retry. A temporary
provider rejection retains the same retry decision across a local or remote broker call.
