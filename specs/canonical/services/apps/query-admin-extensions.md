---
id: "aex1"
type: feature
title: "Admin API query `Query.adminExtensions`"
status: verified
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
api:
  - Query.adminExtensions
implementation:
  - services/apps/src/control-plane/AppsPlatformActions.ts
  - services/apps/src/api/graphql-admin/contextMiddleware.ts
  - services/iam/src/api/graphql-ops/server.ts
  - services/apps/src/api/graphql-admin/schema/admin-extension.graphql
  - services/apps/src/admin-extensions/AdminExtensionCatalog.ts
  - services/apps/src/admin-extensions/loadAdminExtensionCatalog.ts
  - services/apps/src/resolvers/admin/QueryResolver.ts
  - packages/service-config/src/admin-extensions.ts
  - packages/admin-contract/src/schema.ts
  - packages/app-sdk/src/index.ts
related_adrs:
  - "[[specs/docs/adrs/framework-distribution]]"
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
  - admin-extensions
---

## Requirements

### BR-aex1 — The extension catalog is assembled from three sources, and each module has one source

The admin extension catalog must be assembled at Apps API startup from the `contributions.adminUi`
of service declarations, the `admin` field of the manifests of enabled Apps, and the project's built
modules in `.zaytra/build/admin/extensions.json`. Each module must have exactly one source: a
service module declared both in `contributions.adminUi` and in `extensions.json`, an App with an
`admin` field and a built module, and a service module name that matches another module or an App
code must stop startup with a message that names both sources. A module from `extensions.json` whose
owner is listed in neither the platform manifest nor the project manifest must stop startup; a
module of a service not configured in the deployment, or of an App not enabled in
`services.apps.applications`, must be skipped. An App module in `extensions.json` must be named
after the App code.

#### SC-aex1 — Service module declared twice

A platform service declares the module `billing` in `contributions.adminUi`, and `extensions.json`
contains the built module `billing` of the same service. Apps startup fails with an error that names
the service's `contributions.adminUi` and `extensions.json`.

#### SC-aex2 — Built module of an unknown App

`extensions.json` contains a module of the App `crm`, which is in neither `platform.json` nor
`project.json`. Apps startup fails with an error about an unregistered App.

### BR-aex2 — A module built into the admin shell is allowed only for a platform unit

A `contributions.adminUi` entry without a built remote and the `admin` field of an App manifest
describe a module built into the admin shell; its remote must have a `manifestUrl` of the form
`local:<module>` and the `contentHash` `local`. Such a module is allowed only for a service or App
from the platform manifest. A project unit module without a built remote must not get into the
catalog, and startup must continue with a warning that the module needs to be built with
`zaytra admin build`. A built module gets a remote with the `mf-manifest.json` URL and its SHA-256
from `extensions.json`.

#### SC-aex3 — Built-in UI for a project App

The project App `crm` declares the `admin` field in its manifest, but there is no built module for
it. Apps startup continues with a warning, and the `adminExtensions` query does not return the
extension `app:crm` even with an active installation.

#### SC-aex4 — Built-in platform App

The platform App `zaytra-smtp` declares the `admin` field in its manifest. A project user with an
active installation gets the extension `app:zaytra-smtp` with the remote `local:zaytra-smtp`.

### BR-aex3 — The extension descriptor is validated at load time

The shell must declare a single scope for every slot. Organization slots must require ownership or
organization permissions. Operator slots must require capabilities declared by the owning service.
Apps must not declare either scope or a recovery handler. The service manifest must restrict
recovery registration to the balance and payment operations.

Each extension descriptor must be validated against the extension contract at startup: a slot that
the admin shell does not declare, a slot without the required title, a repeated id in navigation,
modals, or slots, navigation without a page, an invalid `contentHash` or language code format, an
RBAC permission missing from the RBAC catalog, and `requiredScopes` on modals and slots of a service
module (scopes exist only for an App installation) must stop startup; `zaytra admin build` rejects
such descriptors at build time. A navigation item without a domain belongs to the `system` group of
the project sidebar; any other kebab-case domain becomes a separate group. The `adminExtensions`
query must not return a descriptor that failed validation.

#### SC-aex5 — Unknown slot

A built module declares the slot `project.overview.unknown`, which the admin shell does not declare.
Apps startup fails with an error that contains the slot name and the list of known slots.

#### SC-aexa — Scopes on a service module

The service module `billing` declares a project settings tab with `requiredScopes` `billing.read`.
`zaytra admin build` and Apps startup fail with an error that names the `requiredScopes` field and
suggests `requiredPermissions`.

#### SC-x4sc — A module mixes incompatible access requirements

A service declares a workspace tab with project installation scopes or an operator widget with a
different service's capability. Loading fails. An App declaring a payment operation also fails
validation.

### BR-aex4 — A service extension is visible on the authorized surface

Without a user or an organization, `adminExtensions` must return no descriptors. With a project, the
query must apply all module permissions in the corresponding project and organization domains. It
must not require `project.apps:read` for discovery. With only an organization, the query must check
each workspace placement against the signed ownership and organization permissions. The separate
operator request must use current IAM capabilities and must not depend on organization membership.
The catalog must return only the allowed slots for the requested surface. A service has no
installation or granted scopes. Its version must be the first 12 characters of the remote hash or
`local` for a built-in module.

The operator request is a read. It must stay available when a sign-in is too old for Ops writes. It
must not be available after the assignment of the operator expires.

#### SC-aex6 — User lacks one permission

A service extension requires `project.profile:read` and `project.settings:write`, but the user has
only `project.profile:read` in the project. The `adminExtensions` query does not return this
extension.

#### SC-x4ws — Organization member opens a workspace

A member with the declared read permission sees the plan tab without selecting a project. An
owner-only section remains hidden from the member. Discovery reads no App installation.

#### SC-x4op — Different operator grants

An operator with read access sees the overview. A tab that additionally requires sync remains hidden
until IAM grants that capability. The service checks its own capability on direct calls. Removing
the module removes both placements.

#### SC-x7op — Operator context unavailable

An operator requests a service extension. If IAM cannot record the admission attempt, it releases no
signed context. The caller cannot use an earlier catalog response to authorize the request.

### BR-aex5 — An App extension is visible only with an active installation

An App extension must be returned only when this App is installed in the current project with status
`ACTIVE`, and only to a user who has all permissions from `requiredPermissions`. The descriptor must
contain the installation's Global ID in `installationId`, the installed App version in `version`,
and the sorted list of scopes granted to the installation and not revoked in `grantedScopes`.

#### SC-aex7 — App installation is suspended

The App `zaytra-smtp` is installed in the project, but the installation has status `SUSPENDED`. The
`adminExtensions` query does not return the extension `app:zaytra-smtp`.

#### SC-aex8 — Installation scopes

The App installation was granted the scopes `notifications.read` and `contacts.read`, and
`files.read` was revoked. The extension descriptor contains `grantedScopes` `contacts.read` and
`notifications.read`.

### BR-aex6 — Extension order and languages

The `adminExtensions` query must return extensions sorted by `key` (`app:<code>`,
`service:<module>`), regardless of the order of the sources. The `locales` field must contain the
languages of the message catalogs from `extensions.json`; for modules without a built remote it is
empty.

#### SC-aex9 — Deterministic order

The catalog contains the service modules `billing` and `analytics` and the App `crm`. The query
returns `app:crm`, `service:analytics`, `service:billing` in this order.
