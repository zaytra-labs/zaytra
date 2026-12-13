# Known issues

Defects and sharp edges seen while verifying these skills on `zaytra@0.1.0-beta.4`; check each one
against the installed version before working around it. Each entry says what you see and what to do.
Do not hide framework defects with workarounds that change product behaviour; report them in the
hand-over.

| ID  | What you see                                                                                                                                                                   | What to do                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| K1  | `npm install` with npm 10 (the one shipped with Node 22) fails on the `better-auth` peer set or loses nested dependencies; `npx zaytra create` installs with the npm on `PATH` | install with `npx -y npm@11 install`; create with `--no-install` and install with npm 11 (`zaytra-saas-app`, Phase 2)                                        |
| K3  | `npx zaytra build -s <name>` fails on another service that was never generated                                                                                                 | run `npx zaytra codegen` once after all `add service` commands                                                                                               |
| K4  | Rows from `createRelayQuery()` carry timestamps as Postgres text, although the types say `Date`                                                                                | convert them with `new Date(value)` in the repository (see `zaytra-service`, section 2)                                                                      |
| K5  | `zaytra build` fails with TS7031 in admin column callbacks                                                                                                                     | annotate `valueFormatter`, `cellRenderer`, `onCellClicked` parameters; `DataGrid<T>` does not type them                                                      |
| K6  | A new admin module does not show up in the shell                                                                                                                               | restart `npx zaytra dev` after the first `admin build`: the `apps` service reads descriptors once at startup                                                 |
| K7  | `context.workflows` is undefined in a resolver                                                                                                                                 | start workflows from a command use case with `this.workflows`                                                                                                |
| K8  | Project specs stay `draft`                                                                                                                                                     | an accepted scenario needs a test that names its ID, and the project template has no test runner; leave specs `draft` unless the user asked for tests        |
| K9  | Role checks always pass in smoke tests                                                                                                                                         | users on `iam.super_admin_domains` (`example.com` in the dev config) are super admins; sign members up on another domain (`zaytra-smoke-testing`, section 2) |

The list is updated together with the skills in the `zaytra` package. An entry is removed when the
framework release it belongs to fixes the defect.
