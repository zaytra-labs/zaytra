---
tags:
  - architecture
  - overview
related:
  - specs/docs/adrs/decisions
  - specs/docs/architecture/request-flow
  - specs/docs/architecture/service-boundaries
---

# Zaytra overview

## What is Zaytra?

Zaytra is a modular enterprise backend platform built on NestJS services, DBOS, and GraphQL
Federation. It provides a single Admin GraphQL API for managing organizations, projects, and their
resources. The platform supports multi-tenancy: one installation serves several organizations and
their projects. Services can run as a monolith or be distributed across separate runtimes.

## System users

### Admin panel

Organization administrators manage projects, users, roles, media, notifications, and installed
applications. The panel works with the Admin API (port 4001).

**Typical operations:**

- managing organizations, members, roles, and API keys;
- managing project settings and languages;
- managing files, buckets, and CDN;
- configuring notifications and installing Apps;
- viewing change history and workflow state.

### External systems

- **Apps** — external integrations, for example SMTP notification providers, connected through the
  App SDK;
- **Events** — delivery of platform events to handlers.

## Overall architecture

```
┌───────────────────────────────────────────────────────────────────┐
│                         Clients                                    │
│    ┌──────────────┐                        ┌──────────────┐       │
│    │  Admin App   │                        │   External   │       │
│    └──────┬───────┘                        └──────┬───────┘       │
└───────────┼───────────────────────────────────────┼───────────────┘
            │                                       │
            ▼                                       ▼
┌───────────────────────────────────────────────────────────────────┐
│                      GraphQL Gateway                               │
│                    ┌───────────────────┐                           │
│                    │  Admin Gateway    │                           │
│                    │     (4001)        │                           │
│                    └─────────┬─────────┘                           │
└──────────────────────────────┼────────────────────────────────────┘
                               │
                               ▼
┌───────────────────────────────────────────────────────────────────┐
│                        Services Layer                              │
│  ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌──────────────┐     │
│  │  IAM   │ │Project │ │ Media  │ │  Apps  │ │Notifications │ ... │
│  └────────┘ └────────┘ └────────┘ └────────┘ └──────────────┘     │
└───────────────────────────────────────────────────────────────────┘
               │
               ▼
┌───────────────────────────────────────────────────────────────────┐
│                        Data Layer                                  │
│    ┌───────────────┐    ┌───────────────┐    ┌───────────────┐   │
│    │  PostgreSQL   │    │     MinIO     │    │     Redis     │   │
│    └───────────────┘    └───────────────┘    └───────────────┘   │
└───────────────────────────────────────────────────────────────────┘
```

## Technology stack

| Layer              | Technology                                        |
| ------------------ | ------------------------------------------------- |
| **Framework**      | NestJS + Fastify                                  |
| **API**            | GraphQL Federation (Apollo Server + Hive Gateway) |
| **Database**       | PostgreSQL + Drizzle ORM                          |
| **Workflows**      | DBOS SDK (durable execution)                      |
| **Storage**        | MinIO (S3-compatible)                             |
| **Cache**          | Redis (Upstash), cache-manager + Keyv             |
| **Authentication** | better-auth                                       |
| **RBAC**           | Casbin                                            |
| **Validation**     | Zod                                               |
| **Logging**        | Pino                                              |
| **Data loading**   | DataLoader                                        |

## See also

- [[specs/docs/adrs/decisions]] — key architecture decisions;
- [[specs/docs/architecture/request-flow]] — request processing;
- [[specs/docs/architecture/service-boundaries]] — service boundaries;
- [[specs/docs/architecture/multi-tenancy]] — multi-tenancy and data isolation;
- [[specs/docs/architecture/scalability]] — scalability and fault tolerance.
