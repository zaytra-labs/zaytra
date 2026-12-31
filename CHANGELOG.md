# Changelog

[Documentation](https://zaytra.com/docs/) · [GitHub Releases](https://github.com/zaytra-labs/zaytra/releases)

## 0.1.0-beta.10

[zaytra@0.1.0-beta.10](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.10) · [@zaytra/cli@0.1.0-beta.10](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.10) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.9...zaytra@0.1.0-beta.10)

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
- To avoid retaining an incompatible OpenTelemetry exporter with npm, remove the previous platform and
  CLI entries from the manifest and lockfile before installing the new beta packages.

### Security

- The CLI uses Rspack's built-in Module Federation plugin and the Admin shell loads the runtime
  directly. This removes the unused declaration plugin that pinned `ws` to 8.23.1. Existing project
  modules keep the same manifest and shared library contract.

### Improved

- Short workflow calls such as organization and project creation return sooner. The client checks for
  results more often during the first second of an active wait, then resumes normal polling.

### Changed

- The cache library is available as a standalone workspace for source builds only.

### Fixed

- Media can recover an expired deletion after workflow history is removed. Every storage retry checks
  the current claim. A file stays protected from restore while the storage outcome is uncertain. App
  schedules retain their generation across database time zone changes.
- The backend starts and reuses the configured workflow transaction pool when npm installs separate
  copies of the PostgreSQL driver for the platform and the DBOS adapter.
- IAM stops retrying a deadlocked write. Replaying a PostgreSQL commit failure preserves the driver
  code without storing the failed statement or driver details in workflow history.
- When Sentry is enabled, an error that escapes a workflow body is reported once. Recoverable step
  failures stay out of the error feed.
- The platform and gateway now install compatible OpenTelemetry dependencies alongside Sentry. This
  fixes invalid peer dependencies when generating a bill of materials with npm.
- The CLI can start outside a platform project. Installing `@zaytra/cli` alone now provides the
  validation libraries imported by its bundled event contracts.

## 0.1.0-beta.9

[zaytra@0.1.0-beta.9](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.9) · [@zaytra/cli@0.1.0-beta.9](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.9) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.8...zaytra@0.1.0-beta.9)

### Breaking changes

- An organization with a current subscription can no longer start another subscription checkout.
  Such a request fails with `SUBSCRIPTION_EXISTS`. Use `billingPlanChange` to move to another plan.
- Starting a new subscription checkout closes the earlier unpaid ones, so their payment links stop
  working.
- `BillingCheckoutStatus` has a new value `FAILED` for a declined payment. Handle it wherever a
  product page lists all values.

### Upgrade notes

- Run `zaytra db migrate` before starting Billing. The Stripe or Paddle key needs read access to
  subscriptions for checkout and write access for plan changes and per-seat prices. Stripe also needs
  read access to Customers, Payment Methods, PaymentIntents and Invoice Payments. Paddle also needs
  write access to transactions.
- Remove `zaytra skills sync` from your scripts. Skills written by an earlier version stay in the
  project and are no longer updated. Delete the files listed in `.claude/skills/.zaytra-skills.json`
  and the record itself, then remove both `.claude/skills/` entries from `.gitignore` and the "Agent
  skills" section from `AGENTS.md`.

### Added

- Per-seat prices. Set `perSeat` on a subscription and name the product action that counts paid
  seats in `quantityAction`. New seats are charged from the next renewal.
- `returnUrls` lists product pages where checkout and the provider portal may return.
- `billingPlanChange` and `billingPlanKeep` upgrade a subscription once the prorated difference is
  paid, schedule a lower plan or the end of the subscription and remove the schedule.
- `billingPendingCheckout`, `billingDebts` and `billingInvoice` continue an unfinished checkout, pay
  an overdue invoice and open the invoice of a purchase.
- Owners change or cancel the plan, remove a scheduled change, open invoices, continue an unfinished
  checkout and pay open invoices on the Plan & Billing page of Admin.
- `overdue` sets the number of days before an unpaid organization is held or moved to the free
  profile.
- `automaticTax: false` turns off Stripe Tax in checkout.
- `billingAccount` returns the `providerName` to show and whether each organization needs another
  billing email (`uniqueEmail`). A Paddle session also has a `checkoutId`.

### Improved

- Admin and Ops now use the same Zaytra logo as the website. The sign-in card shows only the
  mark above the heading. On wide screens, flickering pixels fade out from the lower left of the
  sign-in, recovery and onboarding panels. The pattern stays still when reduced motion is enabled.

### Changed

- A local return address can also use `127.0.0.1` or `[::1]`.
- Run `npx zaytra env init` after cloning a project to create missing local development keys.
- Build and dev commands identify conflicting workflow classes and invalid queue partitions.
  Workflow admission errors include the reason across runtimes, and invitations explain the verified
  email requirement.
- Admin modules can check user permissions with `usePermission`. Confirmation dialogs keep module
  translations, and explicit root navigation links match only the module home page.

### Fixed

- Fresh npm installs use the tested gateway plugin versions to avoid transitive dependencies
  with unresolved `workspace:*` references.

### Removed

- The `zaytra` package no longer delivers agent skills, and the `zaytra skills sync` command is
  removed. Installing dependencies writes nothing to `.claude/skills/`, and `zaytra create` no longer
  mentions skills in `AGENTS.md` or `.gitignore`.

## 0.1.0-beta.8

[zaytra@0.1.0-beta.8](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.8) · [@zaytra/cli@0.1.0-beta.8](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.8) · [@zaytra/auth@0.1.0-beta.0](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fauth%400.1.0-beta.0) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.7...zaytra@0.1.0-beta.8)

### Breaking changes

- Applications now host sign-in, registration, consent and account pages. IAM no longer serves
  these pages or supports public OAuth clients. Admin GraphQL no longer signs users in or
  manages sessions. Use the headless transaction and account APIs with a confidential web client.
- Scripts calling Admin auth routes directly must send `X-Zaytra-Auth: 1` and include the
  `consent` decision when starting headless sign-in. Custom platform clients must handle
  `two_factor_required` and `two_factor_setup_required` and restart sign-in after enrollment.
- Spec status is optional. Remove `draft` and `accepted`. Use `zaytra specs record-results <directory>`
  to derive statuses from test reports. A new `verified`, `failed` or `degraded` status requires
  matching results during full validation. For structural checks alone, use `--structure-only`
  with `zaytra specs validate` or `zaytra specs check-changes`.
- Replace `--allow-unchanged` and the `no-spec-change` label with a commit message line of the
  form `Spec-Unchanged: <spec-id> - <reason>` when an implementation change preserves behavior.
  Keep these lines when squashing commits.
- Deployment profiles reject `iamPlatformProviderReady` and unused secret bindings. Bind
  `IAM_APPLICATION_AUTH_ROOT_KEYS` to each IAM runtime and set
  `env.IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION`. Each enabled App in staging or production
  needs an `approval` that identifies its owner, supplier, version and data use.
- **Storage.** This beta requires fresh PostgreSQL 18 business and DBOS storage. There is no
  in-place conversion of identities, audit history, workflow checkpoints or command receipts.
- **Projects and billing.** IAM owns projects. Remove the standalone `project` service, its routes
  and runtime assignments. The platform reserves `billing`. Remove or rename any project service
  and Admin module with that name. Create projects with `organizationId`, `name` and `displayName`.
  Send both names in `operations.identity` on update. Select notification languages explicitly
  now that project locales are gone.
- **Admin GraphQL.** Call fields directly on `Query` and `Mutation`. Use `organization(by: ...)`,
  read applications on `Organization` and pass exactly one positive page size, `first` or `last`.
  Use `fileCreate` for uploads and external files. Subscriptions are removed. Poll
  `fileUploadFromUrlJob(id: $id)` for URL imports. See the
  [operation changes](https://github.com/zaytra-labs/zaytra/blob/main/specs/docs/adrs/admin-graphql.md).
- **Membership and ownership.** Use `organizationUpdate.operations.members` for membership and
  access changes and `operations.roles` for role definitions. Invitations and removals return
  membership IDs. Role changes return assignment IDs. To transfer ownership, call
  `proposeOwnership` and have the recipient sign in again and accept with `proposalId` and
  `commandKey`.
- **Deletion.** Reuse the same `commandKey` when retrying `organizationDelete` or `projectDelete`.
  Organization deletion also requires the exact `handle`. Read `organizationId` or `projectId`
  and the recovery deadline from the response. Access stops at `PENDING_DELETION`. The
  `projectDeleted` event follows purge.
- **Admin extensions.** Rebuild against SDK 4. Use `useProjectContext()` for project pages or
  check `useAdminContext().scope` first. Replace shared Ant Design imports with components from
  `zaytra/admin`. The shell no longer supplies Ant Design or its style packages.
- **Workflows.** Replace `execution.service` and `WorkflowAdminAuthorizationContext` with
  `execution.scope` and `WorkflowAuthorizationContext`. Pass `adminContext` to root calls and
  `workflowContext` to child calls. Declare `serviceAccess` for service callers. The Workflow
  Control page, GraphQL operations and operator REST API are removed.
- **Audit.** Register `contributions.auditContracts` and send `audit` alongside the event payload.
  Read `AuditEntry.applications` and `operations` in place of `payload`. Reuse a
  `clientMutationId` for retries of the same audit comment. IAM requires writable Audit at startup.

### Upgrade notes

- Install `@zaytra/auth@beta`, mount the handler at `/api/auth` and register the exact application
  origin plus `/api/auth/callback`. Use the issuer from `Application.auth.protocolUrls`. Keep the
  client secret and a separate random cookie secret of at least 32 characters on the server.
- For React, wrap the application in `ZaytraAuthProvider`. With Tailwind CSS v4, add
  `@source "../node_modules/@zaytra/auth/dist/react.js";` to the stylesheet that imports Tailwind.
  See the [Next.js example](https://github.com/zaytra-labs/zaytra/tree/main/examples/auth-nextjs).
- Run `zaytra specs sync` and `zaytra skills sync`. Rename Playwright tests to
  `e2e/**/*.spec.ts` and update path filters. Move the staged spec check from `pre-commit` to
  an executable `commit-msg` hook. Run `zaytra specs check-changes --staged --message "$1"`
  there and pass `--results <directory>` when recording test outcomes.
- Remove the Workflow Control Admin port and `WORKFLOW_CONTROL_API_KEY`. Move retention settings
  to `workflows.history_retention_seconds` and `workflows.history_retention_batch_size`.
  Keep a scheduler running for cleanup.
- Update service resolvers to bind an owner class and explicit method names with `ApolloQuery`
  and `ApolloMutation`. Remove `SubscriptionResolver` registrations. Run `zaytra codegen`,
  `zaytra build` and `zaytra schema build` before rebuilding clients and Admin extensions.
- Finish pending workflows on the old workers and keep the old storage separate. Assign
  `operations` and `billing` to API, worker and scheduler runtimes. Set a stable
  `workflows.instance_id` for the new installation and a new `workflows.execution_version`.
  Keep `global.instance` unique per replica.
- Set `admin.public_base_url` and `admin.auth`. Register the exact Admin origin plus
  `/api/auth/callback` in `ADMIN_AUTH_CALLBACK_URLS`. Share `ADMIN_AUTH_CLIENT_SECRET` between IAM
  and Admin. Give only Admin the cookie keys and active key ID. Configure platform SMTP before
  requiring email verification. Users must sign in again.
- Run `zaytra db migrate` against the new storage. Regenerate service declarations, GraphQL
  schemas and clients, discard cached documents and cursors, and rebuild Admin modules. Deploy
  the gateway, services, Apps, workers, schedulers and Admin together with the same RBAC catalog.
- Configure separate public and private media storage. Run the Media maintenance worker and
  the Audit scheduler. Follow the
  [security history runbook](https://github.com/zaytra-labs/zaytra/blob/main/deploy/security-history/README.md)
  to archive records and authorize retirement. Expired records no longer disappear automatically.

### Security

- Assign tenant roles and operator access explicitly. Email domains no longer confer administrator
  access. Operator invitations require a purpose and, except for Owners, an expiry. Instance
  settings require `requireMfa`. Enforcing it requires password sign-in and ends sessions without
  a verified second factor.
- Grant `project.notifications:read` for settings and previews and `project.notifications:write`
  for changes and test messages. Use `org.audit:read` for organization history.
- Updated the HTML parser used by rich text and notifications and the CSV parser used by Admin.

### Added

- The new `@zaytra/auth` package provides a browser `AuthClient` and a server route handler
  for Zaytra IAM. Use `createZaytraAuth` from `@zaytra/auth/server` with Fetch or Node.js,
  or use `@zaytra/auth/nextjs` with `createAuthProxy` to protect Next.js pages. The handler
  keeps refresh tokens in encrypted HttpOnly cookies.
- `@zaytra/auth/react` provides `ZaytraAuthProvider`, `SignIn`, `SignUp`, recovery and
  verification forms, `UserButton` and `UserProfile`. Users can manage sessions, edit their
  profile and add a password after signing in with a code or social provider. Platform users
  can enroll an authenticator and save single-use backup codes.
- Use `zaytra test inventory` to list GraphQL operations, HTTP endpoints, workflows, schedules
  and App capabilities. Generate disabled test templates with `zaytra test scaffold`.
- `zaytra test coverage` and `zaytra test check` distinguish declared links, observed calls and
  passing tests. Use `--ui` for browser scenarios and `--results <directory>` to combine Jest,
  Vitest and Node.js results with Playwright reports. A failure takes precedence over a pass.
  Use `zaytra test check --static` to check links before running tests.
- Set `IAM_OPERATOR_ID` and run `zaytra iam bootstrap-owner --user-id <verified-platform-user-id>`
  once to assign the first instance Owner. Use `zaytra iam rotate-keys --from <version> --to <version>`
  to move stored IAM credentials to the active root key.
- Admin and the optional Ops console share a redesigned shell. Enable `admin.ops` on a separate
  hostname with independent credentials and cookie keys. Operators can manage maintenance,
  inspect workflow runs and set usage limits, feature gates and temporary overrides.
- Built-in Billing supports subscriptions and credit packs through Stripe or Paddle. Payments
  start disabled. Configure a merchant and test checkout and webhooks in a sandbox before launch.
- Organizations and projects have a 30-day recovery window. Operator and billing holds are
  independent. Handle `TENANT_SUSPENDED` without ending the user's platform session.

### Improved

- New projects start with separate `.env` and `.env.admin` files and use `postgres` as the
  default database. Override it with `PGDATABASE` or set `DBOS_DATABASE_URL` for separate
  workflow storage.
- Schema builds now include external SDL files used by code generation and the runtime.
  Set `ZAYTRA_SUPERGRAPH_FILE` to run multiple deployments from one project. Build failures
  retain full TypeScript diagnostics when output is piped.

### Changed

- The platform specifications now describe how status updates and release evidence use the test
  results of merged pull requests. The E2E guide explains how to run batches in parallel on separate
  stands. No changes to installed projects are required.

### Fixed

- Admin pages generated for services and Apps now read the project name through
  `useProjectContext()` and type-check against Admin SDK 4.
- Update Rspack to 2.3.7 to include the patched HTTP proxy middleware.
- Time-based pagination preserves microseconds. Interrupted commands resume event publication
  after restart. Media retries preserve uploads and deletion reports files still in use.
- Failed transactions retain the error code without storing SQL or parameters in workflow history.

## 0.1.0-beta.7

[zaytra@0.1.0-beta.7](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.7) · [@zaytra/cli@0.1.0-beta.7](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.7) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.6...zaytra@0.1.0-beta.7)

### Upgrade notes

- Add `.claude/skills/zaytra-*/` and `.claude/skills/.zaytra-skills.json` to `.gitignore` and run
  `npm install` (or `npx zaytra skills sync`) to get the skills in an existing project.

### Added

- The `zaytra` package delivers agent skills for coding agents in `dist/skills/`: `zaytra-saas-app`,
  `zaytra-service`, `zaytra-admin-module`, `zaytra-public-http`, `zaytra-notifications` and
  `zaytra-smoke-testing`. The new `zaytra skills sync` command writes them into `.claude/skills/` of a
  customer project and records what it wrote in `.claude/skills/.zaytra-skills.json`. It replaces or
  removes only recorded files, so the project's own skills are never changed; a project file at a
  delivered path is kept and reported as a conflict. The `postinstall` script (`zaytra setup`) runs
  it, so every install or upgrade, including the one in `zaytra create`, brings the skills of the
  installed version.

## 0.1.0-beta.6

[zaytra@0.1.0-beta.6](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.6) · [@zaytra/cli@0.1.0-beta.6](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.6) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.5...zaytra@0.1.0-beta.6)

### Improved

- Release notes now group changes by category and put upgrade instructions first. The root changelog
  covers both packages and links to their individual releases.

## 0.1.0-beta.5

[zaytra@0.1.0-beta.5](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.5) · [@zaytra/cli@0.1.0-beta.5](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.5) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.4...zaytra@0.1.0-beta.5)

### Improved

- Both npm packages link to zaytra.com and explain how to start the backend, GraphQL gateway and admin
  panel.

## 0.1.0-beta.4

[zaytra@0.1.0-beta.4](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.4) · [@zaytra/cli@0.1.0-beta.4](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.4) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.3...zaytra@0.1.0-beta.4)

### Upgrade notes

- Clients upgrading from beta.3 must refresh previously issued SMTP connection IDs.

### Added

- Audit accepts envelopes whose aggregate, operation targets and application subjects have Global ID
  types of Apps and project services, and envelopes without operations. `aggregateMutationAudit()`
  validates the envelope with the schema Audit applies and throws on an invalid one, so a mutation no
  longer reports success while Audit rejects its event later. `isGlobalIdType()` from `zaytra/graphql`
  tells whether a type is a platform type or was registered in the process.

  A service declares its Global ID types in `contributions.globalIdTypes`; every runtime registers
  them before modules load, so Audit in another runtime reads the history of their aggregates.

  An identity type that is not a registered Global ID type is rejected by the builder and by Audit, so
  a misspelled type cannot be stored and break reading the history.

  Two services that declare the same Global ID type stop the runtime at startup, and an invalid or
  taken code names the service. The audit history stays readable when a type is no longer registered:
  it returns the stored ID as it is instead of failing the whole page.

  The producer rejects a `VISIBLE` audit value of `undefined` before JSON serialization drops the
  field. An explicit `null` survives delivery.
- `ServiceWorkflow` and `ServiceAggregateUpdateWorkflow` expose `this.config`, like the other base
  classes of a service. The generated `#service` types `this.config` from the `config` schema of the
  service.

### Fixed

- `zaytra dev` stops bootstrap on `SIGTERM` and `SIGHUP` as well as `SIGINT`, kills it if it does
  not stop within 10 seconds, and does not leave it running when the CLI exits.
- Generated resolver types accept a `Date` for a `DateTime` result.
- `zaytra add admin` installs every library the shell shares with modules, including
  `react-hook-form`, `ag-grid-community` and `ag-grid-react`, so `DataGrid<T>` column callbacks get
  the row type.
- `zaytra specs validate` lets an accepted project spec include a draft platform spec.
- The bundled platform packages reject a Global ID type that two services declare and name the service
  whose Global ID code is invalid or taken.
- Notification templates escape values as HTML only in the HTML body of an email. The subject, the
  plain-text part and SMS text contain values as they are, so links with query parameters work in the
  plain-text part, and the plain-text part generated from HTML decodes every entity.
- The built-in SMTP App uses the platform Global ID type `SmtpConnection` (code 31) instead of code
  1100, so every code from 1000 is free for project services and Apps.

## 0.1.0-beta.3

[zaytra@0.1.0-beta.3](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.3) · [@zaytra/cli@0.1.0-beta.3](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.3) · [Compare](https://github.com/zaytra-labs/zaytra/compare/zaytra@0.1.0-beta.2...zaytra@0.1.0-beta.3)

### Improved

- `zaytra create` and the project README show how to start the admin gateway and the admin panel
  (`ZAYTRA_MODE=edge npx zaytra-runtime`) next to `zaytra dev`.

### Fixed

- The admin panel opens a project from the organization page on its general settings page instead of a
  removed dashboard route that answered 404, and the country and language pickers of the new project
  wizard search by name.
- Resolvers of `defineService` services reach the service runtime again: the runtime and the resolver
  registry bound to the GraphQL context survive the per-operation context copy of Apollo Server, so
  the scaffolded `<service>Query { status }` answers instead of failing with "GraphQL context is not
  bound to a service runtime".
- Releases move the `latest` dist-tag to a new prerelease while the package has no stable version, so
  `npx zaytra create` and `npm install zaytra` install the current beta instead of the first one.
- Workflow history retention waits for DBOS to create its system schema: the first start on a fresh
  database no longer logs `relation "dbos.history_gc_state" does not exist`.

## 0.1.0-beta.2

[zaytra@0.1.0-beta.2](https://github.com/zaytra-labs/zaytra/releases/tag/zaytra%400.1.0-beta.2) · [@zaytra/cli@0.1.0-beta.2](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.2)

### Added

- Executable specifications work in customer projects exactly as in the framework. The `zaytra specs`
  commands are available in every project: `specs sync` writes the rules, the schema and the platform
  specs of the installed `zaytra` into `specs/` (platform specs and public documentation go to the
  read-only `specs/system/`), `specs validate` checks the project and platform layers, `zaytra:`
  references, `implementation` paths, a composition spec for every service and App, and fails when the
  managed files differ from the installed `zaytra`, `specs compose` shows platform requirements as
  `zaytra:BR-<id>`, and `specs check-changes` fails when an implementation file changed without its
  spec. `zaytra validate` runs the spec checks and accepts `--base`, `--staged` and
  `--allow-unchanged`. `zaytra create` writes `specs/`, `AGENTS.md`, `CLAUDE.md`, the pre-commit hook
  in `.githooks/` and the CI workflow running `zaytra validate` after `specs sync --system-only` and
  `codegen`, and initialises git unless the directory is inside another repository. The project's
  `postinstall` runs the new `zaytra setup`, which writes `specs/system/` after every installation and
  activates the hook only in the project's own repository. `zaytra add service` and `zaytra add app`
  write a draft composition spec.
- The package delivers the platform specs in `dist/specs/`: the spec rules and schema, every canonical
  spec of the platform and the platform documents marked `distribution: public`. `zaytra specs sync`
  writes them into a customer project. Links to platform documents that are not delivered are removed
  from the delivered copies, so every link resolves inside `specs/system/`.

### Improved

- `@zaytra/cli` is versioned independently of `zaytra`. The CLI warns when the installed `zaytra`
  requires another CLI version, and `zaytra create` writes the `zaytra` version that was run together
  with the CLI version it requires.
- `zaytra create` writes `engines.node` `>=22.18`, matching the packages. `zaytra dev` no longer
  prints a metrics address that nothing listens on.
- The package manifest declares `repository`, `homepage` and `bugs`; test fixtures are no longer
  packed.
- `zaytra db migrate` stops with a clear error on PostgreSQL older than 18, which lacks the built-in
  `uuidv7()` used by platform migrations.
- The project template runs RustFS for S3-compatible storage and creates the `media` bucket with the
  AWS CLI: MinIO no longer publishes the `minio/minio` and `minio/mc` images. Data lives in the
  `s3-data` volume.
- `zaytra` is versioned independently of `@zaytra/cli` and depends on the exact CLI version it works
  with. The `zaytra` bin tells the CLI which `zaytra` manifest it runs from, so `npx zaytra create`
  writes that version.
- The package manifest declares `repository`, `homepage` and `bugs`.

### Fixed

- The admin gateway starts with project services built on `defineService`: it reads RBAC contributions
  from the generated declaration and from an explicit `defineService` export, not only from the Nest
  `runtimeDeclaration`.
- The admin panel renders again from the installed package: server chunks require `graphql`,
  `import-in-the-middle` and `require-in-the-middle` by their package names instead of the hashed
  Turbopack aliases whose `.next/node_modules` links `npm pack` dropped. The shell no longer contains
  absolute paths of the build machine.
- `zaytra-runtime` reads `.env` from the current directory, as bootstrap does; variables already set
  in the environment take precedence.

## 0.1.0-beta.1 — 2026-12-09

### `@zaytra/cli`

- Node.js 22.18 or newer is required: the CLI now uses `@graphql-hive/gateway` 3 and
  `@graphql-mesh/compose-cli` 2. Generated validation schemas (`generated/schemas.ts`) target Zod 4
  and are typed as `z.ZodType<T>`; the supergraph no longer contains the internal `TransportOptions`
  scalar.

- The package tarball includes the Apache-2.0 `LICENSE`.

- `zaytra deploy generate` prepares stacks for an existing Docker Swarm cluster: Terraform, provider
  adapters (Hetzner, DigitalOcean, Contabo, OVH, Vultr), cloud-init, Swarm bootstrap, capacity
  planning, and Grafana dashboards and alerts are outside the scope of the first release. The
  environment profile no longer contains `sshUser`, `infrastructure`, `cloudflare` and
  `observability.grafana`; pinning runtimes to nodes is set with `cluster.runtimeNodes`. The
  executor receives the Cloudflare Tunnel connector token from `CLOUDFLARE_TUNNEL_TOKEN`. Overrides
  are accepted only for Swarm. The `zaytra deploy infrastructure` command is removed.

- `zaytra db migrate` creates the cache tag version schema `cache` (`CACHE_SCHEMA_SQL`, ADR-022) on
  each business database of the units before their migrations; a repeated run changes nothing.

- `zaytra add service` creates a service on `defineService`: `service.ts`, models, an example
  `UseCase` and an Admin GraphQL resolver. The typed `#service` is generated by the CLI; manual
  setup of the Nest module, the DB and the HTTP server is no longer needed.

- Stage 1 of the service migration: static extraction of `@Workflow`/`@Policy`, generation of
  `declaration.json`, a lazy entry and a typed `#service`; generation in `codegen`, `dev`/watch,
  `build` and `test`, a freshness check in `validate`, a shared external SDL for the build and
  codegen.
- In `service.ts` the CLI reads as literals only the declaration fields, the
  phases/dependencies/roles of factories and `externalSdl`; the rest of the code (shorthands,
  methods, hooks) is allowed. On a workflow's `run()`, decorators that cannot be moved into the
  declaration are rejected; factory dependencies are checked against roles; an Admin GraphQL schema
  without resolvers is a generation error.

- `npx zaytra create <directory>`: a new customer project from the `minimal` template with
  `zaytra.yml`, a `.env` with local keys, `docker-compose.yml`, an image `Dockerfile` and a
  `deploy/stage.yml` profile.
- `zaytra add service|app|admin`: generates project units and registers them in `zaytra.yml`.
- `zaytra build --image [--tag] [--config]`: the project image from the `zaytra` package and
  `.zaytra/build/`.
- `zaytra deploy generate` works in a customer project: the image processes are started from
  `node_modules/zaytra` and `node_modules/@zaytra/cli`, and the launcher and bootstrap scripts are
  part of the CLI package. The gateway in both images reads the supergraph from `.zaytra/build/`.

### `zaytra`

- Security dependency upgrade. Peer dependencies now require `@nestjs/common` and `@nestjs/core` 12,
  `zod` 4 and `drizzle-orm` 0.45.2; Node.js 22.18 or newer is required. Runtime dependencies move to
  Fastify 5, Apollo Server 5, Hive Gateway 3, better-auth 1.7.30, Next.js 16.5 with React 19.3,
  nodemailer 10 and image-size 2. Schemas exported from the public API (`AdminConfigSchema` and
  others) are Zod 4 schemas: object defaults use `prefault`, and `z.ZodEffects` types are replaced
  by Zod 4 types.
- IAM: application OAuth uses the better-auth 1.7.30 resource model. Migration
  `0209_application_auth__oauth_resources` adds the `application_oauth_resource` and
  `application_oauth_client_resource` tables and the new client, token and consent columns. The
  application resource is the only allowed audience; per-client resource lists are not enforced.
  Client Basic credentials are form-url-decoded (RFC 6749 section 2.3.1).

- DBOS system schema: the fork's own migrations are versioned in the separate table
  `dbos.zaytra_dbos_migrations` and numbered from 1, so `dbos.dbos_migrations` keeps exactly the
  upstream DBOS numbering (120). Upstream SDKs and tools sharing the system database no longer
  mistake the fork's changes for upstream migrations 121–125, and upstream migrations can be ported
  at their own indices. The unused `idx_workflow_status_store_attribute` index on
  `attributes->>'shopanaStoreId'` is removed. `dbos schema --print-migrations` prints the fork
  migrations after the upstream ones; they are idempotent. Recreate existing local system databases:
  otherwise they keep version 125 in `dbos_migrations` and the old index.

- The package has a `zaytra` bin that runs `@zaytra/cli`, now a dependency of the same version, so
  `npx zaytra create <directory>` works on a machine without Zaytra packages. Inside a project the
  command runs the project's `@zaytra/cli`; `zaytra-runtime` is unchanged.

- DBOS Transact has moved from the `vendor/dbos-transact-ts` submodule into the monorepo packages
  `packages/dbos/*` (`sdk`, `otel`, `drizzle-datasource`, `knex-datasource`); the submodule is
  removed. `dist/dbos/source.json` describes the upstream base and the fork commit the code was
  moved from (`packages/dbos/upstream.json`). Unused fork packages (`create`, `dbos-cloud`,
  `kysely-`, `nodepg-`, `prisma-`, `typeorm-datasource`, `kafkajs-receive`,
  `confluent-kafka-receive`) were not moved.

- Notifications: definition variables (`NotificationTemplateVariableDeclaration`) are a complete and
  strict data contract. A path that the definition does not declare is rejected (except `prefix.*`);
  the `EMAIL` and `PHONE` (E.164) types are added, `ARRAY` with `children` validates its elements,
  and the `example` field sets sample data for preview and test sending. The producer does not pass
  `project`: Notifications loads the profile with the `project.getProjectProfile` action and adds
  the project's contacts, address and brand. `SendTestNotificationParams` and
  `PreviewNotificationParams` no longer contain `data`; in Admin GraphQL the `data` field is removed
  from `NotificationPreviewInput` and `NotificationTestMessageInput`. The `date` helper takes a
  style (`"datetime"`, `"date"`, `"time"`) instead of a time zone and locale: those come from the
  template and the project; a template with other `date` or `number` arguments fails validation. New
  types `Project.ProjectProfile` and `ProjectProfileActions` in `@zaytra/broker-contracts`.
- `NotificationDeliveryInput.idempotencyKey` is stable for a pair of delivery and provider
  installation; the SMTP App derives the `Message-ID` from it.

- The `WEBHOOK` notification channel is removed from the first release: `NotificationChannel`
  contains only `EMAIL` and `SMS`, and the `WebhookDeliveryInput` type is removed.

- `zaytra/cache`: tag versions are stored in Postgres (`cache.tag_versions`, the `cache.tag_changes`
  journal, the `cache.epoch` epoch; ADR-022), and Upstash stores only L2 values
  (`UpstashValueStore`). Processes learn about edits via `LISTEN/NOTIFY` and the journal tick
  (`PostgresVersionChannel`, `VersionLease`, `CacheNotifier`); the composition root calls
  `configureCache({ ...config, database })`, `startCache()` and `closeCache()`. Added
  `getManySettled`, `ReadWave` read waves, `workflowRead: "cached"`, `versionLease`,
  `afterLoadMismatch`, `l2Admission`, incompleteness reasons and the `MAX_CACHE_DEPS = 256` limit;
  `createCachedLoader` accepts `LoadMany` with `runFor`. Removed `UpstashCacheStore`,
  `Cache.invalidate`, `InvalidationScope.open`, `CACHE_ENVELOPE`, the `shadow` mode, `l2_validation`
  and `shadow_sample_rate`; `listenToPostgresChannel` has moved here from `zaytra/runtime`.
- `zaytra/runtime`, `zaytra/workflow`: cache tags are written in any `TransactionManager`
  transaction (`run`, `@Transactional`, `@TransactionalStep`) with a single bump statement and a
  journal row before commit; outside a transaction this is `CACHE_INVALIDATION_OUTSIDE_TRANSACTION`.
  `TransactionManager.forService(service, db)` accepts only the tags of its own service. New
  `TagChanges`, `drizzleTagChangeWriter`, `inTransactionalStep`, `cacheDatabaseConnection`;
  `CacheModule.forRoot` accepts the business DB connection. Removed `cacheDeliveryWorkflow`,
  `deliverInvalidation`, `reconcileInvalidations`, `configureInvalidationReconciler` and
  `configureCacheWorkflowApplications`. The broker passes the reason for a live read in the field
  `cache: "no-store" | "workflow"`.

- The DBOS fork has moved to `zaytra-labs/dbos-transact-ts-fork` (branch `zaytra`): history cleanup,
  a separate LISTEN connection, fewer queue polls, and waiting for a nonexistent workflow ends with
  an error.
- Waiting for the result of a workflow that has no record in the DBOS history ends with
  `WorkflowResultUnavailableError` (`WORKFLOW_RESULT_UNAVAILABLE`), including via the broker.
  Starting a child workflow from a workflow body is performed as a durable step.
- `onFailed: "restart"` in the `content` and `time-window` idempotency contexts: retrying a failed
  command starts a new attempt generation within `maxRestartGenerations`.
- `broker.startScheduledWorkflow` and `broker.completeScheduledTask`: scheduled task buckets in
  `workflow_control.scheduled_task_run` for Nest services and `defineService`.
- Configuration: `workflows.dbos_pooled_database_url` (PgBouncer for DBOS system queries),
  `runtimes.<name>.system_database_pool_size`. The default DBOS history retention period is one hour
  (`services.workflow-control.control_plane.retention_seconds`), no less than a minute.
- `BatchEventHandlerParams` no longer contains `payloads`: each event's payload is passed once,
  inside `events`. A delivery batch is limited to 512 KiB of event snapshots.
- Events: the first delivery attempt runs as the `events.deliver` step without a child workflow; an
  unknown handler exception is retried within `maxAttempts`; the delivery outcome is stored in
  `event_delivery_outcomes` rather than read from the DBOS history.
- Apps: the outcome of a scheduled run is recorded by the `appActivation` wrapper in
  `apps.app_installation_schedules`; the scheduler no longer reads the DBOS history, so schedules do
  not get stuck after it is deleted. A run without an outcome for three periods (no less than five
  minutes) is considered lost: `APP_SCHEDULE_OUTCOME_MISSING`, metric
  `zaytra.apps.schedule.outcome_missing`. The HTTP ingress always returns the
  `APP_HTTP_HANDLER_FAILED` and `APP_HTTP_HANDLER_TIMEOUT` responses as JSON.
- `zaytra/runtime`: resilience and diagnostics of the DB layer. `observePoolErrors` handles errors
  of checked-out PostgreSQL connections without crashing the process, and `isUniqueViolation` looks
  for `23505` along the `cause` chain. `DatabaseModule` accepts `pool.min` and warms up the shared
  pool at startup; in the config this is `database.pool_min` (0 by default). A diagnostic per-HTTP-
  operation SQL counter is enabled by the `ZAYTRA_SQL_COUNTER` variable and works for built-in
  services and services on `defineService` (`SqlCounter`, `withSqlCounter`, `instrumentPgPool`,
  `instrumentSqlClient`, the `x-zaytra-sql-count` header outside production).
- `zaytra/drizzle`: `RelayQueryBuilder.executeConnections`, `compilePages` in the batch execution
  options, the `RelayConnectionKey` and `RelayConnectionResult` types; with `limit = maxLimit` Relay
  keeps the lookahead row, and `hasNextPage`/`hasPreviousPage` are correct on the last allowed page.
  The `json-rows` functions (`jsonRowsSql`, `jsonSectionsSql`, `mapJsonRows`, `jsonSelect`,
  `createJsonSectionBatch`, `jsonRowsExecutor` and others) combine several tables and independent
  reads into a single SQL statement.
- `IAM` in `zaytra/broker-contracts`: broker action contracts for the owning service of a
  service-linked application. `getServiceLinkedApplicationWebClient` reads the confidential web
  client without the secret (`ServiceLinkedApplicationWebClient` with the `headlessEnabled` flag),
  `rotateServiceLinkedApplicationClientSecret` rotates its secret (the previous one stays valid for
  24 hours or is revoked immediately with `revokePrevious`), and
  `updateServiceLinkedApplicationAuthProvider` configures social providers
  (`ApplicationAuthProviderOperation`).
- New subpaths `zaytra/safe-http`, `zaytra/rate-limit` and `zaytra/phone`. `safe-http` validates
  user-supplied URLs (blocking private, loopback, link-local and special-purpose networks, including
  via IPv4-mapped, NAT64, 6to4 and Teredo IPv6) and pins the connection to the address resolved
  during validation. `rate-limit` provides fixed-window limiters (Upstash, in-memory, unavailable)
  that fail closed when the store fails, and checks across several buckets. `phone` validates E.164
  phone numbers against the numbering plan.
- Media validates image URLs via `safe-http`: more ranges are blocked (documentation, multicast,
  reserved, NAT64, 6to4, Teredo), and the name `metadata` and names with a trailing dot
  (`localhost.`) are rejected.
- Project validates phone numbers with the shared `E164_PATTERN`: a number shorter than 7 digits is
  rejected.
- Workflow Control cleans up the DBOS history with fork passes (`retainWorkflowHistory`) that
  protect dependencies of live workflows, with a cursor and orphan search, including
  `transaction_completion` in the business DB; deletion by `created_at` is removed. `zaytra/runtime`
  exports `DBOS_TRANSACTION_SCHEMA`. New `services.workflow-control.control_plane` keys:
  `policy_observation` (off by default), `tick_interval_ms` (5,000) and `expire_interval_ms`
  (60,000). Read commands are not written to the Workflow Control audit.

- Bootstrap permanently supports two formats: built-in Nest services and new/customer services on
  `defineService`. Migrating the built-in services is not part of this release.

- The new `zaytra/service` subpath exports the `defineService` core for customer services: only the
  API for service authors. `ServiceHost`, the Nest module, server startup and platform registries
  are not part of it. The `nest: { imports, providers }` escape hatch is not supported in this
  release.
- The runtime checks the generated workflow declaration against its decorators and does not start on
  a mismatch; a `dependsOn` on a factory that is not created in the runtime's roles also stops
  startup.
- Runtime shutdown starts with the schedules of services on `defineService`; if their servers fail
  to start, the runtime stops completely.
- `graphql.admin.health` can be asynchronous. `env.list()` is removed: the list value was not
  parsed.
- `zaytra/config` provides reading and validation of generated declarations; bootstrap validates
  them before loading components and merges them with the lightweight dynamic declaration.

- For the `defineService` core (stage 0a), the public API of `zaytra/runtime` is extended: added
  `ServiceBinding` and functions for binding components to a service runtime, registration of
  actions and event handlers, `contributions` and resolution of dynamic event lists.
- `@Policy` supports declarative paths via `WorkflowPolicyDeclaration`; `getPolicyDeclarations` and
  `isWorkflowPolicyDeclaration` are available. `zaytra/runtime` and `zaytra/workflow` export
  `WorkflowDeclarationOptions` and `WORKFLOW_EXECUTION_SCOPE` for declarations and the workflow
  execution context. The public API reports are updated.

- `zaytra/config`: the public function `getServiceAssetsDir` returns the directory of a unit's SDL
  and migrations at runtime.
- The platform SDL no longer marks `@key` fields of stub entities with the `@external` directive:
  new versions of Federation 2 composition reject such a schema when building the supergraph of a
  customer project.
