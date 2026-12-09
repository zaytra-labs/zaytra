---
tags:
  - architecture
  - index
related:
  - specs/docs/patterns/script
  - specs/docs/packages/graphql-resolver/index
  - specs/docs/patterns/repository
---

# Zaytra architecture

Architecture documentation for the modular enterprise platform Zaytra.

## Quick links

| Document                                         | Description                                                       |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| [[specs/docs/architecture/overview]]             | Introduction to the platform, system users, technology stack      |
| [[specs/docs/adrs/decisions]]                    | Architecture decision records (ADR)                               |
| [[specs/docs/architecture/request-flow]]         | Request processing, cross-service interaction                     |
| [[specs/docs/architecture/service-boundaries]]   | Service areas of responsibility and bounded contexts              |
| [[specs/docs/architecture/multi-tenancy]]        | Data isolation, project resolution                                |
| [[specs/docs/architecture/transactional-outbox]] | DBOS-based transactional outbox rules                             |
| [[specs/docs/architecture/configuration]]        | Centralized YAML configuration, environment variable substitution |
| [[specs/docs/architecture/scalability]]          | Scaling strategies, fault tolerance                               |

## Architecture overview

Zaytra is a **modular enterprise backend platform** built on:

- **microservices** — bounded contexts defined by the domain;
- **GraphQL Federation** — a single API over distributed services;
- **DBOS** — durable workflows for complex operations;
- **mutable domain state with immutable audit events** — the canonical service state remains
  available for direct queries, and every change is recorded for activity analysis and
  investigations.

## Documentation structure

### Where to start

1. **[[specs/docs/architecture/overview]]** — what Zaytra is, who uses it, the high-level diagram;
2. **[[specs/docs/adrs/decisions]]** — why microservices and federation were chosen, key ADRs.

### In-depth material

3. **[[specs/docs/architecture/request-flow]]** — how requests pass through the system;
4. **[[specs/docs/architecture/service-boundaries]]** — what each service owns and what it exposes;
5. **[[specs/docs/architecture/multi-tenancy]]** — how data isolation works;
6. **[[specs/docs/architecture/transactional-outbox]]** — durable delivery without service-owned
   outbox tables;
7. **[[specs/docs/architecture/configuration]]** — the centralized configuration system;
8. **[[specs/docs/architecture/scalability]]** — scaling and failure handling.

### Patterns

- [[specs/docs/patterns/script]] — encapsulating business logic;
- [[specs/docs/packages/graphql-resolver/index]] — structure and requirements for GraphQL resolvers;
- [[specs/docs/patterns/repository]] — data access layer;
- [[specs/docs/patterns/dataloader]] — preventing N+1 queries;
- [[specs/docs/patterns/federation]] — GraphQL Federation setup.

### Packages

- [[specs/docs/packages/service-runtime/index]] — the main shared library;
- [[specs/docs/packages/workflow-runtime/index]] — durable workflow execution;
- [[specs/docs/packages/drizzle-query/index]] — query builder utilities;
- [[specs/docs/packages/graphql-resolver/index]] — the type resolution system.
