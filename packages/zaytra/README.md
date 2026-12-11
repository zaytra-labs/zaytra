# zaytra

The Zaytra platform in a single package: services, Apps, DBOS, gateway configuration, the
`zaytra-runtime` launcher, the `zaytra` CLI command and types for project code.

## New project

Use Node.js 22.18+ and Docker with Compose. Compose starts PostgreSQL 18 and the local services. Use
npm 11, Yarn or pnpm. With npm 10, follow the
[installation guide](https://zaytra.com/docs/start/installation/) to avoid missing dependencies.

```bash
npx zaytra create my-saas
cd my-saas
docker compose up -d
npx zaytra db migrate
npx zaytra dev
```

Leave the backend running. Open a second terminal in `my-saas` and start the GraphQL gateway and
admin panel.

```bash
ZAYTRA_MODE=edge npx zaytra-runtime
```

Open [localhost:8080](http://localhost:8080), create an account and select a project.

The `zaytra` command runs `@zaytra/cli` of the exact version this package depends on. Inside a
project it runs the project's `@zaytra/cli`.

## Installation

```bash
npm install zaytra @nestjs/common @nestjs/core drizzle-orm graphql reflect-metadata
```

Node.js 22.18 or newer is required. TypeScript needs `@types/node`, `zaytra/eslint` needs
`eslint` 9.

## Subpath

| Import                                                        | Purpose                                                          |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `zaytra/service`                                              | `defineService`, factories and base classes for new services     |
| `zaytra/runtime`                                              | Service decorators, broker, `emitEvent`                          |
| `zaytra/workflow`, `zaytra/dbos`                              | Workflows and the DBOS SDK                                       |
| `zaytra/config`                                               | `zaytra.yml` configuration and declarations                      |
| `zaytra/context`, `zaytra/rbac`                               | Request context and authorization                                |
| `zaytra/events`, `zaytra/broker`                              | Public events and broker contracts                               |
| `zaytra/graphql`, `zaytra/drizzle`                            | GraphQL subgraph, Global ID, Drizzle queries                     |
| `zaytra/cache`, `zaytra/observability`                        | Cache, logs, metrics, Sentry                                     |
| `zaytra/reference-data`, `zaytra/rich-text`, `zaytra/app-sdk` | Reference data, rich text, Apps SDK                              |
| `zaytra/safe-http`, `zaytra/rate-limit`, `zaytra/phone`       | Outbound HTTP to third-party URLs, request limits, phone numbers |
| `zaytra/eslint`, `zaytra/tsconfig`                            | ESLint and TypeScript configurations                             |

Internal platform packages (`@zaytra/*`, `@dbos-inc/*`) are bundled into the package; import only
the `zaytra/*` subpaths. Type registries are extended via a subpath:

```ts
declare module "zaytra/rbac" {
  interface RbacResourceRegistry {
    "project.invoices": true;
  }
}
```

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

Apache-2.0. The bundled DBOS Transact is distributed under MIT; its license is in
`dist/dbos/LICENSE`.
