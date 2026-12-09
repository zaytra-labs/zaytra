---
tags:
  - pattern
  - concurrency
  - no-cas
related:
  - specs/docs/adrs/decisions
  - specs/docs/patterns/admin-aggregate-mutations
---

# No CAS or optimistic locking

Zaytra forbids public and internal compare-and-swap for domain commands. Commands must not accept,
compare, or return expected version, revision, timestamp, ETag, or hash tokens for optimistic
locking.

## Mandatory rules

- GraphQL mutation input contains no expected version/revision fields for protecting aggregate
  state.
- A repository does not implement conditional writes by comparing the aggregate version.
- Concurrency is resolved by transactional constraints, locks, unique constraints, workflow
  serialization, and idempotency.
- A technical revision is acceptable as an identifier of a computed immutable snapshot, provided it
  is not used as a CAS version of a mutable aggregate.
- A concurrency error must have stable domain semantics rather than exposing a storage token.

## Related documents

- [[specs/docs/adrs/decisions#ADR-006|ADR-006]]
- [[specs/docs/patterns/admin-aggregate-mutations|Admin aggregate mutations]]
- [[specs/docs/packages/workflow-runtime/idempotency|DBOS idempotency]]
