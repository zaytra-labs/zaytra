---
name: zaytra-saas-app
description:
  "Build a complete multi-tenant SaaS product on the Zaytra framework from a single prompt, end to
  end. Use when asked to create, scaffold or build a SaaS app, product or MVP with Zaytra (zaytra
  create, services, admin UI, specs). Only for customer projects, not for the Zaytra framework
  repository."
---

# Build a SaaS app on Zaytra from one prompt

You turn one product prompt ("Build a status page SaaS: monitors, incidents, email subscribers, a
public uptime page") into a running Zaytra project: specs, backend services, admin UI, a public
surface if needed, and a verified local run. Work through the phases in order and do not stop to ask
questions unless a phase says so: decide, write the decision down in `specs/docs/`, and keep going.

Companion skills (load them when you reach their phase):

- `zaytra-service`: how to write a backend service (data, use cases, workflows, GraphQL, RBAC,
  events, audit, notifications, schedules, public HTTP).
- `zaytra-admin-module`: how to write the admin UI pages for a service.
- `zaytra-public-http`: end-user surface (public pages in a browser, forms, email links, public
  writes, rate limits). Load it when the product has users who are not customer staff.
- `zaytra-notifications`: email/SMS definitions, templates, SMTP App setup, checking mail.
- `zaytra-smoke-testing`: Phase 6 tenants, members with project roles, cross-tenant and RBAC checks.

These skills are delivered by the `zaytra` package and written into the project by
`zaytra skills sync`, so a project always has the skills of its installed version. They were last
verified end to end on `zaytra@0.1.0-beta.4`. How to treat version-specific details:
`references/versioning.md`. Known defects and workarounds: `references/known-issues.md`; read it
before Phase 2.

## Scope: customer projects only

These skills are for projects built on Zaytra, never for the Zaytra framework itself. Before any
other step, check where you are:

- **New project** (go on): you create it with `zaytra create` in a directory outside any framework
  checkout.
- **Customer project** (go on): the root `package.json` lists `zaytra` in `dependencies` and the
  project has `zaytra.yml` and `specs/system/`.
- **Framework repository** (stop): the root `package.json` is `@zaytra/services` or has
  `workspaces`, or `packages/zaytra/package.json` exists. Do not apply this skill there; tell the
  user it only applies to customer projects and follow that repository's own `AGENTS.md`.

## What Zaytra gives you, and what you build

Zaytra is a self-hosted SaaS backend. The platform already provides, so never rebuild them:

| Need                                                      | Platform piece                                                         |
| --------------------------------------------------------- | ---------------------------------------------------------------------- |
| Sign-up, sign-in, sessions, organizations, members, roles | `iam` service + admin shell (onboarding, workspace, profile)           |
| Tenancy: organization → projects                          | `iam` owns projects and resolves the selected project                  |
| Permissions                                               | RBAC (Casbin); you only contribute resources and grants                |
| Audit trail                                               | `audit` service; you contribute audited event types                    |
| Email/SMS                                                 | `notifications` service + `zaytra-smtp` App; you contribute templates  |
| Files                                                     | `media` service (`fileCreated` etc. events, `media.file.picker` modal) |
| Durable background work, retries, schedules               | DBOS workflows, queues, `ServiceSchedule`                              |
| Event bus                                                 | `events` service: typed public events, `@EventHandler`                 |
| Admin UI shell (layout, auth, navigation, i18n)           | prebuilt Next shell; you add Module Federation pages                   |
| Organization subscriptions and credits                    | Built-in `billing` with optional Stripe or Paddle payments             |
| Capacity and feature gates                                | `operations` profiles and `zaytra/limits`                              |
| Integrations (Twilio, HubSpot...)                         | Apps platform (`zaytra add app`)                                       |

Reserve the built-in service names, including `billing` and `operations`. For a separate product
domain such as invoicing, choose a distinct name such as `sales`.

Map the product onto this model before writing code:

- **A customer of the SaaS is an organization.** Their workspace is a **project** inside it. The
  admin shell is the product UI that customers' staff log into. Your business data is always scoped
  by `project_id` (and carries `organization_id`).
- **Customer staff roles** are the built-in roles: organization `admin`, `member`; project `admin`,
  `manager`, `viewer`. You grant your resources to these roles; you do not invent new role names.
- **End users of the customer** (subscribers, bookers, voters, ticket requesters) are not admin
  users. Serve them through a service's public HTTP listener (read models, forms, webhooks). If they
  must sign in, use the application server with `@zaytra/auth` and IAM headless auth (contracts in
  `specs/system/canonical/services/iam/contract-application-headless-auth.md`); plan it as a later
  phase unless the prompt requires it.

## Phase 0. Preconditions

0. Pick the framework version: the latest release unless the user names another one. In an existing
   project keep the installed version.
1. Node.js 22.18 or newer, Docker with Compose running (`docker info` shows a server version). If
   `docker info` says it cannot connect to the daemon, start it
   (`sudo dockerd > /tmp/dockerd.log 2>&1 &` in a container, Docker Desktop on a workstation) and
   wait until `docker info` works.
2. Install with npm 11: `npx -y npm@11 install`, never a bare `npm install`, and create the project
   with `--no-install` (Phase 2; `references/known-issues.md`, K1).
3. All code, identifiers, comments, specs, docs and commit messages are English only. The product
   prompt may be in any language; translate the domain into English names.

## Phase 1. Product brief (write it, do not ask)

Write `specs/docs/product.md` after the project exists (Phase 2). Until then keep it in your notes.
It contains:

- **One-paragraph pitch** and the 3 to 6 core user jobs.
- **Actors**: customer staff (which built-in role does what), end users (public, anonymous or signed
  in), system (schedules, integrations).
- **Bounded contexts → services.** One service per cohesive aggregate family, usually 1 to 3 for an
  MVP. Name them in kebab-case, never colliding with platform names (`apps`, `audit`, `bootstrap`,
  `events`, `iam`, `media`, `notifications`, `workflow-control`).
- **Aggregates per service**: fields, ownership (every one project-scoped), invariants, lifecycle
  states, and which entities are owned children.
- **Commands** (writes) and **queries** (reads) per aggregate. Writes go through durable workflows.
- **Events** the product publishes (`<aggregate><PastTense>`, for example `monitorCreated`) and
  platform events it reacts to (`projectCreated`, `projectDeleted`, `fileDeleted`...).
- **RBAC**: one resource per aggregate family, `project.<plural>`; grants for `admin`, `manager`,
  `viewer`.
- **Notifications**: key `<exact-service-name>.<snake_case>` (hyphens kept:
  `status-pages.incident_opened`), audience, variables, default English template.
- **Schedules**: what runs periodically and its period.
- **Public surface**: routes, what data is safe to expose, rate limits, and whether people open it
  in a browser (then it needs HTML, not only JSON; see `zaytra-public-http`).
- **Admin UI**: one module per service; pages, lists, forms, slots on project settings.
- **Out of scope** for this run.

Keep the MVP small enough to finish and verify in one run: at most 3 services and 6 aggregates.

## Phase 2. Prepare the project

### Create a new project only

If the current directory already contains a Zaytra project (`zaytra.yml` and `package.json`), go
directly to **Prepare every project**. Keep the project's framework version.

For a new project, check both dist-tags because `latest` can point to an older release. Use
`--no-install` so you can install with npm 11 (see K1 in `references/known-issues.md`).

```bash
npm view zaytra dist-tags          # use the newest of latest and beta, or the version the user names
npx -y zaytra@<version> create <project-dir> --no-install
cd <project-dir>
```

### Prepare every project

For both new and existing projects, install dependencies if missing. If the project already has
dependencies but lacks the managed skills, run `npx zaytra skills sync`. Run the sync and generation
steps below after a fresh install or when generated files are missing.

```bash
npx -y npm@11 install --no-audit --no-fund    # only if dependencies are missing
npx zaytra specs sync
npx zaytra codegen && npx zaytra schema build && npx zaytra admin codegen
```

Start the local infrastructure and apply pending platform migrations even when the user has already
run `create`. The CLI prints these commands for the developer to run.

```bash
docker compose up -d
npx zaytra db migrate
```

`create` and the installation write `AGENTS.md`, `CLAUDE.md`, `specs/AGENTS.md`,
`specs/docs/AGENTS.md`, `.claude/skills/zaytra-*` and `specs/system/` (platform specs in
`specs/system/canonical/`, public platform docs in `specs/system/docs/`). Read `AGENTS.md` and
`specs/AGENTS.md` now and follow them for the rest of the run; they win over this skill where they
differ, because they always match the installed version.

Then write `specs/docs/product.md` from Phase 1 and, for each important decision, a short ADR in
`specs/docs/adrs/`.

## Phase 3. Specs first

For each service, before code:

1. `npx zaytra add service <name>` creates the service, registers it in `zaytra.yml` (port
   from 10100) and writes the composition spec `specs/canonical/services/<name>/index.md`.
2. Write one feature spec per command or query family:
   `specs/canonical/services/<name>/<feature>.md`. Shape (validated by
   `specs/schema/spec.schema.json`):

```markdown
---
id: "m0c1" # 4 chars [a-z0-9], unique in the project
type: feature # feature | contract | rule | shared | library | service | index
title: "`monitorCreate` mutation"
service: monitors
owners:
  - monitors
parent: "[[specs/canonical/services/monitors/index]]"
implementation: # files that realise it; check-changes enforces co-changes
  - services/monitors/src/workflows/monitor-create/MonitorCreateWorkflow.ts
  - services/monitors/src/api/graphql-admin/schema/monitors.graphql
includes: # rely on platform rules instead of restating them (see status note below)
  - spec: "zaytra:5085"
    ref: "[[specs/system/canonical/shared/durable-workflow]]"
tags:
  - monitors
---

## Requirements

### BR-m0c1 — A monitor is created only with an http or https URL

`monitorCreate` must accept only a URL whose scheme is `http` or `https`. Any other URL must return
the user error `INVALID_URL` on the field `url` and must not create a monitor.

#### SC-m0c1 — Valid monitor

A project member with write access creates a monitor named `API` for `https://example.com`. The
response has no user errors, and the monitor appears in the project's list with status `UNKNOWN`.
```

Rules that fail validation if broken: no `# Title` heading; nothing but `## Requirements` after the
frontmatter; every `BR-` has at least one nested `SC-`; scenarios are plain prose (no
Given/When/Then); lowercase "must"/"must not"; IDs are never reused. Cover authorization, tenant
isolation and user errors in the requirements. Useful platform specs to include: `zaytra:5085`
durable workflow, `zaytra:t9b6` tenant isolation (check IDs in `specs/system/`).

3. Add each feature to the service's `index.md` `includes`.
4. Do not run `specs validate` yet: it fails while files listed in `implementation:` do not exist.
   Write the specs now, validate them at the end of Phase 4 (and until it passes). Use
   `npx zaytra specs compose <id>` to read the effective view.

Omit `status` on new specs. Requirements apply before tests exist. Each spec records its own results
independently of local and `zaytra:` includes. See `specs/AGENTS.md` for the status rules.

## Phase 4. Implement each service

Load `zaytra-service` and follow it per service, in dependency order. Right after all `add service`
commands, run `npx zaytra codegen` once for the whole project: `build -s <name>` type-checks the
whole project and fails on services that were never generated. Delete the template
`src/use-cases/GetStatus.ts` (and its schema/resolver) that `add service` writes. After each
service:

```bash
npx zaytra codegen -s <name>
npx zaytra build -s <name>          # ESLint + tsc + bundle; fix every error before moving on
npx zaytra db migrate -s <name>
```

When all services build, run `npx zaytra specs validate` and fix it.

## Phase 5. Admin UI

Load `zaytra-admin-module`. One module per service:
`npx zaytra add admin <service> --service <service>`, then `npx -y npm@11 install` (the command adds
React, Apollo, react-intl), then
`npx zaytra schema build && npx zaytra admin codegen && npx zaytra admin build`.

## Phase 6. Run and verify (mandatory)

1. Run `npx zaytra build` before starting edge. Start `npx zaytra dev` (backend, all services) in
   one background process and `ZAYTRA_MODE=edge npx zaytra-runtime` in another; the edge runtime
   serves the Admin GraphQL gateway on http://localhost:4001/graphql and the admin panel on
   http://localhost:8080. Wait for `✓ Ready` and `[<Service>] Server listening` in the dev log.
   After schema changes run `npx zaytra schema build` and restart the edge runtime; after
   `admin build` restart `dev` (the `apps` service reads admin descriptors once at startup). Check
   that the module is registered: `{ adminExtensions { key module } }` lists `service:<service>`.
   Stop `dev` with Ctrl+C or `pkill -f "zaytra dev"` (it stops its children too).
2. Smoke-test every command and query through the gateway, as a real tenant. Full procedure,
   including members with project roles, is in `zaytra-smoke-testing`. A tenant owner creates
   projects without operator access. Test role restrictions with a separate active platform account
   whose email is verified. Create the tenant with the platform API and use the headers the gateway
   expects.

Use the `tenant` and `call` helpers from `zaytra-smoke-testing` in the same process. They start a
Headless login through the local Admin server, which completes PKCE and keeps the refresh credential
in a protected cookie. Keep the access token in memory.

```python
owner = tenant("smoke")
try:
    result = call(owner, "query SmokeMonitors { monitors(first: 10) { edges { node { id name } } totalCount } }")
    assert not result.get("errors")
finally:
    owner["logout"]()
```

For every scenario in the specs, check the happy path, one user error, and that a second tenant does
not see the first tenant's data. When a call returns `Internal server error`, read the edge runtime
log: in development it carries the subgraph stack trace.

3. Check side effects: audit rows (`audit.audit_entries`), notification deliveries
   (`notifications.notification_deliveries` joined to `notifications.notification_occurrences` on
   `occurrence_id`; the key is `notification_occurrences.definition_key`), Mailpit
   (http://localhost:8025) and the dev log for failed event deliveries
   (`Event handler reported delivery failure`). Report any delivery failure in the hand-over as a
   framework or product defect; do not hide it with workarounds.
4. Public surface: `curl` each public route; confirm it exposes only the fields the spec allows.
5. Email delivery needs a provider per project and a sender per notification key. Steps in
   `zaytra-notifications`. Without a provider deliveries end as `BLOCKED_NO_PROVIDER`; without a
   sender, `FAILED_PERMANENT` with `SMTP_SENDER_REQUIRED`.
6. Any `Event handler reported delivery failure` in the dev log (audit, notifications, your own
   handlers) is a defect: find out whether it is the product's or the framework's and report it; do
   not hide it with workarounds.

Known defects and what to do about them: `references/known-issues.md`.

Do not write or run e2e suites (`e2e/`, `npx zaytra e2e test`) unless the user asked for them.

## Phase 6a. Check the code against the platform contracts

`npx zaytra validate` checks spec syntax, types and lint; it does not check that the code follows
the platform specs in `specs/system/canonical/shared/`. Do it yourself before the gate, using the
table in `zaytra-service` section 0:

1. For each contract that applies (at least tenant-isolation, durable-workflow, mutation-atomicity,
   admin-query-resolver; the others when the product uses that feature), read its `BR-` headings and
   find the code that implements each one.
2. Grep for the usual violations:
   - list fields that return `[X!]!` instead of a connection
     (`grep -n ": \[" services/*/src/api/graphql-admin/schema/*.graphql`);
   - repository queries without a `projectId` condition;
   - `new Date()`, `randomUUID()` or `fetch` in a workflow body outside a step;
   - writes before all inputs are validated;
   - workflows in a flat directory, direct repository access from workflows, external effects
     without `@SideEffectStep` and child starts without `@ChildWorkflowStep`;
   - resolver maps, direct construction of nested resolvers and keyed reads without a DataLoader;
   - updates without separate ID and operations arguments, per-operation results or the shared
     aggregate update base class.
3. Fix the violations, re-run the affected Phase 6 checks (smoke at least), and keep a table
   `contract (id) → BR → status (ok / fixed / not applicable / open) → where in code` for the
   hand-over.

## Phase 7. Gate

```bash
git add -A
npx zaytra validate --staged        # specs validate + check-changes + ESLint + tsc
```

Fix everything it reports. Never commit with `--no-verify`; the git hooks run the same spec checks.
A commit that changes the code of a spec but not its behaviour records
`Spec-Unchanged: <spec-id> - <reason>` in the last paragraph of its message. Never write `verified`,
`failed` or `degraded` by hand: `npx zaytra specs record-results <directory>` sets them from JSON
test reports, and the hooks reject other changes. Use `retired` for withdrawn requirements.

Only `verified` requires links from tests. Include each exact `SC-` ID in a `test` or `it` title or
inline metadata. Project Playwright tests use `e2e/**/*.spec.ts`. Smoke checks alone do not supply
these links. Report any gaps.

## Phase 8. Hand over

Report, briefly: what the product does, services and their aggregates, how to run it
(`docker compose up -d`, `npx zaytra db migrate`, `npx zaytra build`, `npx zaytra dev`,
`ZAYTRA_MODE=edge npx zaytra-runtime`, admin at http://localhost:8080), what you verified and how,
the platform-contract table from Phase 6a, known gaps (out of scope, framework defects found during
verification), and the next steps (email provider setup, end-user auth, deployment with
`npx zaytra build --image` and `npx zaytra deploy generate -e deploy/stage.yml`).

## Definition of done

- `npx zaytra specs validate` and `npx zaytra validate --staged` pass.
- Every spec scenario was exercised through the gateway (:4001) or the public route, including one
  negative and one cross-tenant check per aggregate.
- Every service builds, migrates and starts in `npx zaytra dev` without errors in the log.
- The admin module builds and its page loads data in the shell.
- `specs/docs/product.md` matches what was built.
- The Phase 6a contract table has no `open` rows, or each open row is named in known gaps.
