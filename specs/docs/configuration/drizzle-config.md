---
tags:
  - architecture
  - configuration
  - database
related:
  - specs/docs/architecture/overview
  - specs/docs/configuration/bootstrap-config
  - specs/docs/configuration/build-config
  - specs/docs/patterns/repository
---

# Drizzle configuration

## Purpose

Services and Apps use Drizzle ORM for models and queries. All migrations are handwritten PostgreSQL
SQL executed via `node-pg-migrate`; `drizzle.config.ts`, Drizzle Kit generation and
`migrations/meta` journals are not used in services.

## PostgreSQL type serialization

`DatabaseModule` applies `businessPoolOptions` to both the main pool and the DBOS business
transaction pool. Dedicated and named service pools use the same local type parsers. PostgreSQL
connections start with UTC and ISO DateStyle. No global pg parsers are changed. Typed queries, raw
Drizzle results and direct pg queries use the same strings.

| Scalar OID | Array OID | PostgreSQL type | Non-null result               |
| ---------- | --------- | --------------- | ----------------------------- |
| 1082       | 1182      | `date`          | `2026-01-02`                  |
| 1114       | 1115      | `timestamp`     | `2026-01-02T03:04:05.123456`  |
| 1184       | 1185      | `timestamptz`   | `2026-01-02T03:04:05.123456Z` |

Use `calendarDateColumn`, `localDateTimeColumn` and `dateTimeColumn` from `@zaytra/drizzle-query`
for these types in platform models. Customer projects import the builders from `zaytra/drizzle`. For
validated raw bindings, explicit text projections and timezone handling, see
[[specs/docs/packages/drizzle-query/dates-and-times]].

### Migration layout

Migrations are placed in the domain that owns the tables:

```text
services/<service>/migrations/domains/
├── 0000_foundation/0000_foundation__schemas.sql
├── 0000_foundation/0001_foundation__types.sql
└── 0100_<domain>/0100_<domain>__<entity>.sql
```

Apps use the same layout in `apps/<app>/migrations/domains/`. The basename of each SQL file must be
unique within a service or App. The numeric prefix defines the overall order: schemas and types are
created before tables, and parent tables before the tables that reference them.

Drizzle models and SQL must describe the same schema. New changes are added as handwritten SQL
migrations in the directory of the corresponding domain.

The runner uses `domains/**/*.sql` with `useGlob: true`, `checkOrder: true` and
`singleTransaction: false`. Each migration runs in its own transaction. The journal is stored by
convention: `<service>.pgmigrations` (hyphens in the service name are replaced with `_`), and for an
App — `app_<code>.pgmigrations`. The journal location cannot be overridden. A service migrates into
its own database unless its `runtimeDeclaration.migrations.database` equals `"workflows"` (as for
`workflow-control`); Apps migrate into the database of the `apps` service.

IAM keeps projects in `iam.project` and its migration journal in `iam.pgmigrations`. Events keeps
its tables and sequence in `public` and its journal in `events.pgmigrations`. Media uses the `media`
schema for tables and the journal.

The build copies each unit's `migrations/` to `migrations/` in its build directory, preserving
`domains/**`. `yarn zaytra db migrate` takes the units with migrations from the manifests (first the
platform services and Apps, then the customer project units) and runs them through a single
`node-pg-migrate` runner. In a customer project, the command first rebuilds the units if
`project.json` is missing, does not contain a discovered unit, or migration files are newer than the
manifest. The connection string is taken from the service configuration, then from the default
shared database, then from `DATABASE_URL`; `.env` is read from the project root.

### Rule for tenant-safe aggregate key constraints

Every table that belongs to a project aggregate must contain a non-null `project_id`. Foreign keys
between entities of a project aggregate must include `project_id` on both sides of the constraint:

```sql
FOREIGN KEY (project_id, parent_id)
  REFERENCES parent_entities (project_id, id)
```

The referenced table must have a matching `UNIQUE (project_id, id)` constraint when
`(project_id, id)` is not its primary key. This makes a cross-project reference invalid at the
database level instead of relying only on repository filtering.

Aggregate roots must reference their owning project via `project_id` if the project table is
available in the same database boundary. Global, organization-scoped, and system entities that do
not belong to a project-scoped aggregate are exempt.

Stable entity identifiers may remain the primary key; `project_id` does not have to be part of a
primary key. Keep tenant-scoped indexes and business unique constraints in addition to these foreign
keys where query or domain invariants require them.

### UUID version rule

All UUID values stored in PostgreSQL must be UUIDv7. This applies to primary keys, foreign keys,
tenant/project identifiers, workflow entity IDs and any other database columns that have the UUID
type or are treated as UUIDs. Do not add UUIDv4 or random UUID generation for persisted database
identifiers.

## Applying migrations

Migrations run separately from service startup with the `zaytra migrate --service <name>` command.
The connection from the database section of [[specs/docs/configuration/bootstrap-config|zaytra.yml]]
is used.

## Why it matters

- tracks database schema changes over time;
- provides a reproducible database state across environments;
- separates schema definition (TypeScript) from migration execution (SQL);
- type serialization modes provide predictable data handling in JavaScript.

## Where it is used

**During development** — add handwritten SQL migrations together with model changes.

**During deployment** — apply pending migrations before the service starts.

**During the build** — migrations are copied to `migrations/` in the unit build directory by
convention ([[specs/docs/configuration/build-config]]).

## See also

- [[specs/docs/configuration/bootstrap-config]] — Service configuration
- [[specs/docs/configuration/build-config]] — Build assets configuration
- [[specs/docs/configuration/codegen-config]] — GraphQL type generation
- [[specs/docs/patterns/repository]] — Repository pattern with Drizzle models
- [[specs/docs/architecture/overview]] — Technology stack overview
