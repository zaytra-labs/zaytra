---
id: "m7q4"
type: shared
title: Mutation atomicity on failure
status: verified
owners:
  - service-runtime
tags:
  - mutation
  - transaction
  - shared
---

## Requirements

### BR-s5j9 — A validation failure does not commit state

If validation fails before the transactional commit point, the operation does not commit canonical
state, audit records, integration messages, or external side effects.

#### SC-o9d5 — Validation failure

If a business validation rule is violated before the transactional commit point, canonical state
remains unchanged and the external side effect is not performed.
