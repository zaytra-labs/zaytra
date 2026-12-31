# zaytra

## 0.1.0-beta.10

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

## 0.1.0-beta.9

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

### Breaking changes

- Applications now host sign-in, registration, consent and account pages. IAM no longer serves
  these pages or supports public OAuth clients. Admin GraphQL no longer signs users in or
  manages sessions. Use the headless transaction and account APIs with a confidential web client.
- Scripts calling Admin auth routes directly must send `X-Zaytra-Auth: 1` and include the
  `consent` decision when starting headless sign-in. Custom platform clients must handle
  `two_factor_required` and `two_factor_setup_required` and restart sign-in after enrollment.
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
- Admin and the optional Ops console share a redesigned shell. Enable `admin.ops` on a separate
  hostname with independent credentials and cookie keys. Operators can manage maintenance,
  inspect workflow runs and set usage limits, feature gates and temporary overrides.
- Built-in Billing supports subscriptions and credit packs through Stripe or Paddle. Payments
  start disabled. Configure a merchant and test checkout and webhooks in a sandbox before launch.
- Organizations and projects have a 30-day recovery window. Operator and billing holds are
  independent. Handle `TENANT_SUSPENDED` without ending the user's platform session.

### Changed

- The platform specifications now describe how status updates and release evidence use the test
  results of merged pull requests. The E2E guide explains how to run batches in parallel on separate
  stands. No changes to installed projects are required.

### Fixed

- Time-based pagination preserves microseconds. Interrupted commands resume event publication
  after restart. Media retries preserve uploads and deletion reports files still in use.
- Failed transactions retain the error code without storing SQL or parameters in workflow history.

Includes [@zaytra/cli@0.1.0-beta.8](https://github.com/zaytra-labs/zaytra/releases/tag/%40zaytra%2Fcli%400.1.0-beta.8).

## 0.1.0-beta.7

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

### Improved

- Release notes now group changes by category and put upgrade instructions first. The root changelog
  covers both packages and links to their individual releases.

## 0.1.0-beta.5

### Patch Changes

- 8ba5ce1: Both npm packages link to zaytra.com and explain how to start the backend, GraphQL
  gateway and admin panel.
- Updated dependencies [8ba5ce1]
  - @zaytra/cli@0.1.0-beta.5

## 0.1.0-beta.4

### Patch Changes

- 9781b1b: Audit accepts envelopes whose aggregate, operation targets and application subjects have
  Global ID types of Apps and project services, and envelopes without operations.
  `aggregateMutationAudit()` validates the envelope with the schema Audit applies and throws on an
  invalid one, so a mutation no longer reports success while Audit rejects its event later.
  `isGlobalIdType()` from `zaytra/graphql` tells whether a type is a platform type or was registered
  in the process.

  A service declares its Global ID types in `contributions.globalIdTypes`; every runtime registers
  them before modules load, so Audit in another runtime reads the history of their aggregates.

  An identity type that is not a registered Global ID type is rejected by the builder and by Audit,
  so a misspelled type cannot be stored and break reading the history.

  Two services that declare the same Global ID type stop the runtime at startup, and an invalid or
  taken code names the service. The audit history stays readable when a type is no longer
  registered: it returns the stored ID as it is instead of failing the whole page.

  The producer rejects a `VISIBLE` audit value of `undefined` before JSON serialization drops the
  field. An explicit `null` survives delivery.

- 9781b1b: Notification templates escape values as HTML only in the HTML body of an email. The
  subject, the plain-text part and SMS text contain values as they are, so links with query
  parameters work in the plain-text part, and the plain-text part generated from HTML decodes every
  entity.
- 9781b1b: `ServiceWorkflow` and `ServiceAggregateUpdateWorkflow` expose `this.config`, like the
  other base classes of a service. The generated `#service` types `this.config` from the `config`
  schema of the service.
- 9781b1b: The built-in SMTP App uses the platform Global ID type `SmtpConnection` (code 31) instead
  of code 1100, so every code from 1000 is free for project services and Apps.

  Clients upgrading from beta.3 must refresh previously issued SMTP connection IDs.

- Updated dependencies [9781b1b]
- Updated dependencies [9781b1b]
- Updated dependencies [9781b1b]
  - @zaytra/cli@0.1.0-beta.4

## 0.1.0-beta.3

### Patch Changes

- 5046e7c: The admin panel opens a project from the organization page on its general settings page
  instead of a removed dashboard route that answered 404, and the country and language pickers of
  the new project wizard search by name.
- 5046e7c: Resolvers of `defineService` services reach the service runtime again: the runtime and
  the resolver registry bound to the GraphQL context survive the per-operation context copy of
  Apollo Server, so the scaffolded `<service>Query { status }` answers instead of failing with
  "GraphQL context is not bound to a service runtime".
- 5046e7c: Releases move the `latest` dist-tag to a new prerelease while the package has no stable
  version, so `npx zaytra create` and `npm install zaytra` install the current beta instead of the
  first one.
- 5046e7c: Workflow history retention waits for DBOS to create its system schema: the first start on
  a fresh database no longer logs `relation "dbos.history_gc_state" does not exist`.
- Updated dependencies [5046e7c]
- Updated dependencies [5046e7c]
  - @zaytra/cli@0.1.0-beta.3

## 0.1.0-beta.2

### Minor Changes

- 5b32c8e: The package delivers the platform specs in `dist/specs/`: the spec rules and schema,
  every canonical spec of the platform and the platform documents marked `distribution: public`.
  `zaytra specs sync` writes them into a customer project. Links to platform documents that are not
  delivered are removed from the delivered copies, so every link resolves inside `specs/system/`.

### Patch Changes

- 5b32c8e: The admin gateway starts with project services built on `defineService`: it reads RBAC
  contributions from the generated declaration and from an explicit `defineService` export, not only
  from the Nest `runtimeDeclaration`.
- 5b32c8e: The admin panel renders again from the installed package: server chunks require
  `graphql`, `import-in-the-middle` and `require-in-the-middle` by their package names instead of
  the hashed Turbopack aliases whose `.next/node_modules` links `npm pack` dropped. The shell no
  longer contains absolute paths of the build machine.
- 5b32c8e: `zaytra-runtime` reads `.env` from the current directory, as bootstrap does; variables
  already set in the environment take precedence.
- 5b32c8e: `zaytra` is versioned independently of `@zaytra/cli` and depends on the exact CLI version
  it works with. The `zaytra` bin tells the CLI which `zaytra` manifest it runs from, so
  `npx zaytra create` writes that version.
- 5b32c8e: The package manifest declares `repository`, `homepage` and `bugs`.
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
  - @zaytra/cli@0.1.0-beta.2
