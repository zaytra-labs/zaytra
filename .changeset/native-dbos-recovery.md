---
"zaytra": minor
"@zaytra/cli": minor
---

Zaytra now uses the official DBOS SDK and Drizzle adapter 5.9.0. The runtime recovers
interrupted workflows on executor restart. Operator inspection remains available.

### Breaking changes

The built-in Conductor server, queue pause and wake APIs, batch polling settings and
release-on-start deduplication option have been removed. Other live replicas do not
automatically take over work assigned to an absent executor.

### Upgrade notes

Use a fresh workflow database. Give each concurrent runtime replica a distinct, stable
`global.instance` or `ZAYTRA_EXECUTOR_SLOT`. Restart each interrupted slot with the same
application version to recover its work. Swarm uses the replica slot automatically.
Remove Conductor port and control plane settings. Keep the workflow admission secret.
Allow direct database connections for executors even when clients use a transaction pooler.
