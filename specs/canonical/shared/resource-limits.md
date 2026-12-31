---
id: "gvgx"
type: shared
title: Resource limits
status: verified
owners:
  - platform
related:
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
implementation:
  - packages/service-runtime/src/broker/BrokerModule.ts
  - packages/service-runtime/src/index.ts
  - packages/service-config/src/declaration.ts
  - packages/service-framework/src/registries.ts
  - services/iam/src/gauges.ts
  - packages/service-config/src/limits.ts
  - packages/zaytra/src/limits.ts
  - packages/service-runtime/src/PolicyStore.ts
  - services/media/src/limits.ts
---

## Requirements

### BR-gvg1 — Local gauge admission

Holds and pending deletion must retain ownership and project reservations. Restoring the resource
must reuse its reservation. Purge must release each retained slot exactly once.

Resource owners must count reservations and committed resources under a transaction lock even for
unlimited terms. Missing or incompatible required terms must return retryable POLICY_UNAVAILABLE.
Reductions must remain possible.

#### SC-gvg1 — Competing creates

At four of five, one pending create consumes the remaining slot. Confirmation keeps the total
unchanged. A downgrade blocks increases until usage falls below the limit.

### BR-gvg2 — Snapshot identity

Owners must preserve unknown entries, reject equal revision conflicts and validate each required
gauge against the local declaration.

#### SC-gvg2 — Gap in delivery

Revision five follows two. A late revision four is ignored. An unknown key does not prevent use of
valid terms.

### BR-q6gt — Single-operation limits and feature authorization

A Nest service must be able to inject the evaluator scoped to its service. A service defined with
`defineService` must receive the same checks through `ctx.limits`. Both must be able to lock and
install the full snapshot inside the owner's Drizzle transaction.

A MAX must constrain a single nonnegative integer measurement in the declared unit and must have
only a finite HARD value. It must not allocate a counter. A GATE must take a boolean and must not
accept numeric bounds, units, counting rules or modes. An enabled gate must still require ordinary
authorization. Invalid bounds, defaults and unsupported modes must fail declaration or assignment.

#### SC-q6gt — A customer capability is disabled

A service rejects a gate with a numeric default or a unit at startup. A valid disabled gate blocks
an otherwise authorized write. Enabling the gate does not grant a missing permission. Two operations
exactly at a MAX both fit. An operation one unit larger fails.

#### SC-q6gu — Independent recovery

A snapshot contains a new unknown key, an incompatible gate and a valid gauge. Installation
preserves the unknown entry. The gauge remains usable and a gate-dependent operation reports
POLICY_UNAVAILABLE until a compatible replacement arrives. An absent key has the same local effect.
