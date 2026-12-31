---
"zaytra": minor
"@zaytra/cli": minor
---

### Breaking changes

- The platform, CLI and newly generated projects require Node.js 22.x from 22.23.5, 24.x from
  24.11.0 or 26 and newer.
- The official DBOS SDK and Drizzle adapter 5.9.0 replace the embedded runtime. The Workflow Control
  service, Health and Runs pages in Ops, built-in Conductor server, queue pause and wake APIs, batch
  polling settings and release-on-start deduplication option have been removed. Other live replicas
  do not automatically take over work assigned to an absent executor.
- Service and App database results now preserve PostgreSQL microseconds as strings, including
  timestamp arrays and workflow transactions. GraphQL `DateTime` returns UTC with three fractional
  digits and requires an explicit offset on input. Resolvers returning a JavaScript `Date` fail
  validation. Date-only and local timestamp filters use `StringFilter`. Cursor keys retain
  microseconds.
- The platform reads IAM and App installation data directly and removes the tag-based cache, the
  `zaytra/cache` entry point, cache decorators and broker cache envelopes. The CLI no longer creates
  the cache schema.

### Security

The CLI uses Rspack's built-in Module Federation plugin and the Admin shell loads the runtime
directly. This removes the unused declaration plugin that pinned `ws` to 8.23.1. Existing project
modules keep the same manifest and shared library contract.

### Fixed

Media can recover an expired deletion after workflow history is removed. Every storage retry checks
the current claim. A file stays protected from restore while the storage outcome is uncertain. App
schedules retain their generation across database time zone changes.

### Upgrade notes

- Review the [upgrade guide](https://github.com/zaytra-labs/zaytra/blob/main/UPGRADING.md) before
  connecting to storage. Update Node.js in your project, build environment and runtime image. For
  the quickstart, use Node.js 24.x from 24.11.0 with npm 11.
- Drain pending workflows before stopping the old executors. Use a fresh workflow database. Give
  each concurrent runtime replica a distinct, stable `global.instance` or `ZAYTRA_EXECUTOR_SLOT`.
  Restart each interrupted slot with the same application version to recover its work. Swarm uses
  the replica slot automatically. Remove `workflow-control` from services and runtime assignments.
  Remove `workflows.workflow_control_database_pool_size`. Keep the workflow admission secret. Allow
  direct database connections for executors even when clients use a transaction pooler.
- Remove the `cache` section from project configuration and replace cached loaders with
  request-scoped DataLoaders. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for IAM
  rate limiting outside sandbox environments.
- Upgrade both packages together. Use the temporal builders and parameter helpers from
  `zaytra/drizzle`. Pass row types to `AppQueryClient.query` when using a host transaction. Update
  App row types to accept six fractional digits from the database. Run `npx zaytra codegen`,
  `npx zaytra build` and `npx zaytra schema build`, then regenerate clients and restart pagination.
  Apply `npx zaytra db migrate` before starting Media workers. Roll out the gateway, services, Apps
  and workers together. No timestamp backfill is required.
