---
title: "ADR-022: Tag versions and the cache change journal in Postgres"
status: accepted
related:
  - specs/docs/adrs/decisions
  - specs/docs/architecture/transactional-outbox
  - specs/docs/patterns/caching
  - specs/docs/packages/workflow-runtime/transactional-steps
---

# ADR-022: Tag versions and the cache change journal in Postgres

**Status:** Accepted. Carried over from the original platform repository together with the cache
core. The CDN level and the storefront gateway response cache, for which the decision was prepared
in the original repository, were not carried over to Zaytra. The journal integration tests on
PostgreSQL pass; acceptance on stage has not been performed.

## 1. Context

`@zaytra/cache` invalidates an entry by changing a tag version. In the previous design, versions
were stored in Upstash (`t:{tag}`, random values), and a transaction's tags were delivered to Redis
after commit by the child DBOS workflow `cache.deliverInvalidation`. The transaction envelope was
read from `dbos.transaction_completion`, and missed deliveries were found by a reconciler every 15
seconds. This implied that:

- tags could be written only inside `@TransactionalStep`; a regular `run` transaction was not
  suitable;
- a mutation commit waited for Redis: with Upstash unavailable, mutations hung, even with
  `cache.mode = off`;
- random versions cannot be ordered, so the response of a read started before an edit could return
  an old version into the process lease;
- L1 in other processes learned about an edit only when the version in the lease expired.

## 2. Decision

Tag versions are stored in the business database, in the `cache` schema, and their bump and a change
journal row are written in the edit transaction. Upstash stores only L2 values.

### 2.1 Schema

The schema is created by `zaytra db migrate` before unit migrations, on each separate business
database of the units (`databaseRef: service`). The DDL is exported as `CACHE_SCHEMA_SQL` from
`@zaytra/cache/schema`; every statement is idempotent, and running it again changes nothing.

```sql
CREATE SCHEMA IF NOT EXISTS cache;
CREATE SEQUENCE IF NOT EXISTS cache.tag_version_seq;
CREATE TABLE IF NOT EXISTS cache.tag_versions (tag text PRIMARY KEY, version bigint NOT NULL);
CREATE TABLE IF NOT EXISTS cache.epoch (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  value uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO cache.epoch DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS cache.tag_changes (
  id         bigserial   PRIMARY KEY,
  xid        xid8        NOT NULL DEFAULT pg_current_xact_id(),
  tags       text[]      NOT NULL,
  versions   bigint[]    NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
```

- The version is monotonic: each bump takes the next value of `cache.tag_version_seq`. A missing row
  is version `"0"`; a read writes nothing.
- Rows of `cache.tag_versions` are not deleted individually: a tag returning to `0` would make an
  old entry valid again. The table is only cleared as a whole, by changing the epoch (2.6).
- `created_at` is the bump time, not the transaction start time.
- The schema belongs to the platform, not to a service. The migration does not create roles or grant
  privileges.

### 2.2 Writing

- `InvalidationScope.touch(...tags)` and the `@Invalidates(fn)` decorator are allowed inside any
  `TransactionManager` transaction: `run`, `@Transactional`, `@TransactionalStep` (via
  `runWithExistingTransaction`). Outside a transaction they throw
  `CACHE_INVALIDATION_OUTSIDE_TRANSACTION`.
- A manager created via `TransactionManager.forService(service, db)` accepts only tags with the
  `{service}:` prefix; for a foreign tag, `touch` throws `CACHE_FOREIGN_TAG:{service}:{tag}`.
  Service repositories and the default `createServiceDatabase` manager are created this way.
- Tags accumulate in the storage of the outer transaction. A nested `run` of the same manager writes
  to this storage. A transaction of another manager opens its own storage and writes its own row.
- After the body of the outer transaction and before commit, the manager executes a single journal
  writer statement (`TagChangeWriter`, by default `drizzleTagChangeWriter` from
  `@zaytra/workflow-runtime`; the manager option `tagChanges`):

  ```sql
  WITH bumped AS (
    INSERT INTO cache.tag_versions (tag, version)
    SELECT t, nextval('cache.tag_version_seq') FROM unnest($1::text[]) AS t
    ON CONFLICT (tag) DO UPDATE SET version = nextval('cache.tag_version_seq')
    RETURNING tag, version
  ), change AS (
    INSERT INTO cache.tag_changes (tags, versions)
    SELECT array_agg(tag ORDER BY tag), array_agg(version ORDER BY tag) FROM bumped
    RETURNING id, tags, versions
  )
  SELECT id, tags, versions::text[] FROM change;
  ```

  - in `run` — inside the `db.transaction` callback, after `fn`;
  - in `runWithExistingTransaction` — after `fn`, before control returns to DBOS. The row is
    committed in the same transaction as the step checkpoint in `dbos.transaction_completion`, so a
    step retry does not duplicate it.

- Tags are unique and sorted, so bumps of different transactions take tag row locks in the same
  order; after the bump the transaction only commits. `DO UPDATE SET` is evaluated after the row
  lock is acquired, so tag versions follow commit order.
- The process lease generation is remembered before the bump.
- A transaction without tags does not execute the statement. The bump is written with any
  `cache.mode`.
- The edit transaction does not contain `NOTIFY`: a transaction with `NOTIFY` waits before commit
  for the cluster-wide notification queue lock, and edits with tags would commit one at a time
  across the whole database.

### 2.3 After commit

There is no delivery: the journal is the source of truth.

- `run` calls `TagChanges.committed(rows)` after commit. The DBOS path collects rows via
  `TagChanges.capture`/`record`, and `TagChanges.committed` is called by the `@TransactionalStep`
  decorator after the step commits.
- `TagChanges.committed` passes the versions from `RETURNING` into its own process lease
  (`Cache.applyOwn(versions, generation)`): the version is raised only for tags already present in
  the lease or in the in-flight reads table; edit versions from a previous generation are discarded.
  The edit is visible in this process immediately.
- Then `Cache.signal()`: `CacheNotifier` coalesces signals over `cache.versions.notify_coalesce_ms`
  (10 ms) and sends a single `SELECT pg_notify('cache_tag_changes', '')` in a separate transaction
  through the version pool. A signal error is not retried: the tick of other processes will pick up
  the edit.
- A rollback writes and sends nothing. `Cache.invalidate`, `cache.deliverInvalidation` and
  `cache.reconcileInvalidations` have been removed.

### 2.4 Reading and the channel

- `PostgresVersionStore` reads versions with one coalesced `SELECT` per event loop turn through its
  own pool (`cache.versions.pool_max`, 1 by default). The timeout, including waiting for a
  connection, is `request_timeout_ms`. An error is a miss without a write.
- `PostgresVersionChannel` holds one session connection with `LISTEN cache_tag_changes`
  (`listenToPostgresChannel` was moved from `@zaytra/service-runtime` to `@zaytra/cache`, with the
  `onListening(session)` callback) and reads the journal on every `LISTEN`, on notification and on
  the `cache.versions.tick_ms` tick (15 s). Each row is read once: the position is the highest `id`
  read plus the in-progress transactions of the previous snapshot (`pg_snapshot_xip`), and the read
  is `id > last read OR xid = ANY(in-progress)`. A row of a transaction committed out of `id` order
  is not lost, and a long transaction does not force the window to be re-read.
- `VersionLease` applies journal rows by the highest version to the tags of the lease and of
  in-flight reads. The lifetime of a version in the lease depends on the channel state: `alive` —
  `alive_max_age_ms` (60 s ±10 %) from the database read, `degraded` and `dead` — `dead_lease_ms` (5
  s). A discrepancy after entry expiry that the journal did not explain is counted in
  `cache_versions_lease_drift_total`.
- Composition root: `configureCache({ ...config, database })`, `startCache()`, `closeCache()`.
  `CacheModule.forRoot(cache, scheduler, db)` in `@zaytra/service-runtime` creates the version pool
  and the listener from the `DatabaseModule` business database connection
  (`cacheDatabaseConnection`); `LISTEN` requires a direct endpoint, not a pooler in transaction
  mode. The gateway admin-context plugin takes the connection from `PG*` of its own environment.

The L1 freshness bound for other processes: `NOTIFY` delivery (a few to tens of milliseconds) with a
live channel; up to 15 s if the signal is lost; 5 s of lease on a connection drop; up to ~17 s to
detect a silent disconnect; up to 60 s if journal delivery into the lease is defective. Details:
[[specs/docs/patterns/caching]], section "Observed versions".

### 2.5 Journal cleanup

A process with the `scheduler` role deletes rows older than `cache.versions.retention_seconds` (900
s) once a minute in batches of 5000 rows, each batch being a separate short transaction. The same
pass writes `cache_tag_versions_rows`, `cache_tag_changes_rows`,
`cache_versions_horizon_age_seconds` and `cache_pg_notification_queue_usage`.

### 2.6 Epoch

`cache.epoch` is a single row with a random `uuid`. Versions are monotonic only within one database
lifetime: after re-creation or restore from a backup, the numbers repeat. The epoch is part of the
L2 namespace (`c:{namespace}:{epoch}:…`), so L2 entries from a previous database lifetime are not
read. Each journal read returns the epoch; a process that sees a new epoch clears L1 and the lease,
sets the journal position to the current snapshot and switches to the new L2 namespace.

Changing the epoch is a single procedure for both database restore and cleanup of
`cache.tag_versions` (`deploy/PREREQUISITES.md`):

```sql
BEGIN;
TRUNCATE cache.tag_versions;  -- only for cleanup
UPDATE cache.epoch SET value = gen_random_uuid();
SELECT pg_notify('cache_tag_changes', '');
COMMIT;
```

The sequence is not reset: versions after cleanup are greater than all previous ones.

## 3. Rationale

- **One tag write path for any transaction.** `touch` works in `run`, `@Transactional` and
  `@TransactionalStep`; a writer does not need to become a workflow step to invalidate the cache.
- **The version changes atomically with the data.** There is no window of "edit committed, version
  still old".
- **Monotonic versions.** Merging by the highest version does not depend on order and repeats; the
  response of a read started before an edit does not lower the version.
- **The journal is the source of truth for the channel.** A row exists if and only if the edit is
  committed; `NOTIFY` only wakes a process, and a lost signal is caught up by the tick or
  `onListening`.
- **Redis takes no part in invalidation.** An unavailable Upstash disables only L2; an edit commit
  does not wait for Redis.

## 4. Alternatives considered

| Option                                           | Why not                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Delivery to Redis by a child workflow (previous) | Only `@TransactionalStep`; the mutation waits for Redis; random versions need rollback guards |
| Versions in Redis, Redis Stream channel          | The same delivery path; TCP to Upstash and a command budget per process                       |
| Polling the journal without `NOTIFY`             | The delay equals the interval; frequent polling produces idle queries                         |
| Only `NOTIFY` without a journal                  | The signal is lost on disconnect; nothing to catch up from after a disconnect                 |
| Redis pub/sub                                    | A message is lost if the subscriber is disconnected                                           |
| The events service                               | Delivers to one handler per service, not to every process                                     |

## 5. Scope of the replacement

Service tags do not change. What changes: the transaction manager (the `service` and `tagChanges`
options, the `TagChangeWriter` type), `@zaytra/cache` (`ValueStore` for Upstash, `VersionStore` for
Postgres, the channel, the lease), `CacheModule`, the configuration (`cache.versions.*`;
`l2_validation`, `shadow_sample_rate` and the `shadow` mode have been removed) and alerts.
`InvalidationDelivery` with the reconciler, `UpstashCacheStore` with versions in Redis,
`Cache.invalidate` and `InvalidationScope.open` have been removed.

Writes that bypass `TransactionManager` (their own `BEGIN`/`COMMIT`, writing directly through the
pool) cannot write tags: `touch` throws an error in them. If such a write changes cached data, it is
moved to the manager when the service is connected to the cache. The password and email change in
IAM (`PlatformCredentialRepository`) was moved this way.

## 6. Cost

A writing transaction with tags pays one bump statement before commit and a share of a `pg_notify`
transaction per coalescing window after commit. A transaction without tags pays nothing; with a
`cache.mode` other than `off`, it runs a diagnostic `SELECT txid_current_if_assigned()` for
`cache_write_without_tags_total`.

Each process with `Cache` adds two database connections (version pool 1, listener 1). Background
load: a journal read on the tick every 15 s per process (usually 0 rows) and cleanup once a minute
in one process.

## 7. Metrics and alerts

Metrics are exported with the `zaytra_` prefix. The main ones:

| Metric                                                                                          | What it shows                                    |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `cache_bump_duration_seconds`, `cache_bump_tags`, `cache_commit_duration_seconds`               | Bump in the edit transaction and its commit      |
| `cache_versions_notify_total{result}`, `cache_versions_notify_duration_seconds`                 | The signal after commit                          |
| `cache_versions_channel_state`, `cache_versions_reconnects_total`, `cache_versions_lag_seconds` | The channel and the lag of applying journal rows |
| `cache_versions_window_rows`, `cache_versions_horizon_age_seconds`                              | The journal window and long writing transactions |
| `cache_versions_lease_drift_total`                                                              | An edit missed by the journal or the lease       |
| `cache_tag_versions_rows`, `cache_tag_changes_rows`, `cache_pg_notification_queue_usage`        | Table growth and notification queue fill level   |
| `cache_write_without_tags_total{service, source}`                                               | Writing transactions without tags                |

The alerts in `deploy/observability/cache-alerts.yml` are listed in [[specs/docs/patterns/caching]],
section "Operations and acceptance". The delivery and reconciler alerts were removed together with
them.

## 8. Consequences

- **An edit commit does not wait for Redis.** Mutations complete with Upstash unavailable.
- **An Upstash failure does not delay invalidation.** Only L2 has a breaker; L1 and the lease keep
  working.
- **Database failure.** A version read is a miss without a write. A dead channel limits versions in
  the lease to 5 s.
- **An exception to the ban on own outbox tables.** The `cache.tag_changes` journal and its reading
  by processes contradict [[specs/docs/architecture/transactional-outbox]]. The exception is
  recorded in the prohibitions section of that document and does not extend to domain events or
  other kinds of delivery.
- **`LISTEN/NOTIFY` is allowed for the version channel.** The listener opens no transactions, the
  payload is empty, and the queue fill level is observed.
- **A database restore requires an epoch change** (2.6).
- **Every business database needs the `cache` schema.** Without it, a transaction with tags fails on
  the bump. The e2e database snapshot does not contain the schema yet; the snapshot is updated
  separately.
- **Writers outside the manager are visible separately.** A writing manager transaction without tags
  is counted in `cache_write_without_tags_total`. A write bypassing the manager is not counted
  there; such places are found by the inventory when a service is connected.

## 9. Related documents

- [[specs/docs/patterns/caching]] — the cache contract, tag writing and the channel.
- [[specs/docs/architecture/transactional-outbox]] — the general ban and the exception for the
  journal.
- [[specs/docs/packages/workflow-runtime/transactional-steps]] — the DBOS path.
