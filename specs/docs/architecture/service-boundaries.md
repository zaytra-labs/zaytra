---
tags:
  - architecture
  - bounded-context
related:
  - specs/docs/architecture/overview
  - specs/docs/adrs/decisions
---

# Service boundaries

Each service owns its own bounded context, GraphQL schema, business rules, and persistence model. A
shared PostgreSQL in development does not permit direct cross-service joins or writes to other
services' tables.

## Domain ownership

| Service          | Responsibility                                     |
| ---------------- | -------------------------------------------------- |
| apps             | Application installation, configuration, runtime   |
| audit            | Change history and audit log                       |
| bootstrap        | Runtime composition and entry point                |
| events           | Event storage and delivery                         |
| iam              | Identity, organizations, members, roles and access |
| media            | Files, buckets, CDN and media assets               |
| notifications    | Notification definitions, templates and delivery   |
| project          | Projects, their settings and locales               |
| workflow-control | DBOS workflows control plane                       |

## Localization

Project languages and `default_locale` belong to `project`.

## Cross-service interaction

- Synchronous requests use the Service Broker or federation.
- Durable commands and side effects use DBOS workflows.
- Each service validates tenant context at its boundary.
- Integration contracts must have stable types, error codes, and idempotency semantics.
