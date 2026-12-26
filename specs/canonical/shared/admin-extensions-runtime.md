---
id: "axrt"
type: shared
title: Loading admin extensions in the admin shell
owners:
  - admin
related:
  - "[[specs/canonical/services/apps/query-admin-extensions]]"
related_adrs:
  - "[[specs/docs/adrs/framework-distribution]]"
tags:
  - admin
  - extensions
implementation:
  - admin/src/domains/apps/management/hooks/use-apps-management.ts
  - admin/src/domains/apps/runtime/descriptors.ts
  - admin/src/domains/apps/runtime/extension-page.tsx
  - admin/src/domains/apps/runtime/service-slots.tsx
  - admin/src/domains/apps/runtime/workspace-extensions.tsx
  - admin/src/domains/apps/runtime/extensions-host-provider.tsx
  - admin/src/domains/apps/runtime/host/create-sdk.ts
  - admin/src/sdk/ui/confirm/use-confirm.tsx
  - admin/src/sdk/context.tsx
  - admin/src/sdk/contracts.ts
  - admin/src/sdk/index.ts
  - packages/admin-contract/src/descriptor.ts
  - packages/service-config/src/admin-assets.ts
  - admin/src/proxy.ts
  - admin/src/domains/ops/shared/extensions/operator-extensions.tsx
---

## Requirements

### BR-axr1 — The admin shell accepts only compatible descriptors

Each descriptor must identify exactly one surface. The shell must reject a descriptor or placement
from any other surface, including project pages, modals, installation IDs or App extensions offered
in the workspace. The Admin host must reject operator placements. The Ops host must accept only
operator descriptors, mount only modules built into the shell, and give each module the operator
context: the operator's capabilities and, in an organization slot, the organization that the Ops API
calls of the module target.

The admin shell must accept an extension descriptor from `Query.adminExtensions` only if the
`zaytra/admin` version in the admin shell satisfies its `sdkVersionRange`, the extension key is not
repeated, every slot is declared by the shell, and the `contentHash` of the external remote consists
of 64 lowercase hexadecimal characters. A rejected descriptor must not be activated and must not
interfere with the others; the rejection reason is written to the browser console.

#### SC-axr1 — An incompatible extension is skipped

The backend returns three extensions: a compatible one, one with `sdkVersionRange` `^2.0.0`, and one
with the slot `order.details.tabs`, which the admin shell does not have. The admin shell activates
only the first one, and two entries with rejection reasons appear in the browser console.

#### SC-x4sh — Surface mismatch

Two descriptors refer to the same module. Only the one whose scope and slots match the current
surface is activated. Switching organizations disposes the previous SDK before the replacement can
issue a request.

#### SC-axo1 — Billing in the operator console

IAM returns the Billing operator extension with a slot `platform.organization.tabs` to an Owner. On
the Ops host the organization page shows a Billing tab that mounts the module built into the shell;
its billing account query names that organization as the target, and an operator without
`billing.accounts:read` receives no Billing descriptor and sees no tab. An operator extension whose
module is served from a remote is not mounted on the Ops host.

### BR-axr2 — A remote is loaded only from an allowed origin

The admin shell must load the `mf-manifest.json` of an external remote only from the shell's own
origin or from an origin listed in `admin.asset_origins` of the runtime configuration. A remote with
any other origin is not registered, and its pages and slot contributions show the extension error
state. The Ops host of the same server must not serve extension modules or load remotes: it answers
404 to a module path before rendering anything, and it rejects an operator descriptor that names a
remote instead of a module built into the shell.

#### SC-axr2 — A foreign origin is rejected

A descriptor points `manifestUrl` to `https://cdn.example.com`, which is not in
`admin.asset_origins`. When the extension page is opened, the shell does not request the manifest
and shows an extension error; the rest of the admin keeps working. A request for an extension module
on the Ops host gets 404, and Ops pages allow scripts only from their own origin.

### BR-axr3 — A load failure is isolated and retried once

The admin shell must retry a failed remote module load exactly once, recreating the remote. A final
failure must be displayed as an error inside the extension boundary: a page, a modal, or a slot
contribution. Other extensions and shell pages keep working, and reopening the module starts the
load again.

#### SC-axr3 — An unavailable remote

The module server returns 503 to both manifest requests. The extension tab in the project settings
shows an extension error, while the "General" tab and other contributions work. After the server
recovers, reopening the tab loads the module.

### BR-axr4 — Slot contributions are filtered by scopes and ordered

The shell must order visible organization sections and tabs independently. Workspace hooks must
expose the organization scope without inventing a project. A module must issue requests on the
selected surface only. Visibility must not grant backend access.

The admin shell must show a slot contribution only if all of its `requiredScopes` are granted to the
extension installation, and must order contributions by `order`. `project.settings.tabs` tabs are
shown after the "General" tab with the caption from `label`, and `project.settings.sections`
sections after the main project settings sections. The shell must render the title, description and
actions that an extension page passes to `sdk.ui.Page` in the header of its own pages.

#### SC-axr4 — A tab without a granted scope

An App declares two project settings tabs, one of which requires a scope that is not granted to the
installation. The project settings page shows the "General" tab and the App's second tab.

### BR-axr5 — The remote's message catalog is attached by contentHash

If a descriptor lists `locales`, the admin shell must load the extension's message catalog from the
`./__zaytra_locales` module of its remote before the module's first render and store it separately
for each pair of extension key and `contentHash`. A new build with a different `contentHash` gets a
new catalog.

#### SC-axr5 — Translation update

A service module is rebuilt with a corrected translation, and its `contentHash` has changed. After
the extension list is refreshed, the module page shows the new translation without reloading the
shell.

### BR-axr6 — Descriptors follow the current selection

The shell must request `Query.adminExtensions` for the selected project or the selected workspace
organization. An account profile or onboarding page must not request tenant descriptors. A change of
selection must dispose the previous SDK and fetch the new descriptors from the network. The shell
must remove the previous pages, sidebar entries and slot contributions while that request is
pending. The organization page must be the first tab next to the contributed tabs and must keep its
state while they load. An address with a parameter named after a service must open the tab of that
service. A single contributed tab of an Ops page must be shown without a tab list.

When a running lifecycle operation of an App ends, the shell must request the descriptors again
without a reload. The page of an App that is still being installed, resumed or updated must show
loading until the operation ends.

#### SC-axr6 — Switching projects

A user works in the project `shop`, where an App with a sidebar item is installed, and switches to
the project `blog`, where this App is not installed. The App item disappears from the sidebar before
the server responds, and the App page in the project `blog` shows loading and then a message that
the extension is inactive.

#### SC-axr9 — An App page is opened during the installation

A user installs an App and opens its page before the installation has finished. The page shows
loading, and the App page and its sidebar item appear on their own when the App becomes active.

#### SC-axr7 — Organization page

A user opens `/workspace/acme` with no project selected. The shell requests only organization
descriptors and displays the authorized sections and tabs. An empty catalog leaves the workspace
usable and adds no financial controls. When the built-in Billing service contributes its owner tab,
the shell loads the embedded view without downloading a project remote. A return from the payment
provider with `?billing=success` opens the Billing tab.

### BR-axr7 — A remote build is identified by its contentHash

The admin shell must request the `mf-manifest.json` of an external remote via a URL containing the
descriptor's `contentHash`, and register the remote and cache its modules separately for each
`contentHash`. A previous build's manifest from the browser HTTP cache must not be used for a new
build, and a descriptor with a new `contentHash` must load the new build's modules without reloading
the shell.

#### SC-axr8 — Module rebuilt after a visit

A user has opened a service module page, and the build's manifest is in the browser cache. The
module is rebuilt and rolled out with a new `contentHash`. After the page is reloaded, the module
opens with the new build's code, and the integrity check passes.

### BR-ax81 — Module navigation and dialogs retain their local context

An explicit empty navigation path must match only the module root. The active link and breadcrumb
must agree. Confirmation dialogs must resolve module text with the caller's message catalog and
preserve the shell's default labels.

#### SC-ax81 — A module declares a home page and calendar

Opening the calendar selects only its link and shows its label in the breadcrumb. Returning to the
module root selects the home link.

#### SC-ax82 — A confirmation uses module messages

A module passes translated JSX for its title, content and action. The dialog displays those
translations and the shell's localized cancel label.

### BR-ax83 — Modules can check the current user's permission

The SDK must check the requested resource and action with IAM on the current organization or
project. App installation scopes must not grant user permissions. A pending, stale or failed check
must not show protected actions. The decision must not authorize later operations.

#### SC-ax83 — A stale grant arrives after a different permission was selected

The module asks for write access, then switches to an admin action. A late write grant does not
enable the admin action. A failed request keeps the action hidden.
