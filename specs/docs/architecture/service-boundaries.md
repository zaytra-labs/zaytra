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

| Service          | Responsibility                                      |
| ---------------- | --------------------------------------------------- |
| apps             | Application installation, configuration, runtime    |
| audit            | Change history and audit log                        |
| bootstrap        | Runtime composition and entry point                 |
| events           | Event storage and delivery                          |
| iam              | Identity, organizations, projects, roles and access |
| media            | Files, buckets, CDN and media assets                |
| notifications    | Notification definitions, templates and delivery    |
| operations | Instance policy and notices, profiles and entitlement delivery |
| workflow-control | Automatic DBOS recovery and read-only retained run inspection |

## Project ownership

IAM owns project identity, lifecycle and the link to an organization. It creates the initial
authorization domain in the same transaction. Project access is an organization membership plus the
relevant permissions. IAM requests a Media group before activation. A deletion request closes access and holds the
slot until purge. See [[specs/docs/architecture/tenant-lifecycle]]. Notifications resolves the display name
from IAM and chooses the template language independently.

## Cross-service interaction

- Synchronous requests use the Service Broker or federation.
- Durable commands and side effects use DBOS workflows.
- Each service validates tenant context at its boundary.
- Integration contracts must have stable types, error codes, and idempotency semantics.
