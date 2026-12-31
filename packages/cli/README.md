# @zaytra/cli

Zaytra project CLI: project and unit creation, codegen, build, migrations, dev, admin modules,
image. Versioned independently; the `zaytra` package depends on the exact CLI version it works with.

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

`npx zaytra` resolves to the `zaytra` package, whose `zaytra` command runs this CLI, so `create`
works before a project exists. Inside the project the same command runs the project's `@zaytra/cli`.

| Command                                    | What it does                                                  |
| ------------------------------------------ | ------------------------------------------------------------- |
| `npx zaytra create <dir>`                  | New project with a fixed structure                            |
| `zaytra add service\|app\|admin`           | Unit from a template and its registration in `zaytra.yml`     |
| `zaytra codegen`, `zaytra admin codegen`   | GraphQL types of units and admin module operations            |
| `zaytra build [--image]`                   | Build units into `.zaytra/build/` or the project Docker image |
| `zaytra schema build`                      | Platform and project supergraph                               |
| `zaytra db migrate`                        | Platform migrations, then project services and Apps           |
| `zaytra specs sync`                        | Refresh platform specs                                        |
| `zaytra specs validate`, `zaytra validate` | Check contracts and validate the project                      |
| `zaytra dev`                               | Build with change watching and backend startup                |

## Service on `defineService`

```bash
npx zaytra add service reports
npx zaytra codegen -s reports
npx zaytra db migrate -s reports
npx zaytra build
npx zaytra schema build
```

The template creates the `src/service.ts` settings (`defineServiceOptions` from `zaytra/service`),
the `src/use-cases/GetStatus.ts` operation, models, SDL and a `QueryResolver` for
`query { reportsStatus }`. Restart the backend and edge, then run the query with a selected project.
Bootstrap manages the DB, the context, component registration, Admin GraphQL and shutdown. `codegen`
creates `#service` and the declaration; `validate` checks that the artifacts are up to date.
`src/generated/` is not edited by hand. Built-in services continue to use the Nest entry.

E2E and running in both topologies remain a separate acceptance step; a successful build does not
replace it.
