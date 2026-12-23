---
"@zaytra/cli": minor
---

### Added

- Use `zaytra test inventory` to list GraphQL operations, HTTP endpoints, workflows, schedules
  and App capabilities. Generate disabled test templates with `zaytra test scaffold`.
- `zaytra test coverage` and `zaytra test check` distinguish declared links, observed calls and
  passing tests. Use `--ui` for browser scenarios and `--results <directory>` to combine Jest,
  Vitest and Node.js results with Playwright reports. A failure takes precedence over a pass.
  Use `zaytra test check --static` to check links before running tests.
- Set `IAM_OPERATOR_ID` and run `zaytra iam bootstrap-owner --user-id <verified-platform-user-id>`
  once to assign the first instance Owner. Use `zaytra iam rotate-keys --from <version> --to <version>`
  to move stored IAM credentials to the active root key.

### Breaking changes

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

### Upgrade notes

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

### Improved

- New projects start with separate `.env` and `.env.admin` files and use `postgres` as the
  default database. Override it with `PGDATABASE` or set `DBOS_DATABASE_URL` for separate
  workflow storage.
- Schema builds now include external SDL files used by code generation and the runtime.
  Set `ZAYTRA_SUPERGRAPH_FILE` to run multiple deployments from one project. Build failures
  retain full TypeScript diagnostics when output is piped.

### Fixed

- Admin pages generated for services and Apps now read the project name through
  `useProjectContext()` and type-check against Admin SDK 4.
- Update Rspack to 2.3.7 to include the patched HTTP proxy middleware.
