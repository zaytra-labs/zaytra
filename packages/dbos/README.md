# DBOS Transact in the Zaytra monorepo

This directory contains a modified copy of [DBOS Transact](https://github.com/dbos-inc/dbos-transact-ts)
under the MIT license (`LICENSE`, copyright DBOS, Inc.). The code is not maintained by DBOS, Inc. and is not
synchronized with upstream automatically.

| Package                        | Directory             | Purpose                                            |
| ------------------------------ | --------------------- | -------------------------------------------------- |
| `@dbos-inc/dbos-sdk`           | `sdk/`                | durable workflows SDK, CLI and system database     |
| `@dbos-inc/otel`               | `otel/`               | OpenTelemetry dependencies for the SDK             |
| `@dbos-inc/drizzle-datasource` | `drizzle-datasource/` | transactional steps on Drizzle                     |
| `@dbos-inc/knex-datasource`    | `knex-datasource/`    | used only by SDK tests                             |

The packages are built by `yarn build:dbos` and embedded into `dist/` of the `zaytra` package (subpath
`zaytra/dbos`) together with `LICENSE` and `upstream.json` (`dist/dbos/source.json`). `upstream.json`
describes the origin of the code (upstream base and transfer point), not the build commit: after the transfer
the code changes in the monorepo, and the exact version of the embedded DBOS is the `zaytra` package version.

## Origin

`upstream.json` records the upstream base (`v5.0` + 5 commits) and the commit of the fork
`zaytra-labs/dbos-transact-ts-fork` from which the code was transferred. The change history before the transfer
is kept in that fork. Differences from upstream: batch dequeue, queue pause and wake, readiness and
activity checks of queues only for the selected queues, replacement of the `attributes` GIN index and
lookup of the dedup holder before insert, `releaseDeduplicationOnStart`, workflow history cleanup
(`src/history_retention.ts`), a separate LISTEN connection, reading queue metadata on signal,
`failIfMissing` in `getResult`, `postgres-datasource` removed.

## System database migrations

`dbos.dbos_migrations` holds exactly the upstream migration list (`allMigrations` in
`sdk/src/sysdb_migrations/internal/migrations.ts`): its indices are the upstream indices, and every
DBOS SDK defines the same migration at the same index from 100 on. The fork never adds a migration
to that list. Its own schema changes (queue pause, the history retention state, triggers and
indexes, the dropped `attributes` GIN index) are in `forkMigrations`, numbered from 1 and versioned
in `dbos.zaytra_dbos_migrations`; they run after the upstream list and every statement in them is
idempotent. An upstream migration ported from a later DBOS release is appended to `allMigrations`
at its upstream index.

## Upstream

Upstream fixes are ported manually, one commit at a time. Starting with `v5.3`, upstream moved the Conductor
client into the proprietary package `@dbos-inc/dbos-enterprise`; Workflow Control uses the
MIT client from `sdk/src/conductor/`, so a full merge with upstream is not performed.

## Tests

`yarn workspace @dbos-inc/dbos-sdk test:unit` runs the SDK tests on PostgreSQL
(`postgresql://postgres:dbos@localhost:5432`, variables `PGPASSWORD`, `DBOS_TEST_DB_URL`).
