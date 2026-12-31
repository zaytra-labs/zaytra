# Developing Zaytra

Zaytra is a modular platform core under active development. It provides identity and access,
projects, operations, billing, media, notifications, events, audit, Apps and durable workflows
behind an **Admin GraphQL API**. Domain services own their data and business rules, and GraphQL
Federation combines their subgraphs into one API. A single installation can serve multiple
organizations and projects. Product services plug into the core through the registries described
below.

## Architecture

- Services use **NestJS** and **Fastify**. The Admin gateway uses **Hive Gateway** to serve the
  composed GraphQL schema.
- In local development, `bootstrap` runs the `monolith` runtime defined in `zaytra.yml`. It combines
  API, worker, and scheduler roles in one process. The `runtimes` configuration also supports
  separate processes for these roles.
- **DBOS** runs durable commands and background work. **PostgreSQL** stores business data, an
  S3-compatible store (RustFS locally) keeps files, and **Redis** enforces rate limits for the Apps
  HTTP ingress.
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

Read the [upgrade guide](UPGRADING.md) before connecting a beta installation to PostgreSQL.

Use Node.js 24.x from 24.11.0, 22.x from 22.23.5 or 26 and newer, Yarn 4.10.3 (pinned in
`package.json`), and Docker with Compose. Use npm 11 to test the published packages. The root
`docker-compose.yml` starts PostgreSQL 18, RustFS (S3-compatible storage), Redis with an
Upstash-compatible REST API, and Mailpit.

1. Install dependencies and start local infrastructure:

   ```bash
   corepack enable
   yarn install --immutable
   yarn --cwd admin install --immutable
   docker compose up -d
   ```

2. Follow [Local IAM configuration](#local-iam-configuration) before the first start or after
   updating an existing checkout. Check the connection details in the root `.env` against the
   [sample file](.env.example). `zaytra.yml` interpolates environment variables as described in the
   [bootstrap configuration guide](specs/docs/configuration/bootstrap-config.md).

3. Apply migrations and start the local runtime:

   ```bash
   yarn zaytra db migrate
   yarn zaytra build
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

## Local IAM configuration

`zaytra create` generates private `.env` and `.env.admin` files for a new client project. For a
fresh monorepo checkout, run this once from the repository root after installing dependencies. It
uses the same development secret generator and refuses to replace either file.

```sh
node --import tsx --input-type=module <<'JS'
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { developmentSecrets, renderDotenv } from "./packages/cli/src/scaffold/env.ts";

if (existsSync(".env") || existsSync(".env.admin")) throw new Error("Local configuration already exists");
const { ADMIN_AUTH_ACTIVE_COOKIE_KID, ADMIN_AUTH_COOKIE_KEYS, ...iam } = developmentSecrets();
const options = { flag: "wx", mode: 0o600 };
writeFileSync(".env", renderDotenv(readFileSync(".env.example", "utf8"), iam), options);
writeFileSync(".env.admin", renderDotenv("", {
  ADMIN_AUTH_CLIENT_SECRET: iam.ADMIN_AUTH_CLIENT_SECRET,
  ADMIN_AUTH_ACTIVE_COOKIE_KID,
  ADMIN_AUTH_COOKIE_KEYS,
}), options);
JS
```

### Existing checkout

Keep existing secrets. Before `yarn zaytra dev`, add any missing settings to the files below and
restrict both files to mode `0600`. Use a fresh local database for the realm installation. The
identity migrations refuse populated legacy tables.

- In `.env`, set `ADMIN_AUTH_CLIENT_SECRET` to 32 random bytes encoded as base64url and
  `ADMIN_AUTH_CALLBACK_URLS='["http://localhost:8080/api/auth/callback"]'`. Keep
  `IAM_REQUIRE_EMAIL_VERIFICATION=false` for the local signup flow. Check the IAM root key and Admin
  context settings in [`.env.example`](.env.example).
- In `.env.admin`, copy the same `ADMIN_AUTH_CLIENT_SECRET`. Set
  `ADMIN_AUTH_ACTIVE_COOKIE_KID=local-cookie-v1` and `ADMIN_AUTH_COOKIE_KEYS` to a JSON object whose
  `local-cookie-v1` value contains a separate random 32-byte key encoded as base64. Only the Admin
  server needs the cookie key.

Keep these values across restarts. IAM checks the client secret, callback URLs and verification
policy against the stored platform configuration before becoming ready. Never commit either file.

### Optional local email with Mailpit

Local signup and project creation work without SMTP. To verify an address for an invitation or
instance ownership, start `docker compose up -d mailpit`, set all three variables in `.env` and
restart IAM. The local exception applies only to loopback SMTP in development. Set
`IAM_PLATFORM_EMAIL_NAME` to override the display name. IAM requires TLS with certificate
verification and a public destination for a non-local SMTP server. When verification is mandatory,
IAM checks the SMTP connection before reporting readiness.

Run IAM with the scheduler and worker roles so committed messages can leave the outbox. Both the
platform sign-in flow and the email verification operations use the same system sender. Failed
attempts are retried with the same ticket until the attempt limit or expiry. Application messages
continue to require a project and a matching Notifications provider.

```dotenv
IAM_PLATFORM_SMTP_URL=smtp://127.0.0.1:1025
IAM_PLATFORM_EMAIL_FROM=accounts@example.test
IAM_LOCAL_MAILPIT=true
```

After registering the user, request a code for their current address. Open
[Mailpit](http://localhost:8025) and use the single-use code within 15 minutes. The local flow uses
the IAM API directly.

```sh
curl --json '{"email":"owner@example.test"}' http://127.0.0.1:10010/auth/platform/email/request
curl --json '{"code":"<code-from-mailpit>"}' http://127.0.0.1:10010/auth/platform/email/confirm
```

Verification makes an active platform account eligible for an invitation or an explicit grant.

### Initial instance Owner

Use the verified platform user's global ID from Admin. The trusted launcher must supply
`IAM_OPERATOR_ID` for the operator running this command. Run it once, before an Owner exists.

```sh
yarn zaytra iam bootstrap-owner --user-id '<platform-user-global-id>'
```

See the
[instance Owner bootstrap rules](specs/docs/adrs/iam-authentication-storage.md#initial-instance-owner).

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

The local `monolith` runtime includes `apps`, `audit`, `billing`, `events`, `iam`, `media`,
`notifications`, `operations` and `workflow-control`. The authoritative service and role list is in
the `runtimes` section of [`zaytra.yml`](zaytra.yml).

## Documentation and changes

Before changing behavior, read the relevant
[architecture and implementation documentation](specs/docs/) and
[canonical contracts](specs/canonical/). Every business rule in a canonical specification is linked
to at least one acceptance scenario. Follow [`specs/AGENTS.md`](specs/AGENTS.md) and
[`specs/docs/AGENTS.md`](specs/docs/AGENTS.md) when editing those documents.

Licensed under the [Apache License 2.0](LICENSE).
