# Upgrading to 0.1.0-beta.10

For a new installation, follow the
[quickstart](README.md#quickstart). For an existing installation, start with the section for your
current version. Use npm 11 with Node.js 24.x from 24.11.0, 22.x from 22.23.5 or 26 and newer.

## From 0.1.0-beta.9 or beta.8

### Protect existing work

1. Stop accepting writes and scheduling work on the old deployment. Finish pending workflows using
   the old executors. Check external effects with the providers and record unfinished IDs before
   stopping the old workers. Back up the business and workflow databases together with the
   configuration, keys and image. Rehearse on isolated storage first.
2. Provision **fresh DBOS storage**. There is no conversion of the embedded SDK's workflow history,
   queue state or pending runs. If the beta used the business database for DBOS, set
   `DBOS_DATABASE_URL` to a new direct PostgreSQL 18 database before starting the new version. Keep
   the original databases intact. A new system database does not reset transaction checkpoints in
   the business database. Do not reuse workflow IDs across histories.
3. Review the [configuration template](packages/cli/templates/project/zaytra.yml). Keep
   `workflow-control: {}` in `services` and remove its old `ports.conductor` and `control_plane`
   settings. From `workflows`, remove `max_concurrent_queue_dispatches`, `queue_polling_batch_size`
   and `queue_polling_coalesce_ms`. Remove queue pause and wake calls and release-on-start
   deduplication. Keep the workflow admission secret.
4. Use the same `workflows.instance_id` across one deployment. Each concurrent replica of a runtime
   needs a distinct, stable `ZAYTRA_EXECUTOR_SLOT` or `global.instance`. Swarm supplies the slot.
   Use a direct connection for executors, even when clients have a pooler URL. See
   [executor recovery](deploy/framework/RECOVERY.md#interrupted-executors).

### Update project code

- Update `engines.node` to `^22.23.5 || ^24.11.0 || >=26.0.0` in the project manifest. Check the
  Node.js versions in the build environment and the runtime image before installing dependencies.
- Remove `cache` from configuration and replace `zaytra/cache`, cache decorators and broker cache
  envelopes with request-scoped loaders where appropriate. Keep `UPSTASH_REDIS_REST_URL` and
  `UPSTASH_REDIS_REST_TOKEN` for rate limiting outside sandbox environments.
- Use the temporal builders and parameter helpers from `zaytra/drizzle`. Timestamp columns and
  arrays now produce strings with microsecond precision, including inside workflow transactions.
  Update App row types and supply row types to `AppQueryClient.query` in host transactions.
- GraphQL `DateTime` inputs require an explicit offset. Return strings from resolvers and accept UTC
  results with six fractional digits. Use `CalendarDate` for dates and `LocalDateTime` for local
  timestamp filters. Regenerate clients and restart pagination.
- From beta.8, remove `zaytra skills sync` from scripts and review the other
  [beta.9 changes](CHANGELOG.md#010-beta9).

### Deploy and verify

After the beta.10 packages are published, start from a clean project checkout with the beta lockfile
committed. With npm, remove the old platform and CLI entries from the manifest and lockfile before
installing the new beta versions. Otherwise npm can keep an incompatible OpenTelemetry exporter for
Sentry from the beta dependency tree. Review the dependency changes before deploying. Run the last
two commands only for projects with Admin modules.

```sh
npm uninstall --package-lock-only --ignore-scripts zaytra @zaytra/cli
npm install --engine-strict --save-exact zaytra@0.1.0-beta.10 @zaytra/cli@0.1.0-beta.10
npm ls --all
npx zaytra specs sync
npx zaytra codegen
npx zaytra build
npx zaytra schema build
npx zaytra db migrate
npx zaytra admin codegen
npx zaytra admin build
```

Install `@zaytra/auth@beta` separately in applications using embedded sign-in. Apply the Media
deletion recovery migration before starting workers. No timestamp backfill is required. Deploy the
gateway, services, Apps, workers, schedulers and Admin together. Verify tenant isolation, sign-in,
permissions, audit entries, a file lifecycle and recovery of an interrupted test workflow on its
original slot and application version. Keep traffic closed until verification succeeds.

If verification fails, stop the candidate and reconcile any external effects before restoring the
previous image, configuration and matching database snapshots. Do not run both versions against the
same storage.

## From beta.7 or earlier

Apply these additional steps before following the instructions above. Start with **fresh PostgreSQL
18 business and DBOS storage**. There is no in-place conversion of earlier identities, audit history
or workflow checkpoints. Keep the old deployment and its storage separate. Use a new installation
identity for a new history.

1. Compare your configuration with the
   [project template](packages/cli/templates/project/zaytra.yml). Remove the standalone project
   service, its runtime entries and routes. IAM now owns projects. Include Operations and Billing in
   your runtimes. Rename any custom service called `billing` and its Admin module before building.
2. Generate distinct local credentials as described in
   [Development](DEVELOPMENT.md#local-iam-configuration). Register the exact Admin callback URL
   ending in `/api/auth/callback`. Keep the cookie keys on the Admin server. Configure platform mail
   before requiring email verification.

Keep payments disabled until you have tested your provider in a sandbox.

### Update earlier integrations

- **Authentication**. Applications serve their own pages. Use a confidential web client with the
  [headless API and React components](packages/auth/README.md). Admin GraphQL no longer manages
  sign-in or sessions. An application token cannot act as an Admin token.
- **Admin GraphQL**. Move fields to `Query` and `Mutation`. Use `organization(by: { id: $id })` and
  read applications on the organization. Send changes to roles under
  `organizationUpdate.operations.roles`. Supply exactly one positive page size, `first` or `last`.
  Poll `fileUploadFromUrlJob` for URL imports. See the
  [API decision](specs/docs/adrs/admin-graphql.md).
- **Projects**. Create a project with `organizationId`, `name` and `displayName`. Update both names
  under `operations.identity`. Remove references to project locales, branding and regional defaults.
  Choose notification languages explicitly. Persist the command key for each deletion request.
  Access stops at the cutoff. The deletion event follows purge.
- **Organization and operator access**. Use explicit role assignments. Signing up with a particular
  email domain grants no privileges. The optional Ops console runs on a separate hostname through
  `admin.ops`. Follow the
  [initial Owner procedure](specs/docs/adrs/iam-authentication-storage.md#initial-instance-owner).
- **Extensions**. Rebuild against the current Admin SDK. Use `useProjectContext` in project pages
  and check the scope in shared components. Review
  [limits and billing](specs/docs/architecture/limits-and-billing.md) before publishing profiles or
  enabling [Stripe or Paddle](services/billing/README.md).
