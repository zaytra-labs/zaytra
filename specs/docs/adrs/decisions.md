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

Every state-changing command publishes immutable events sufficient to track the actor, the change,
the time and the reason for the operation; Audit stores them in the change history log. These events
are historical facts for activity, investigations and integration delivery; this is not an event
sourcing stream, they do not replace the canonical state tables and are not used to rebuild the
aggregate.

The canonical state change and the idempotency result are committed in a single DBOS transactional
step. External delivery runs only in subsequent idempotent DBOS workflow steps after that
transaction is committed. A local outbox queue or table is not allowed.

### Consequences

- Reads use the current normalized state directly; replaying events is not required.
- The audit history is append-only, tenant-scoped, unambiguously ordered and linked to the
  command/idempotency identifier that created it.
- The audit payload may contain before/after values or a versioned description of the change, but
  does not have to be sufficient to rebuild the aggregate.
- A workflow cannot publish an integration event before the transactional step for state and
  idempotency is committed.
- Append-only and tenant constraints are enforced in PostgreSQL.

## ADR-022: Tag versions and the cache change journal in Postgres

**Status:** Accepted.

### Context

The previous design stored cache tag versions in Upstash and delivered a transaction's tags to Redis
after commit through a child DBOS workflow with a reconciler. Tags could be written only inside
`@TransactionalStep`, and a mutation commit waited for Redis even with the cache disabled.

### Decision

Tag versions are stored in the business database (`cache.tag_versions`, a monotonic version from
`cache.tag_version_seq`). `TransactionManager`, in both paths (`run` and
`runWithExistingTransaction`), bumps the versions and writes a `cache.tag_changes` journal row in a
single statement before commit; there is no delivery to Redis and no reconciliation. After commit,
the editing process raises its own version lease and sends an empty `pg_notify('cache_tag_changes')`
in a separate transaction; other processes read the journal via `LISTEN/NOTIFY` and on a tick. The
database epoch `cache.epoch` is part of the L2 namespace. The journal is an exception to the ban on
own outbox tables. Details: [[specs/docs/adrs/cache-tag-versions]].

## See also

- [[specs/docs/architecture/overview]] — Top-level architecture
- [[specs/docs/architecture/request-flow]] — How the decisions affect request handling
- [[specs/docs/patterns/no-cas]] — Project-wide ban on CAS and optimistic locking
- [[specs/docs/patterns/script]] — Script pattern (bounded context operations)
- [[specs/docs/adrs/cache-tag-versions]] — Tag versions and the cache change journal in Postgres
  (ADR-022)
