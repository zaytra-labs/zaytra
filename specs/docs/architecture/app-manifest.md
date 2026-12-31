---
tags:
  - architecture
  - apps
related:
  - specs/docs/adrs/decisions
  - specs/docs/architecture/multi-tenancy
---

# Apps: boundaries and manifest fields

## Purpose

This document defines the App boundary for integrations with external providers and the semantics of
every `app.manifest.ts` field.

The canonical contract is in `packages/app-sdk/src/index.ts` — the shared `AppManifestV2` schema. If
the documentation disagrees with the TypeScript/Zod contract, the contract is the source of truth.

## Architectural boundary

The following rule applies:

> One external provider with independent credentials and lifecycle — one App.

Different providers should not be combined into one runtime App. Such a combination couples the
credentials, versions, health, permissions, installation, and disabling of independent integrations.
Shared technical code is extracted into shared packages, but this does not change the installation
boundary.

## Full `AppManifestV2` reference

A manifest is created with `defineAppManifest`. The schema is strict: unknown fields are not
allowed.

| Field           | Type                       | Required | Semantics and constraints                                                                                                                                                |
| --------------- | -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion` | `2`                        | required | Manifest structure version. New Apps use only `2`. This is not the App version.                                                                                          |
| `code`          | `string`                   | required | Stable machine identifier of the App. Format: lowercase kebab-case, starting with a letter; regex `^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`. It is not renamed between releases. |
| `version`       | `string`                   | required | App build version in SemVer, for example `1.0.0` or `1.2.0-beta.1`.                                                                                                      |
| `displayName`   | `string`                   | required | Non-empty display name for the Admin UI and the Apps catalog. Leading and trailing whitespace is trimmed.                                                                |
| `description`   | `string`                   | required | Non-empty short description of the integration's purpose. It must describe the user benefit, not the internal implementation.                                            |
| `icon`          | `AppIcon`                  | required | App icon for the Admin UI. Fields are described below.                                                                                                                   |
| `http`          | `{ public: boolean }`      | required | Whether the App has a public HTTP surface. With `public: true`, `lifecycle.endpointChangedAction` is required; with `false` it is not allowed.                           |
| `lifecycle`     | `AppLifecycle`             | required | Names of the workflows/actions implementing the installation lifecycle and readiness. Fields are described below.                                                        |
| `permissions`   | `string[]`                 | optional | Outbound contracts the App asks permission to call. Defaults to `[]`. This is an allowlist of requested scopes, not a fact of granted access.                            |
| `capabilities`  | `AppCapability[]`          | optional | Capabilities and routes the App provides to the platform. Defaults to `[]`. Capability fields are described below.                                                       |
| `graphql`       | `AppGraphQLManifest`       | optional | The App's GraphQL surfaces. Defaults to `{ admin: false }`.                                                                                                              |
| `secrets`       | `AppSecrets`               | required | Ownership of installation secrets. Fields are described below.                                                                                                           |
| `admin`         | `AdminExtensionDefinition` | optional | App UI embedded in the admin shell. Only for platform Apps; described below.                                                                                             |

### `icon`

| Field      | Type     | Required | Semantics and constraints                                                                                                        |
| ---------- | -------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `icon.url` | `string` | required | Non-empty URL up to 2048 characters. Bundled Apps use a stable path such as `/app-icons/mailer.svg`.                             |
| `icon.alt` | `string` | required | Non-empty alternative text up to 255 characters. Describes the brand or App and does not repeat decorative details of the image. |

### `lifecycle`

The `readinessAction` and `checkReadinessAction` fields are required; the other lifecycle fields are
optional. Each field contains the non-empty name of a registered workflow or action. The name in the
manifest must exactly match the name registered by the App through the broker.

| Field                             | Executor | Semantics                                                                                                                                |
| --------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `lifecycle.installWorkflow`       | workflow | Installation and initial setup of the App for a specific project. Receives the installation configuration and runs durably.              |
| `lifecycle.updateWorkflow`        | workflow | Moves an existing installation to the `version` of the current manifest and applies the new configuration.                               |
| `lifecycle.suspendAction`         | action   | Temporarily stops use of the installation without deleting its data and secrets.                                                         |
| `lifecycle.resumeAction`          | action   | Resumes a previously suspended installation.                                                                                             |
| `lifecycle.uninstallWorkflow`     | workflow | Durable cleanup when the installation is removed. Must not delete data of other Apps or projects.                                        |
| `lifecycle.readinessAction`       | action   | Reads the stored configuration readiness of each capability: status, reason, mode, revision, and check time. Makes no external requests. |
| `lifecycle.checkReadinessAction`  | action   | Explicit authorized check of the current configuration. External checks are performed only here.                                         |
| `lifecycle.healthAction`          | action   | Health check of a specific installation and its dependency on the provider API. Does not replace the App's process-level health.         |
| `lifecycle.endpointChangedAction` | action   | Notifies the App that the installation's public HTTP endpoint has changed. Required only with `http.public: true`.                       |

Workflows are used for install/update/uninstall because these operations can be long-running and
require durable execution. Suspend/resume/health are actions and must complete quickly.

### `permissions`

Each array element is a fully qualified outbound contract or an allowed service scope. An App may
call another service's contract only when the permission is both:

1. declared in the manifest;
2. granted to the specific installation as a `grantedScope`.

Calls within the App's own namespace `apps.<app-code>.*` do not require an outbound permission. The
minimal set of permissions should be requested.

### `capabilities[]`

One App may declare several capabilities of the same provider. Each array element has the following
fields.

| Field                           | Type                      | Required | Semantics                                                                                                                                          |
| ------------------------------- | ------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `capabilities[].key`            | `string`                  | required | Stable platform capability contract, for example `notifications`. This is not the `appCode` and not an arbitrary provider name.                    |
| `capabilities[].assignmentMode` | `"project" \| "resource"` | optional | Route assignment scope. If absent, `project` is used.                                                                                              |
| `capabilities[].routingMode`    | `"single" \| "broadcast"` | required | Discovery cardinality. `single` means selecting one route; `broadcast` lets the caller list the routes and call each one.                          |
| `capabilities[].operations`     | `Record<string, string>`  | required | Mapping `platform operation contract -> App action`. The key is the operation name expected by the platform; the value is a registered App action. |

`assignmentMode: "project"` means the capability is available to the installation within the
project. `assignmentMode: "resource"` requires an explicit assignment to a platform resource.

The `notifications` capability must have `routingMode: "broadcast"`. Its operations: `deliver` —
delivering a message through the provider, `getCapabilities` — supported channels and limits.

Declaring an optional operation as a "not supported" stub is not allowed. Lack of support is
expressed by the absence of the field.

### `graphql`

| Field           | Type      | Default | Semantics                                                                                                       |
| --------------- | --------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| `graphql.admin` | `boolean` | `false` | The App provides its own Admin GraphQL schema extension and registered handlers, for example a settings screen. |

### `admin`

Description of the App's admin extension under the `@zaytra/admin-contract` contract
(`AdminExtensionDefinitionSchema`): `displayName`, `description`, `icon`, `sdkVersionRange`, `page`,
`navigation`, `modals`, `slots`, and `requiredPermissions` (the user's RBAC permissions in the
project). The field is set only on a platform App whose UI is embedded in the admin shell as a local
module (`zaytra-smtp`): the `apps` service returns it via the `adminExtensions` query with remote
`local:<code>`, and the exposed `page`, `modals`, and `slots` modules match the module's local
registration in the shell. The description's `icon` has no default in the contract; if it is not
set, the descriptor gets the manifest's `icon`.

A project App's UI lives in `apps/<code>/admin/` (`extension.ts`) and is built by
`zaytra admin build` into `.zaytra/build/admin/extensions.json`; the `admin` field is not set on
such an App. An `admin` field on a project App without a built module is skipped at startup with a
warning, while an App with both an `admin` field and a built module stops startup. An App extension
is visible to a user only when there is an active installation in the project and the user has all
`requiredPermissions`; the installation's scopes arrive in the descriptor as `grantedScopes`. The
field exists only in `schemaVersion: 2`.

### `secrets`

`secrets.adminWritable` lists the names of secrets managed by the platform: an authorized Admin can
set and replace them through the shared secret write operation. All other names belong to the App
and are written only through staging and activation of immutable generations; a shared write of such
names is rejected. Names match `APP_SECRET_NAME_PATTERN`, there are at most 32 of them, and they are
unique.

## Manifest example

```ts
import { defineAppManifest } from "@zaytra/app-sdk";

export const smtpManifest = defineAppManifest({
  schemaVersion: 2,
  http: { public: false },
  code: "zaytra-smtp",
  version: "1.0.0",
  displayName: "Mailer",
  description: "Deliver email through configurable SMTP provider connections.",
  icon: { url: "/app-icons/mailer.svg", alt: "Mailer" },
  lifecycle: {
    readinessAction: "readiness",
    checkReadinessAction: "checkReadiness",
    installWorkflow: "install",
    updateWorkflow: "update",
    suspendAction: "suspend",
    resumeAction: "resume",
    uninstallWorkflow: "uninstall",
    healthAction: "health",
  },
  permissions: [],
  capabilities: [
    {
      key: "notifications",
      routingMode: "broadcast",
      assignmentMode: "project",
      operations: { deliver: "deliver", getCapabilities: "getCapabilities" },
    },
  ],
  graphql: { admin: true },
  secrets: { adminWritable: ["smtpPassword"] },
  admin: {
    displayName: "Mailer",
    page: { module: "./Page", defaultPath: "connections" },
    modals: [{ id: "smtp.connection.create", module: "./CreateSmtpConnectionModal" }],
    requiredPermissions: [{ resource: "project.apps", action: "read" }],
  },
});
```

## Review checklist

- `code` corresponds to a single external provider and does not change between versions.
- `code` matches the App directory name (`apps/<code>/`), and `app.manifest.ts` exports exactly one
  manifest; otherwise `zaytra build` fails.
- `version` is valid SemVer.
- The icon exists, and `alt` is meaningful on its own.
- Every lifecycle/action name is registered by the App runtime.
- `permissions` contains no scopes the App does not use.
- Every operation refers to an actually registered action.
- Unsupported optional operations are absent.
- Secrets are not in the manifest, configuration, logs, or provider account snapshots; they belong
  to the installation secret store.
- `graphql.admin` is enabled only when the corresponding schema and handlers exist.
- `admin` is set only on a platform App with UI embedded in the shell; its modules and modal ids
  match the module's local registration.

## Approval and withdrawal

In staging and production Apps starts an enabled App only when `services.apps.applications.<code>`
has an `approval` for the version in its manifest. The approval names the owner, the supplier and the
data that the provider receives. It lists every entry of `permissions` in the manifest, if there are
any. A new version needs a new approval. At startup the runtime logs the
inventory of its Apps with their owners and permissions.

```yaml
services:
  apps:
    applications:
      acme-crm:
        enabled: true
        approval:
          owner: sales-platform
          supplier: Acme Inc.
          version: 2.1.0
          data: contact name and email address
```

To remove an App, uninstall its installations in Admin first. When there is no time for that, set
`enabled: false` and `withdrawn: true` and deploy. The runtime then deletes the stored secrets of all
installations of this App. Deleting them does not disable the credentials at the provider, so revoke
them there too.

## Configuration readiness

Readiness is separate from the installation lifecycle, technical health, and domain account
activation. The application stores the results of checking its own configuration and exposes them
through `readinessAction` in the `AppCapabilityReadinessSchema` shape. Apps reads the result for a
specific installation and capability and checks the tenant and the accepted manifest. No separate
copy is stored in Apps: the projection reads the application's current revision, which rules out
desynchronization between two sources.

Changes to keys, settings, and version are reflected on the next read. A GET/GraphQL readiness read
does not start an external check; such a check is performed by the configuration's domain workflow.
An unfinished secret rotation does not replace the readiness of the still-active configuration. A
server-side check before connecting is mandatory.

Admin displays the reason for not being ready and a link to the App settings, blocks connecting when
the status is anything other than READY, and uses the returned mode.

The contract is mandatory for all bundled Apps. The SDK's `registerAppReadiness` registers the read
with `readOnly: true` and a separate check command with `project.apps:write` authorization. Apps
checks the tenant and passes the verified user into the command context. Calling the check from an
App through the platform broker is not allowed. Admin calls `appInstallationCheckReadiness`, then
re-reads the status.

`capability: null` denotes the installation as a whole; other values are taken from the accepted
manifest, including capabilities without an assigned route. Overall READY requires READY for all
capabilities. For SMTP, the active connection and local validity of parameters and credentials are
checked. These local checks do not promise network reachability. Applications without required
settings explicitly return READY with the application version revision. Reading the status makes no
external requests. A failure of any capability must not turn into an overall READY.
