---
tags:
  - architecture
  - request-flow
related:
  - specs/docs/architecture/overview
  - specs/docs/patterns/script
  - specs/docs/patterns/repository
---

# Request flow

## General sequence

1. The client sends a GraphQL request to the Admin gateway.
2. The gateway builds a federation query plan and routes parts of the request to the corresponding
   subgraphs.
3. The resolver validates the transport input and passes the operation to the script or query layer.
4. The script performs authorization and business rules, managing the transaction boundary directly
   or through a DBOS workflow.
5. The repository reads or modifies data only within its own service's bounded context.
6. The state change is committed together with the required audit/idempotency data.
7. External side effects run after the canonical transaction is committed.
8. The resolver converts the result into a GraphQL payload and stable `userErrors`.

## Mandatory boundaries

- The resolver contains no business logic and does not manage transactions.
- A cross-service change is not performed by directly accessing another service's tables.
- Tenant context must be propagated through the entire flow.
- Retriable commands are bound to an idempotency identity.
- Publishing an integration event does not precede committing the canonical state.

## Related documents

- [[specs/docs/patterns/federation|GraphQL federation]]
- [[specs/docs/patterns/script|Script pattern]]
- [[specs/docs/patterns/repository|Repository pattern]]
- [[specs/docs/packages/workflow-runtime/workflows|DBOS workflows]]
- [[specs/docs/architecture/transactional-outbox|Transactional Outbox]]
