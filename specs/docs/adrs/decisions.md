---
tags:
  - architecture
  - adr
  - decisions
related:
  - specs/docs/architecture/overview
  - specs/docs/architecture/request-flow
---

# Architecture decisions

Key decisions that shaped the platform architecture.

## ADR-001: Microservice architecture

### Context

The corporate backend consists of loosely coupled domains: identity and access, projects, media,
notifications, events and audit. Each domain is a separate bounded context with its own data model
and business rules.

### Decision

Use a microservice architecture in which each domain is a separate service.

### Rationale

- **Independent development** — teams can work on different services without conflicts.
- **Independent deployment** — Media can be deployed without affecting IAM.
- **Selective scaling** — high-load services (Media, Events) scale independently.
- **Failure isolation** — a notification delivery failure does not break user sign-in.

### Consequences

- Service discovery and inter-service communication are required.
- Distributed transactions require the saga pattern.
- Monitoring and debugging become more complex.

## ADR-002: GraphQL Federation

### Context

Clients need a single API rather than a separate endpoint for each service. Traditional proxying
through an API gateway is complex and creates tight coupling.

### Decision

Use GraphQL Federation, in which each service owns its part of the schema and the gateway merges
them into a single supergraph.

### Rationale

- **Schema ownership** — each service defines and maintains its own types.
- **Single endpoint** — the client sends one request, and the gateway distributes it across
  services.
- **Type extension** — services can extend types of other services (for example, adding change
  history from Audit to IAM entities).
- **Automatic composition** — Hive Gateway assembles the supergraph from subgraph schemas.

### Implementation

- Each service provides an Apollo Server subgraph.
- Hive Gateway assembles the supergraph and provides the Admin API (4001).
- The schema is exported via `zaytra schema --action build`.

### Consequences

- Federation directives (`@key`, `@extends`, `@external`) need to be managed.
- Schema composition can fail when services have conflicting types.
- The gateway adds query planning overhead.

## ADR-003: Shared database in development

### Context

Microservices usually use the database-per-service pattern. In development, however, this creates
overhead: several databases, complex setup and higher resource consumption.

### Decision

In development mode, all services use a single PostgreSQL instance with logical separation by
schema/prefixes. In production, services may use separate databases.

### Rationale

- **Simpler development** — one docker-compose and one connection pool.
- **Efficient resource usage** — one PostgreSQL instance instead of a database per service.
- **Simple joins** — debugging in development becomes easier.
- **Production flexibility** — databases can be split later if needed.

### Consequences

- Service boundaries must be respected (joins across services are not allowed in code).
- Data isolation is enforced by code, not by infrastructure.
- Changes to shared schemas require coordinated migrations.

## ADR-004: DBOS for durable workflows

### Context

The platform has long-running operations: installing Apps, delivering events and notifications,
uploading and cleaning up files, cascading deletion of organizations. They must complete after
failures, handle errors correctly and remain observable.

### Decision

Use the DBOS SDK for durable workflow execution.

### Rationale

- **Exactly-once execution** — each step runs exactly once even after a restart.
- **Automatic recovery** — after a failure, the workflow resumes from the last checkpoint.
- **Native PostgreSQL integration** — no additional infrastructure is needed (unlike Temporal and
  Conductor).
- **Type safety** — TypeScript integration with full type checking.

### Usage examples

- **App installation** — manifest validation → run the App install workflow → assign capabilities →
  record the installation status.
- **Notification delivery** — select providers → call the App provider → retry with backoff → record
  the delivery result.
- **Event delivery** — pick up accumulated events → call handlers → track attempts.

### Consequences

- DBOS tables in PostgreSQL (workflow state).
- Workflow steps must be designed to be idempotent.
- The concepts of durable execution need to be learned.

## ADR-006: Mutable service state with an immutable audit log

**Status:** Accepted.

Number ADR-005 (the rejected event sourcing) has been retired; number ADR-006 is kept for existing
references.

### Context

Platform services must support regular transactional reads and writes, idempotent command retries, a
complete audit log and reliable integration delivery. Rebuilding an aggregate from an event stream
would add the complexity of event sourcing without a product need. The normalized PostgreSQL state
must remain directly queryable and authoritative.

### Decision

Services are primarily state-oriented. The normalized rows of the aggregate and child tables are the
canonical source of truth. CAS and optimistic locking are not allowed: a service does not expose or
compare an expected version, revision, timestamp, ETag or hash tokens.

An applied atomic group is the unit of history. An owner saves the group identity, positions,
application sequence and timestamp with the command result. One transaction changing two roles
produces one organization fact with two targets. Multiple independent commits produce separate
facts. Events accepts private delivery obligations atomically with any related integration event.
Only Audit consumes these facts. It confirms after storing the normalized fact and targets, or after
matching an identical replay. Events retains unconfirmed facts across transport cleanup. IAM records
an operator change with its DBOS checkpoint. A child workflow sends the saved group to Events. Audit
stores instance facts in `platform_audit_entries` with a default 400-day retention period. An
explicitly visible linked change can also create a redacted tenant summary in the same transaction.
An organization fact has no project. Targets support lookup and confer no read permissions.

Pre-workflow denials and privileged disclosures have no committed mutation group. The dedicated
`audit.recordPlatformAction` command records only allowlisted actions from their service caller. A
disclosure waits for a matching receipt. A failed denial write leaves access denied. Neither
operation publishes an event or adds a tenant entry.

The canonical state change and the idempotency result are committed in a single DBOS transactional
step. External delivery runs only in subsequent idempotent DBOS workflow steps after that
transaction is committed. A local outbox queue or table is not allowed.

### Consequences

- Reads use the current normalized state directly; replaying events is not required.
- The audit history is append-only, scope-bound, unambiguously ordered and linked to the
  command/idempotency identifier that created it.
- The audit payload may contain before/after values or a versioned description of the change, but
  does not have to be sufficient to rebuild the aggregate.
- A workflow cannot publish an integration event before the transactional step for state and
  idempotency is committed.
- Append-only and tenant constraints are enforced in PostgreSQL.

## See also

- [[specs/docs/architecture/overview]] — Top-level architecture
- [[specs/docs/architecture/request-flow]] — How the decisions affect request handling
- [[specs/docs/patterns/no-cas]] — Project-wide ban on CAS and optimistic locking
- [[specs/docs/patterns/script]] — Script pattern (bounded context operations)
