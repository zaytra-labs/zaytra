# zaytra

The Zaytra platform in a single package: services, Apps, DBOS, gateway configuration, the
`zaytra-runtime` launcher, the `zaytra` CLI command and types for project code.

## New project

Use Node.js 24.x from 24.11.0, npm 11 and Docker with Compose. Node.js 22.x from 22.23.5 and Node.js
26 or newer are also supported. Compose starts PostgreSQL 18 and the local services. See the
[installation guide](https://zaytra.com/docs/start/installation/) for Yarn and pnpm.

```bash
npx zaytra@beta create my-saas
cd my-saas
docker compose up -d
npx zaytra db migrate
npx zaytra build
npx zaytra dev
```

Leave the backend running. Open a second terminal in `my-saas` and start the GraphQL gateway and
admin panel.

```bash
ZAYTRA_MODE=edge npx zaytra-runtime
```

Open [localhost:8080](http://localhost:8080), register, complete your profile and create an
organization and a project. Keep the generated `.env` and `.env.admin` private.

Moving from an earlier beta requires fresh workflow storage. Read the
[upgrade guide](https://github.com/zaytra-labs/zaytra/blob/main/UPGRADING.md) before connecting to
an existing database.

The `zaytra` command runs `@zaytra/cli` of the exact version this package depends on. Inside a
project it runs the project's `@zaytra/cli`.

## Installation

```bash
npm install zaytra @nestjs/common @nestjs/core drizzle-orm graphql reflect-metadata zod
```

TypeScript needs `@types/node`. The `zaytra/eslint` entry point requires ESLint 9.

## Subpath

| Import                                                        | Purpose                                                          |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `zaytra/service`                                              | `defineService`, factories and base classes for new services     |
| `zaytra/runtime`                                              | Service decorators, broker, `emitEvent`                          |
| `zaytra/workflow`, `zaytra/dbos`                              | Workflows and the DBOS SDK                                       |
| `zaytra/limits`                                               | Limit definitions and local policy enforcement                   |
| `zaytra/admin`                                                | Admin module SDK, UI components and scoped hooks                 |
| `zaytra/config`                                               | `zaytra.yml` configuration and declarations                      |
| `zaytra/context`, `zaytra/rbac`                               | Request context and authorization                                |
| `zaytra/events`, `zaytra/broker`                              | Public events and broker contracts                               |
| `zaytra/graphql`, `zaytra/drizzle`                            | GraphQL subgraph, Global ID, Drizzle queries                     |
| `zaytra/observability`                                        | Logs, metrics, Sentry                                            |
| `zaytra/reference-data`, `zaytra/rich-text`, `zaytra/app-sdk` | Reference data, rich text, Apps SDK                              |
| `zaytra/safe-http`, `zaytra/rate-limit`, `zaytra/phone`       | Outbound HTTP to third-party URLs, request limits, phone numbers |
| `zaytra/eslint`, `zaytra/tsconfig`                            | ESLint and TypeScript configurations                             |

Internal platform packages (`@zaytra/*`) are bundled into the package; import only the `zaytra/*`
subpaths. Type registries are extended via a subpath:

```ts
declare module "zaytra/rbac" {
  interface RbacResourceRegistry {
    "project.invoices": true;
  }
}
```

Use [@zaytra/auth](https://www.npmjs.com/package/@zaytra/auth) in the customer application for
embedded sign-in. Its React components and server handler ship separately.

## New services

`npx zaytra add service <name>` creates a service on `defineService`. Settings are exported from
`src/service.ts` via `defineServiceOptions` from `zaytra/service`. Components are discovered by the
CLI; `npx zaytra codegen` generates the declaration, the entry and the typed `#service` facade.
Built-in services keep their Nest modules. Both formats are loaded by the same bootstrap, so
platform services do not need to be migrated in order to use `defineService`.

## TypeScript and ESLint

```json
{ "extends": "zaytra/tsconfig", "include": ["src"] }
```

```js
// eslint.config.js
export { default } from "zaytra/eslint";
```

## Running

`zaytra-runtime` reads the project's `zaytra.yml` (or `CONFIG_FILE`) and, depending on `ZAYTRA_MODE`
(`all`, `backend`, `gateways`, `admin`, `edge`), starts the backend, the gateway and Admin.

```bash
npx zaytra-runtime
```

## License

Apache-2.0. DBOS Transact is an external MIT-licensed dependency.
