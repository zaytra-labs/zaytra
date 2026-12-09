---
tags: [pattern, cache, dbos]
related:
  - specs/docs/adrs/cache-tag-versions
  - specs/docs/architecture/transactional-outbox
  - specs/docs/packages/workflow-runtime/transactional-steps
  - specs/docs/patterns/dataloader
  - specs/docs/patterns/repository
---

# Multi-level caching

## Scope of application

`@zaytra/cache` combines three levels: request-scoped L0, a memory-bounded per-process L1, and
Upstash Redis L2. The data source is PostgreSQL. Tag versions are stored in the same business data
database (`cache.tag_versions`), and Upstash stores only L2 values. Scenarios the package is
designed for:

- the project's project, user, session, and IAM permissions, the gateway admin context
  (application-auth is not included);
- project reference reads (project profile, organization projects page);
- App installation context (`apps.installation.context`, `apps.installation.byProjectApp`).

By default, `cache.mode = off`. Enabling reads requires a separate acceptance. Tag versions are
written in edit transactions in all modes.

## Observed versions

Each request works in its own `CacheSession`. A complete entry contains the value, dependencies `d`,
an absolute expiry `u`, and a `complete` flag; an incomplete entry additionally has the first reason
for incompleteness `r`. Before an entry is served, its expiry (with a `clock_skew_ms` margin) and
tag versions are checked. Moving an entry between levels does not extend its expiry.

**Tag versions in Postgres.** A tag version is a `cache.tag_versions(tag, version bigint)` row and
is monotonic: each bump takes the next value of the `cache.tag_version_seq` sequence. A missing row
is version `"0"`; a read writes nothing. In envelopes and L2 entries, versions remain strings. Rows
are not deleted one by one: a tag that went back to `0` would make an old entry valid again. The
table is cleared only as a whole, by an epoch change (below). The decision and its rationale:
[[specs/docs/adrs/cache-tag-versions]] (ADR-022).

A tag version is taken from the request snapshot, otherwise from the process lease (`VersionLease`),
otherwise from the database. `PostgresVersionStore` merges tags requested during one event loop turn
into a single `SELECT`; concurrent reads of the same tag wait for one query. The version pool is
per-process (`cache.versions.pool_max`, 1 by default), and the read timeout including waiting for a
connection is `request_timeout_ms` (150 ms). An error or timeout is a miss: the value is computed
and not written to the cache. The database response goes into both the snapshot and the lease.

**The `LISTEN/NOTIFY` channel.** Each process with a `Cache` holds one session connection that
listens on the `cache_tag_changes` channel (`PostgresVersionChannel`, `listenToPostgresChannel` from
`@zaytra/cache`) and reads the `cache.tag_changes` log:

- after every successful `LISTEN`, including after a reconnect (`onListening`), to catch up on what
  was missed;
- on notification; notifications that arrive during a read produce one repeat read;
- on a tick every `cache.versions.tick_ms` (15 s), as insurance against a lost signal; the main
  delivery of edits is notifications, so the tick is infrequent and costs almost nothing without
  edits.

Reads go through the same connection with the `cache.versions.read_timeout_ms` (2 s) timeout; a
timeout or error closes the connection, and it reconnects. This way a silent drop is detected within
~17 s. The notification payload is empty: the signal only wakes the process, and the data is in the
log. The listener connection does not open transactions. `LISTEN` requires a direct database
endpoint, not a pooler in transaction mode.

Each log row is read once. A process's position is the largest `id` read and the list of
transactions that were in progress in the previous read's snapshot
(`pg_snapshot_xip(pg_current_snapshot())`; none of them is older than the `xmin` horizon). A read
takes rows with `id > last_read OR xid = ANY(in_progress)`, after which the list becomes the
in-progress transactions of the current snapshot. The `id` is assigned at bump time before commit,
so a row with a smaller `id` may become visible later than a row with a larger one; it belongs to a
transaction from the list and is not lost. A long-running write transaction in the cluster does not
force re-reading rows that have already been read. A read that returned
`cache.versions.window_max_rows` (2000) rows immediately continues with the next part, and the
channel is `degraded` during that time. Channel idleness longer than `cache.versions.reset_after_ms`
(60 s) clears the lease, and the position becomes the current snapshot.

**Lease.** A version enters the lease only through a database read. A log row raises the version of
a tag that is already in the lease or in the in-flight reads table to the highest one; rows for
other tags are discarded. A read registers its tags before the `SELECT`, and its response is put
into the lease as the highest of the versions from the response, the log during the read, and the
current entry: a response started before an edit does not lower the version. Clearing the lease
increments the generation; a read response from a previous generation is not put into the lease.

| Channel state | Condition                                                                           | Version lifetime in the lease                                  |
| ------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `alive`       | `LISTEN` is active, the last successful log read is no older than `alive_ms` (32 s) | `alive_max_age_ms` (60 s) from the database read, ±10 % jitter |
| `degraded`    | The log window exceeds the limit                                                    | `dead_lease_ms` (5 s) from the database read                   |
| `dead`        | Otherwise                                                                           | Same, 5 s                                                      |

The age limit in `alive` is insurance against a defect, not a freshness mechanism: raising a version
via the log does not extend it. If a database read after an entry expired in `alive` returned a
version greater than the recorded one, and the log did not bring it within `tick_ms` + 1 s,
`cache_versions_lease_drift_total` increases. The lease size is limited by `version_lease_max_tags`
(50,000, LRU); an eviction costs one database read. Age is measured by the process's monotonic
clock.

**Visibility of a change.** The editing process gets the new versions from the bump statement's
`RETURNING` and after commit raises its lease with them (`Cache.applyOwn`), so it sees the edit
without delay. The L1 freshness bound for other processes:

| Case                                      | Bound                                                               |
| ----------------------------------------- | ------------------------------------------------------------------- |
| Channel alive                             | `NOTIFY` delivery and log read, single to tens of milliseconds      |
| Signal lost while the connection is alive | Until the tick, 15 s                                                |
| Explicit disconnect                       | 5 s of lease; after reconnecting, reading on from the cursor        |
| Silent drop                               | Up to ~17 s to detect (tick and timeout), then as a disconnect      |
| Long write transaction                    | Does not affect latency; the log window grows                       |
| Window above the limit                    | 5 s                                                                 |
| Defect in log delivery to the lease       | Up to 60 s (`alive_max_age_ms`), `cache_versions_lease_drift_total` |

Read-your-writes by another process is not guaranteed.

**Upstash failure.** Only the L2 value store has a breaker: an unavailable Upstash turns off L2,
while L1, the lease, and invalidation keep working. An unavailable database is a miss without a
write.

**Database epoch.** `cache.epoch` is a single row with a random `uuid`. The L2 namespace is
`c:{cache.namespace}:{epoch}:…`: a process reads the epoch at startup, before the first L2 access,
and with every log read. An epoch different from the known one means a recreated or restored
database: the process clears L1 and the lease, sets the log position to the current snapshot, and
switches to the new epoch's L2 namespace. The epoch change procedure is in
`deploy/PREREQUISITES.md`.

After `CacheSession.afterWrite`, a request does not use the lease and sees its own edit. A query for
which the lease bound is unacceptable declares `versionLease: false`: its tag versions are read from
the database for every session.

A `localOnly` query without tags accesses neither the database nor Redis and works as a process TTL
cache, including with `mode: off`. An edit of such an entry becomes visible only after its TTL
expires. Canonical access and project-context requirements are not relaxed; compliance with them
remains a condition for enabling the cache.

## Query definition

`defineCachedQuery` sets the query fields:

| Field                        | Purpose                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| `service`, `name`, `version` | Owner and name of the query; part of the key. `service` defines the allowed tag prefix  |
| `scope`                      | `global`, `organization`, or `project`                                                  |
| `vary`                       | `locale`, `user` from `CacheSession.context`                                            |
| `tags(scope, args)`          | Tags computed from arguments before the read                                            |
| `ttlSeconds`                 | Entry lifetime, `default_ttl_seconds` (600) by default                                  |
| `cacheNull`                  | Whether to store `null`                                                                 |
| `l1`                         | L1 budget for this query in bytes (8 MB by default)                                     |
| `localOnly`                  | Process L1 only, without a copy in Redis                                                |
| `versionLease`               | Take tag versions from the lease (`true` by default)                                    |
| `afterLoadMismatch`          | `reload` (default) or `return`: what to do when versions diverge after loading          |
| `l2Admission`                | `always` (default) or `second-read`: when an entry goes into Redis                      |
| `workflowRead`               | `live` (default) or `cached`: a reference read uses the cache inside a workflow as well |

Arguments contain all parameters that affect the result. The verified tenant, locale, and user are
set in `CacheSession.context`. For a non-public scope, a missing required value is an error
(`CACHE_SCOPE_REQUIRED`, `CACHE_VARY_REQUIRED`). The key contains the build namespace
(`ZAYTRA_COMMIT`) and a hash of the canonical arguments. Tokens and secrets in keys are not allowed:
the gateway uses the token's SHA-256.

**Tag ownership by prefix.** `tags()` of a definition with `service: X` returns only tags with the
`X:` prefix. The prefix is checked on every call. In tests (`NODE_ENV=test` or `CACHE_STRICT=1`), a
foreign tag throws `CACHE_FOREIGN_TAG:{service}:{tag}`. In other modes, the read goes to the source
bypassing the cache (reason `tags`), and the `cache_foreign_tag_total` metric increases. Foreign
tags enter the scope only from a broker call envelope; such tags are not checked.

**Tags before the read.** Declared tags are captured before the data is read. `cache.depend(tag)` is
called before reading the data it protects: the version is read at the moment of the call. Deriving
a tag from the load result is not allowed. `cache.expireAt(timestamp)` limits the lifetime. A parent
inherits the dependencies and the minimum lifetime of nested reads. Different versions of the same
tag mean a conflict and incompleteness.

**Divergence after loading.** After loading, the entry's versions are compared with the session's
versions. Versions may diverge if the source already sees a new version and the process does not yet
(or vice versa).

- `afterLoadMismatch: "reload"` loads the value again bypassing the cache, and the parent becomes
  incomplete (`load-mismatch`).
- `afterLoadMismatch: "return"` returns the loaded value, stores it in neither L1 nor L2, and
  re-reads the versions of the diverging tags from the database in the background. The parent
  becomes incomplete (`load-mismatch`), and `cache_load_mismatch_total` increases.

**L2 admission.** With `l2Admission: "second-read"`, a loaded entry is first stored only in the
process L1. It is written to Redis on its first hit. A key requested only once does not get into
Redis.

**Dependency limit.** The only ceiling is the `MAX_CACHE_DEPS = 256` constant of the `@zaytra/cache`
package. It is used by the configuration schema (`max_deps`, default 256; a larger value is
truncated to the constant), envelope parsing (an envelope with more pairs is rejected as
`CACHE_INVALID_ENVELOPE`), and `DependencyScope`. Exceeding the limit does not truncate the list but
marks the scope as incomplete with the reason `too-many-deps`.

**Queries are not nested in each other.** DataLoader runs a batch in the async context of the first
caller. If query A, while loading, waits for a batch started by query B, the batch's dependencies go
to B's scope, and A's entry is stored with an incomplete tag list. Therefore cached queries live at
the loader level and do not call other cached queries, and `prime` between loaders of different
volatility classes is not allowed. `Cache.get` or `getMany` called while another query's scope is
active throws `CACHE_NESTED_QUERY:{service}:{name}` in tests. In other modes it marks the parent
scope as incomplete (`nested-query`) and increments `cache_nested_query_total`.

**Batch read.** `getMany(def, args, loadMany)` sends the misses of one tick in a single
`loadMany(missing, runFor)` call:

- dependencies collected inside `loadMany` outside `runFor` (broker envelopes) go to all keys of the
  batch;
- dependencies collected inside `runFor(indices, fn)` go only to the `indices` keys;
- an `Error` in place of a value rejects only its own key. Such a key is not stored, and the
  caller's scope becomes incomplete (`load-error`);
- an exception from `loadMany` rejects the whole batch; a response of a different length is a
  `CACHE_BATCH_LENGTH` error;
- `getManySettled` returns a key's error in its place, as DataLoader's batch function requires.

**Read wave.** `ReadWave` merges the misses of several groups of the same read stage:
`getMany(def, args, loadMany, { wave })`, `getManySettled(…, scopes, wave)`, and the `{ wave }`
option of the `createCachedLoader` loader. A group's miss batch waits until no reads that look into
the cache remain in the wave, and is started in the same tick as the other groups' batches. A wave
does not change the reads: each group has its own key, its own tags before the read, and its own
batch scope. A wave is created per request or per action call and is not shared between requests.

**Explicit incompleteness.** The `uncached(reason)` function marks the current scope as incomplete.
A response built in it is not stored, and the reason goes into the envelope's `r` field. The
`getCache().uncached(def, reason, load)` method performs a single source read with the same mark.

Repository read methods are cached with the `@Cacheable(query, key)` decorator. The method's last
parameter is `CacheableOptions`; its position right after the key arguments is checked when the
class is loaded. By default (`cache: "default"`), the read uses the cache. `cache: "no-store"` reads
the source and does not write the cache; inside a parent's fill, such a read first captures the
versions of the declared tags and limits the parent's lifetime by its own TTL and `expireAt` calls.
A `null` result with `cacheNull: false` makes the parent incomplete. A direct `getCache().get` is
not used in repositories.

**Live reads.** A read goes to the source regardless of the call mode in two cases:

- inside a DBOS workflow (reason `workflow`), unless the definition declared
  `workflowRead: "cached"`;
- inside a `Cache.noStore(fn)` scope (reason `no-store`).

The `InvalidationScope` tag store is open in any `TransactionManager` transaction, but by itself it
does not make reads live: a transaction of another manager does not affect a read.

These conditions apply to nested calls. In a broker call to another runtime, the reason is passed in
the `cache` context field (`no-store` or `workflow`); the receiver runs the action inside
`Cache.noStore` or `Cache.workflowReads` and applies the same rule. Inside `Cache.noStore`, the
reason remains `no-store` for a nested workflow as well.

**Reference reads in workflows.** A query's owner declares `workflowRead: "cached"` for data that a
workflow reads at every step but that changes rarely: project by id (`project.project.byId`) and the
App installation context (`apps.installation.context`, `apps.installation.byProjectApp`). Such a
read in a workflow follows the usual rules: tags, lifetime, version lease. Freshness is the same as
for a read outside a workflow: an edit by the own process is visible immediately (`applyOwn`), and
an edit by another process after a signal or a log tick. A read for which this is not enough passes
`cache: "no-store"` (this is how the installation context of an App lifecycle operation is read) or
declares `versionLease: false`. An own transaction, `Cache.noStore`, and `CACHE_FORCE_NO_STORE` make
a reference read live, like any other. All other reads in a workflow go to the source.

A reference read in a workflow is performed inside a step: DBOS stores the step result, and a retry
after recovery does not re-read the cache. A read in the workflow body outside a step is as
nondeterministic as a live source read. The loader of a reference read does not call `depend` or
live nested reads: in a workflow they make the entry incomplete, and it is not stored.

`@Cacheable` recognizes a read through the manager of a transaction that is open in the same
repository by `this.txManager.isInTransaction()` (reason `transaction`). Such a read sees
uncommitted writes, so the cache is neither read nor written, and the parent becomes incomplete.
Read scripts that must use the cache are marked `static readonly readOnly = true`; otherwise the
Kernel runs them in a transaction.

In `off` mode or when Redis fails, the read also goes to the source, and the parent becomes
incomplete. An incomplete result is not stored in L1/L2 and is not shared between requests. In L0 it
is acceptable only until the absolute expiry and within the same generation. Authorization errors
and IAM `null` are not stored between requests.

Single-flight merges fills with the same keys and declared versions. Each waiter checks dynamic
dependencies itself. An incomplete result of someone else's fill triggers its own load. Conflicting
results are not memoized. `createCachedLoader` retains control over L0 lifetime and generations.

## Writing tags

Tag versions change in the edit transaction, and the `cache.tag_changes` change log replaces the
former delivery of tags to Redis by a child workflow. The decision and its rationale:
[[specs/docs/adrs/cache-tag-versions]] (ADR-022).

**Writing.** A writer calls `InvalidationScope.touch(...tags)` or declares `@Invalidates(fn)` inside
any `TransactionManager` transaction: `run`, `@Transactional`, `@TransactionalStep` (via
`runWithExistingTransaction`). Outside a transaction, `CACHE_INVALIDATION_OUTSIDE_TRANSACTION` is
raised, regardless of the cache mode. A manager created via
`TransactionManager.forService(service, db)` accepts only tags of its own service; a foreign tag
raises `CACHE_FOREIGN_TAG:{service}:{tag}`.

Tags accumulate in the outer transaction's store. A nested `run` of the same manager writes into it,
and a transaction of another manager opens its own. After the outer transaction body and before
commit, the manager executes, in a single statement of the log writer (`drizzleTagChangeWriter`, the
`tagChanges` option):

- a version bump over the sorted unique tags:
  `INSERT INTO cache.tag_versions … ON CONFLICT (tag) DO UPDATE SET version = nextval(…)`;
- a `cache.tag_changes(xid, tags, versions, created_at)` log row, where `created_at` is the
  `clock_timestamp()` at the moment of the bump.

The location is the same in both paths:

- in `run`, inside the `db.transaction` callback, after `fn`;
- in `runWithExistingTransaction`, after `fn`, together with the DBOS checkpoint in
  `dbos.transaction_completion`, so a step retry does not duplicate the row.

Tag row locks are held from the bump until commit; tags are sorted, so there are no wait cycles.
`DO UPDATE SET` is evaluated after the row lock is acquired, so a tag's versions follow commit
order. The edit transaction does not contain `NOTIFY`: a transaction with `NOTIFY` waits before
commit for a cluster-wide lock on the notification queue.

**After commit.** There is no delivery: the log is the source of truth. The manager (for DBOS, the
`@TransactionalStep` decorator) calls `TagChanges.committed`: versions from `RETURNING` raise the
lease of its own process (`Cache.applyOwn` with the lease generation remembered before the bump),
then `Cache.signal()`. `CacheNotifier` coalesces signals over `cache.versions.notify_coalesce_ms`
(10 ms) and sends one `SELECT pg_notify('cache_tag_changes', '')` in a separate transaction through
the version pool. A rollback writes and sends nothing. A signal error is counted in
`cache_versions_notify_total{result}` and is not retried: the other processes' tick picks up the
edit. There is no waiting for Redis after commit, and `Cache.invalidate` has been removed.

A writer needs nothing but `touch`. A write that bypasses the transaction manager (its own
`BEGIN`/`COMMIT`, a write directly through the pool) cannot write tags. If it changes cached data,
it is moved to the manager. The bump and the log row are written in any `cache.mode`.

**Schema.** The `cache` schema is created by `zaytra db migrate` on each business data database of
the units before their migrations (`CACHE_SCHEMA_SQL` from `@zaytra/cache/schema`, idempotent).

**Log retention.** A process with the `scheduler` role deletes rows older than
`cache.versions.retention_seconds` (900 s) once a minute. Deletion runs in batches of 5000 rows,
each a separate short transaction: a single large `DELETE` would hold the `xmin` horizon. The same
pass writes `cache_tag_versions_rows`, `cache_tag_changes_rows`,
`cache_versions_horizon_age_seconds`, and `cache_pg_notification_queue_usage`.

A saga's compensating transaction is also a `@TransactionalStep`, so it writes its own row with its
own tags.

**Transactions without tags.** When `cache.mode` is not `off`, the manager counts write transactions
(`txid_current_if_assigned()` is not empty) that finished without a single tag:
`cache_write_without_tags_total{service, source}`. Here `source` is the operation name of the
current execution, or `transaction` or `transactional-step` without one. This is a diagnostic, not
an error: a write to a table that nobody caches does not require tags. The counter sees only Drizzle
transactions through the manager; writes that bypass the manager are not counted.

`inTransactionalStep()` from `@zaytra/workflow-runtime` reports whether code is running in the body
of a `@TransactionalStep`. A script uses it to decide whether to rethrow an error so that DBOS rolls
back the step's transaction.

## Tag ownership

A tag has the form `{service}:{kind}:{id…}`. The prefix up to the first colon is the owning service.
Only the owner declares and writes tags: in `tags()` of its queries and in `touch` of its
transactions.

**A query that reproduces someone else's response.** The gateway admin context `admin.context`
(`@zaytra/request-context`) declares `service: "iam"` and the tags `iam:session:{sid}` and
`iam:user:{sub}`: the data belongs to IAM. The tags of such a query are still written only by IAM in
its own transactions.

Project writes `project:project:{id}` and `project:projectName:{name}`. A rename protects both the
old and the new name; the old name is extracted by a locked UPDATE subquery. Ownership repositories
call `touchProject`: reading the current name with FOR SHARE holds it until commit. Creating and
deleting a project additionally touch `project:organizationProjects:{orgId}`, the tag of the
organization projects page (`project.project.connection`); this tag is declared and read only by
project.

IAM writes `iam:user:{uid}`, `iam:session:{sid}`, `iam:org:{orgId}`. All changes to membership,
assignments, and policies touch the organization. The Enforcer is stored only in L1 and checks the
same tag. Session revocation is performed by a direct workflow. Password and email changes
(`PlatformCredentialRepository`) go through the IAM transaction manager and touch `iam:user:{uid}`
in the same transaction.

Allowed platform better-auth writes outside the manager: inserting a new session, extending
expiresAt, user/account/verification inserts during registration and verification. Null is not
cached, and extending the expiry does not make an old entry usable beyond the stored expiresAt. All
other platform writes require a writer through the manager; better-auth's mutating API and mounting
the platform auth.handler are not allowed.

Apps writes `apps:installation:{id}` and `apps:projectApp:{projectId}:{appCode}` when an
installation is created or changed and when its scopes are replaced or revoked (`touchInstallation`
reads the installation in the same transaction). The installation context (the installation and its
granted scopes as a single entry, without secrets) is read by `installation.context` (by id) and
`installation.byProjectApp`. Entries are only in the process L1 (`localOnly`, a budget of 32 MiB per
query): App configuration is not copied to Redis. The `APPS_INSTALLATION_CACHE_MODE` switch accepts
`off | on` (`on` by default) and does not raise the mode above the general `cache.mode`. App
lifecycle operations read the context from the database (`cache: "no-store"`).

## Cross-service composition and reset

The local/HTTP broker and the IAM admin context pass `{ result, cache: { d, u, complete, r } }`. The
called service's action runs in a collecting scope (`captureCacheEnvelope`). Coverage is declared by
cached queries and `depend` calls inside the action: SQL outside a cached query is not tracked, so a
scope without a single version is incomplete (reason `uncovered`). The consumer validates the
envelope and merges its dependencies into the current scope. A response without an envelope marks it
as incomplete (`missing-envelope`), and an incomplete envelope passes on its reason.

After receiving a write result, `CacheSession.afterWrite` increments the generation and clears the
snapshot, the memo, and the registered DataLoaders. A completed read from an old generation does not
populate the new L0. The gateway JWS signature is created anew for each request.

## Operations and acceptance

`cache.mode` accepts only `off` or `on`; any other value is a configuration validation error. There
is no mode that compares the cache with the source: tag correctness is confirmed by the `on`
acceptance. The L2 namespace changes together with `ZAYTRA_COMMIT` and the database epoch; tags are
shared.

Alerts are stored in `deploy/observability/cache-alerts.yml`:

| Alert                                      | Condition                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `ZaytraCacheRedisLatency` (warning)        | p95 of cache requests to Redis above 20 ms                                           |
| `ZaytraCacheVersionsChannelDown` (warning) | The versions channel is not `alive` on any process for longer than 30 s              |
| `ZaytraCacheVersionsLag` (warning)         | p99 of `cache_versions_lag_seconds` above 1 s over 5 minutes                         |
| `ZaytraCacheLeaseDrift` (warning)          | Any increase of `cache_versions_lease_drift_total`                                   |
| `ZaytraCacheVersionsPoolWait` (warning)    | p99 of version pool connection wait above 50 ms                                      |
| `ZaytraCacheJournalWindow` (warning)       | Log window above 1000 rows for longer than 5 minutes                                 |
| `ZaytraCacheWriteHorizon` (warning)        | Write horizon age above 60 s                                                         |
| `ZaytraPgNotifyQueue` (critical)           | Postgres notification queue usage above 1 %                                          |
| `ZaytraCacheBumpSlow` (warning)            | p99 of bump above 50 ms over 5 minutes                                               |
| `ZaytraCacheNotifyFailing` (warning)       | Signal error rate above 1 % or p99 of its duration above 50 ms                       |
| `ZaytraCacheTagVersionsRows` (warning)     | `cache.tag_versions` above 5,000,000 rows: time to plan an epoch change with cleanup |
| `ZaytraUpstashBudget` (warning)            | Projected monthly Upstash commands above 450 thousand                                |

Before enabling, runtime measurements of Upstash and Postgres, clock synchronization, and scenarios
for races, channel disconnects, and access revocation are required. Merging the code by itself does
not confirm these properties. Before switching a service to `on`, the per-service
`cache_write_without_tags_total` report is reviewed: each transaction without tags either does not
change cached data or has been given a tag.

## Inventory of additional writers

During registration, `UserSignUpScript` delegates granting the admin flag to `iam.userSetAdmin`;
better-auth inserts remain an exception. The fileDeleted/fileHardDeleted handlers delegate cleanup
of user.image/organization.logoId to `iam.fileReferencesCleanup`, and of brand references to
`project.fileReferencesCleanup`. These steps touch each affected owner.

`createApplication`, `deleteServiceLinkedApplication`, and `deleteServiceLinkedApplicationUser` work
with application-auth and service-linked tables; they are not writers of platform user/session,
membership, role, or casbin_rule and remain outside this scenario.

Metrics are exported with the common `zaytra_` prefix; alert definitions are stored in
`deploy/observability/cache-alerts.yml`. They are applied to the external Prometheus/Grafana during
operational enablement. Code and documentation changes do not mean that the alerts have already been
deployed or that stage acceptance has been completed.
