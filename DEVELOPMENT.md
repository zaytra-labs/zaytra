# Developing Zaytra

Zaytra is a modular platform core under active development. It provides identity and access,
projects, media, notifications, events, audit, Apps and durable workflows behind an **Admin GraphQL
API**. Domain services own their data and business rules, and GraphQL Federation combines their
subgraphs into one API. A single installation can serve multiple organizations and projects. Product
services plug into the core through the registries described below.

## Architecture

- Services use **NestJS** and **Fastify**. The Admin gateway uses **Hive Gateway** to serve the
  composed GraphQL schema.
- In local development, `bootstrap` runs the `monolith` runtime defined in `zaytra.yml`. It combines
  API, worker, and scheduler roles in one process. The `runtimes` configuration also supports
  separate processes for these roles.
- **DBOS** runs durable commands and background work. **PostgreSQL** stores business data, an
  S3-compatible store (RustFS locally) keeps files, and **Redis** supports caching and Apps HTTP
  ingress rate limits.
- Each service owns its domain and data. Cross-service operations go through the owning service's
  API rather than writing directly to another service's tables.

- Services extend the platform through their runtime declarations (`contributions`) instead of
  editing closed lists: audited event types, RBAC resources and role grants, notification
  definitions and App capability contracts. Services and Apps are loaded from the platform manifest
  (`platform.json`) and the client project manifest (`project.json`) written by the build, and
  Global ID types are registered with codes from 1000.

For more detail, see the [architecture overview](specs/docs/architecture/overview.md),
[request flow](specs/docs/architecture/request-flow.md), and
[runtime roles](specs/docs/architecture/runtime-execution-roles.md).

## Getting started

You need Node.js 22.18+, Yarn 4.10.3 (pinned in `package.json`), and Docker with Compose. The root
`docker-compose.yml` starts PostgreSQL 18, RustFS (S3-compatible storage), Redis with an
Upstash-compatible REST API, and Mailpit.

1. Install dependencies and start local infrastructure:

   ```bash
   corepack enable
   yarn install --immutable
   yarn --cwd admin install --immutable
   docker compose up -d
   ```

2. Create `.env` in the repository root from the [sample file](.env.example). Set the secrets and
   connection details required for your setup. `zaytra.yml` interpolates environment variables. See
   the [bootstrap configuration guide](specs/docs/configuration/bootstrap-config.md) for details. Do
   not commit real secrets.

3. Apply migrations and start the local runtime:

   ```bash
   yarn zaytra db migrate
   yarn zaytra dev
   ```

   `dev` builds the Apps and services, starts bootstrap, and rebuilds them when source files change.
   To start one configured runtime, use `yarn zaytra dev --runtime <name>`.

4. Build the GraphQL schema and start the gateway in another terminal:

   ```bash
   yarn zaytra schema build
   yarn zaytra gateway
   ```

   To use the Admin UI, start Next.js in a third terminal:

   ```bash
   yarn --cwd admin dev
   ```

Local addresses from `zaytra.yml`:

| Component     | Address                                                        |
| ------------- | -------------------------------------------------------------- |
| Admin UI      | [http://localhost:8080](http://localhost:8080)                 |
| Admin GraphQL | [http://localhost:4001/graphql](http://localhost:4001/graphql) |
| S3 Console    | [http://localhost:9001](http://localhost:9001)                 |
| Mailpit       | [http://localhost:8025](http://localhost:8025)                 |

## Common commands

Run these commands from the repository root:

| Task                               | Command                         |
| ---------------------------------- | ------------------------------- |
| Start the local runtime            | `yarn zaytra dev`               |
| Build packages, Apps, and services | `yarn zaytra build`             |
| Build shared packages only         | `yarn zaytra build --packages`  |
| Apply all database migrations      | `yarn zaytra db migrate`        |
| Migrate one service                | `yarn zaytra db migrate -s iam` |
| Generate GraphQL TypeScript types  | `yarn zaytra codegen`           |
| Export and compose GraphQL schemas | `yarn zaytra schema build`      |
| Start the gateway                  | `yarn zaytra gateway`           |
| Check formatting                   | `yarn zaytra prettier --check`  |
| Validate canonical specifications  | `yarn zaytra specs validate`    |

Use `yarn zaytra <command> --help` for command options. Root scripts such as `yarn dev`,
`yarn build`, and `yarn migrate` call the corresponding CLI commands.

## Tests

Packages and services provide their own `test` scripts, for example
`yarn workspace @zaytra/rbac test`. Formatting and lint checks are available through
`yarn format:check` and `yarn lint`.

## Repository layout

| Path                                     | Purpose                                           |
| ---------------------------------------- | ------------------------------------------------- |
| [`services/`](services/)                 | Domain services and `bootstrap`                   |
| [`apps/`](apps/)                         | Hosted Apps and integrations                      |
| [`packages/`](packages/)                 | Shared libraries and the CLI                      |
| [`infra/federation/`](infra/federation/) | Gateway configuration and the supergraph snapshot |
| [`admin/`](admin/)                       | Admin frontend                                    |
| [`specs/canonical/`](specs/canonical/)   | Normative business rules and acceptance scenarios |
| [`specs/docs/`](specs/docs/)             | Architecture, ADRs, patterns, and configuration   |
| [`deploy/`](deploy/)                     | Deployment configuration and tooling              |

The local `monolith` runtime includes `apps`, `audit`, `events`, `iam`, `media`, `notifications`,
`project`, and `workflow-control`. The authoritative service and role list is in the `runtimes`
section of [`zaytra.yml`](zaytra.yml).

## Documentation and changes

Before changing behavior, read the relevant
[architecture and implementation documentation](specs/docs/) and
[canonical contracts](specs/canonical/). Every accepted business rule in a canonical specification
is linked to at least one acceptance scenario. Follow [`specs/AGENTS.md`](specs/AGENTS.md) and
[`specs/docs/AGENTS.md`](specs/docs/AGENTS.md) when editing those documents.

Licensed under the [Apache License 2.0](LICENSE).
