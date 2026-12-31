---
tags:
  - admin
  - cli
  - module-federation
  - rspack
---

# Project admin modules: `zaytra admin build`, `dev`, `codegen`

Client admin modules are Module Federation remotes that the prebuilt shell from the `zaytra` package
loads without a rebuild. The CLI builds them with Rspack's Module Federation plugin and writes
`.zaytra/build/admin/extensions.json`; the `apps` service merges this file with
`contributions.adminUi` and the Apps manifest and serves it to the shell through the
`adminExtensions` query (D11 in [[specs/docs/adrs/framework-distribution]]). The module description
contract is `@zaytra/admin-contract`; the SDK for module code is `zaytra/admin`.

Code: `packages/cli/src/admin/`, commands in `packages/cli/src/commands/admin.ts`.

## User permission checks

Use `const { allowed, loading, error } = usePermission("project.bookings", "write")` from
`zaytra/admin` to decide whether to render a control. For an on-demand check, await
`sdk.checkPermission(resource, action)`. Both use the current tenant surface. Operator modules
use operator capabilities. Keep `useGrantedScopes` for installation scopes and enforce all writes
on the server.

## Module structure

| Path                                    | What it is                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------- |
| `admin/<module>/extension.ts`           | Service module. The `service` field is required and names the owner service |
| `apps/<code>/admin/extension.ts`        | Project App UI. The module name is the App code; `service` is not set       |
| `<module dir>/locales/<lang>.json`      | Module message catalogs                                                     |
| `<module dir>/**/*.graphql`             | Module GraphQL operations                                                   |
| `<module dir>/__generated__/graphql.ts` | Operation types and `TypedDocumentNode`, written by `zaytra admin codegen`  |

Only a directory with `extension.ts` counts as a module; other directories in `admin/` are skipped.
The module name is kebab-case and unique across `admin/*` and `apps/*/admin`: it is also the URL
segment of the extension page and part of the remote name (`adminRemoteName`:
`zaytra_service_<module>`, `zaytra_app_<code>`).

In the framework monorepo (`packages/zaytra` at the root) the `admin/` directory is the shell itself
(`admin-next-shell`), so the CLI does not scan it; platform UI Apps are built into the shell
(`local:`). Only `apps/*/admin/extension.ts` is scanned.

### `extension.ts`

```ts
import { defineAdminModule } from "zaytra/admin";

export default defineAdminModule({
  service: "billing",
  exposes: {
    "./page": "./src/page.tsx",
    "./settings-tab": "./src/settings-tab.tsx",
  },
  extension: {
    displayName: "Billing",
    page: { module: "./page" },
    navigation: [{ id: "invoices", label: "Invoices", domain: "billing" }],
    slots: [
      {
        id: "billing-settings",
        slot: "project.settings.tabs",
        module: "./settings-tab",
        label: "Billing",
      },
    ],
  },
});
```

- The export is `export default`. esbuild bundles the file into a temporary ESM in
  `.zaytra/admin/<module>/` and imports it; relative imports are inlined, third-party packages are
  resolved from the project root. In the config, `zaytra/admin` (and `@zaytra/admin-contract`) is
  replaced with a Node stub: `defineAdminModule` and the contract constants are available, but the
  SDK's React components and hooks are not.
- The value is validated by `AdminModuleConfigSchema`: an unknown slot, a duplicate id, or a page,
  modal or slot module without an entry in `exposes` is a build error with the file path.
- `exposes` paths are relative to the module directory; the file must exist and lie inside the
  directory.
- The owner must exist: a service in the project's `services/` or in the `zaytra` package's
  `platform.json`, an App in the project's `apps/<code>/app.manifest.ts` or in `platform.json`.

### Locales

The module's `locales/` directory contains `<lang>.json` files (`en.json`, `en-GB.json`,
`pt-BR.json`; the code is validated the same way as the `locales` field in `extensions.json`). Each
file is a flat JSON object `id → ICU message`. Other files in `locales/` and nested objects are a
build error.

When catalogs are present, the CLI generates `.zaytra/admin/<module>/locales.mjs` and adds it to
`exposes` as `ADMIN_LOCALES_MODULE` (`./__zaytra_locales`). The module's `default` is
`(locale) => Promise<Record<string, string>>`, as expected by
`admin/src/domains/apps/runtime/extension-localization.tsx`; each language is a separate chunk, an
unknown language yields an empty catalog. The list of languages goes into `extensions.json`
(`locales`) and into the descriptor.

## Service placements without a project

SDK 4 exposes `useProjectContext()` and `useOrganizationContext()`. For a module shared by multiple
surfaces, narrow `useAdminContext().scope` first. The GraphQL client of the mounted surface uses its
own session and target. A change of selection disposes the previous module scope. Project modals and
navigation require a project.

A service module may expose several scopes in one build. Apps keep project placements only. For
`workspace.organization.sections` and `workspace.organization.tabs` declare `requiredPermissions`
with organization resources or `ownerOnly: true`. Enforce the corresponding rights in every resolver
independently.

```ts
const slots = [
  {
    id: "invoices",
    slot: "workspace.organization.tabs",
    label: "Invoices",
    module: "./invoices",
    requiredPermissions: [{ resource: "org.billing", action: "read" }],
  },
];
```

See [[specs/docs/architecture/limits-and-billing|Limits and customer billing]] for the optional
account recovery binding.

## `zaytra admin build`

For each module:

1. load and validate `extension.ts`, check the owner, discover locales;
2. build with rspack into `.zaytra/build/admin/<module>/`. Before the build, only the files of the
   previous build remain in the directory (what its `mf-manifest.json` lists, plus the assets of its
   chunks), so after a deployment the current and one previous generation are available: a tab
   opened before the deployment can still load its chunks;
3. `mf-manifest.json` is normalized (the `shared`, `exposes`, `remotes` lists are sorted by `id`:
   rspack emits shared in a nondeterministic order) and hashed: `contentHash` is the SHA-256 of its
   bytes in hex, as the shell's `register-remote.ts` checks;
4. write to `extensions.json`: `module`, `owner`, `remote.manifestUrl`
   (`/_zaytra/admin/modules/<module>/mf-manifest.json`, served by the launcher ingress, D12),
   `remote.contentHash`, `locales`, `extension`.

`extensions.json` is written in full for all project modules (atomically, via rename) and validated
by `AdminExtensionsManifestSchema` from `@zaytra/service-config/platform`, the same schema the
`apps` service reads it with. A project without modules gets an empty list. The
`.zaytra/build/admin/<module>/` directories of removed modules are deleted.

The rspack config started from the spike R8 config:

- The built-in `container.ModuleFederationPlugin` uses `adminRemoteName`, `manifest: true` and
  `output.publicPath: "auto"`. The CLI resolves `@module-federation/runtime-tools` from its own
  dependencies so projects do not need to install additional build plugins.
- shared is `ADMIN_SHARED_MODULES` from `admin/src/sdk/shared.ts` (the public API of `zaytra/admin`)
  with `singleton: true`, `import: false` and `requiredVersion: ^<shell version>` from
  `ADMIN_SHARED_VERSIONS`. The remote ships no copies of React, Apollo, `react-intl`,
  `react-hook-form`, `zaytra/admin` and fails immediately if the shell did not provide a module. The
  CLI embeds the same list source as the shell, so the CLI must be the version `zaytra` requires;
- `builtin:swc-loader` with the automatic JSX runtime: `react/jsx-runtime` is bundled into the
  remote, so `react` must be installed in the project, with the same major as the shell's React (the
  element format is stable within a major); `zaytra admin build` and `admin dev` check this before
  building. Packages referenced by the `zaytra/admin` types (`@apollo/client`, `react-intl`,
  `react-hook-form`, `ag-grid-*`, `@types/react`, `@graphql-typed-document-node/core`) are optional
  `peerDependencies` of the `zaytra` package with the shell's versions; the UI kit (`radix-ui`,
  `class-variance-authority`, `sonner`, `cmdk`, `react-day-picker`, `react-icons`) is bundled into
  `zaytra/admin` and its packages are regular dependencies of `zaytra` for the types;
- CSS (`css/auto`) and assets (`asset/resource`) use rspack's built-in types;
- in production all file names, including `remoteEntry`, contain `[contenthash:16]`, and the
  manifest lists all of them (`exposes[].assets.js.sync/async`, `metaData.remoteEntry.name`). So the
  manifest hash pins the whole remote, and a rebuild without changes yields the same `contentHash`.

Size: module chunks are kilobytes; `remoteEntry` contains the Module Federation runtime (about 115
KB of minified code per module).

## `zaytra admin dev`

```sh
zaytra admin dev [--port 3201] [--origin http://localhost:3201]
```

- Modules are built with rspack watch in `development` mode into the same
  `.zaytra/build/admin/<module>/`.
- A built-in HTTP server serves `.zaytra/build/admin/` at `http://localhost:<port>/<module>/...`
  with `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`.
- Dev descriptors are written to `.zaytra/build/admin/extensions.dev.json`; the build's
  `extensions.json` is not changed, so localhost URLs do not end up in the image. `manifestUrl`
  points to the dev server, `contentHash` is computed after every build, and the file is written
  after the first build of all modules and afterwards only when the hash changes.
- The dev file is read only when `ZAYTRA_ADMIN_DEV=1`. This variable is set by `zaytra dev` for the
  API and by the shell's `dev` script in the monorepo; when running the shell from the package
  (`zaytra-runtime`) it is set manually. The `apps` service takes descriptors from the dev file
  instead of `extensions.json`, and the shell adds its remote's origin to the allowed ones, so the
  dev origin is not added to `admin.asset_origins`. `--origin` sets the address under which the
  browser sees the dev server (container, tunnel).
- In dev, file names have no `[contenthash]`. Editing module code does not change
  `mf-manifest.json`, so the descriptor the `apps` service read at startup stays valid; a page
  reload picks up the new code. The hash changes only when `exposes`, shared or the set of chunks
  changes; then the CLI asks to restart the API (`zaytra dev`), because `apps` reads descriptors
  once at startup.

Limitations:

- No HMR: the remote is loaded by the shell's MF runtime without the rspack dev client; after a
  rebuild a page reload is required. Spike R8 did not test HMR.
- `zaytra admin dev` does not start the shell or the API: the API is started by `zaytra dev`.

## `zaytra admin codegen`

Each module's `*.graphql` (except `node_modules` and `__generated__`) →
`<module dir>/__generated__/graphql.ts` against the project's admin supergraph
`.zaytra/build/supergraph-admin.graphql`. Plugins `typescript`, `typescript-operations`,
`typed-document-node` with `onlyOperationTypes`, `useTypeImports` and the same scalars as
`zaytra e2e codegen`. A module without `*.graphql` is skipped.

Order: `zaytra codegen` (subgraph types) → `zaytra schema build` (supergraph) →
`zaytra admin codegen`. Documents are passed to `useAdminGraphql().query/mutate` or to the
`@apollo/client/react` hooks; the `TypedDocumentNode` type is imported from
`@graphql-typed-document-node/core` (a dependency of `@apollo/client`) as a type only.

The file is generated next to the module, not in `.zaytra/admin/graphql` as in the ADR: the module
imports documents by a relative path, just as `e2e/` scenarios import
`e2e/__generated__/graphql.ts`.

## Internal directories

| Path                                      | Contents                                                            |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `.zaytra/admin/<module>/`                 | Temporary ESM of `extension.ts`, generated `locales.mjs`            |
| `.zaytra/build/admin/<module>/`           | Built remote: `mf-manifest.json`, `remoteEntry`, chunks             |
| `.zaytra/build/admin/extensions.json`     | Descriptors of built modules for the `apps` service                 |
| `.zaytra/build/admin/extensions.dev.json` | `zaytra admin dev` dev descriptors (only with `ZAYTRA_ADMIN_DEV=1`) |
