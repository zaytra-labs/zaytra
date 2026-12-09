---
id: "axrt"
type: shared
title: Loading admin extensions in the admin shell
status: draft
owners:
  - admin
related:
  - "[[specs/canonical/services/apps/query-query-admin-extensions]]"
related_adrs:
  - "[[specs/docs/adrs/framework-distribution]]"
tags:
  - admin
  - extensions
---

## Requirements

### BR-axr1 — The admin shell accepts only compatible descriptors

The admin shell must accept an extension descriptor from `Query.adminExtensions` only if the
`zaytra/admin` version in the admin shell satisfies its `sdkVersionRange`, the extension key is not
repeated, every slot is declared by the shell, and the `contentHash` of the external remote consists
of 64 lowercase hexadecimal characters. A rejected descriptor must not be activated and must not
interfere with the others; the rejection reason is written to the browser console.

#### SC-axr1 — An incompatible extension is skipped

The backend returns three extensions: a compatible one, one with `sdkVersionRange` `^2.0.0`, and one
with the slot `order.details.tabs`, which the admin shell does not have. The admin shell activates
only the first one, and two entries with rejection reasons appear in the browser console.

### BR-axr2 — A remote is loaded only from an allowed origin

The admin shell must load the `mf-manifest.json` of an external remote only from the shell's own
origin or from an origin listed in `admin.asset_origins` of the runtime configuration. A remote with
any other origin is not registered, and its pages and slot contributions show the extension error
state.

#### SC-axr2 — A foreign origin is rejected

A descriptor points `manifestUrl` to `https://cdn.example.com`, which is not in
`admin.asset_origins`. When the extension page is opened, the shell does not request the manifest
and shows an extension error; the rest of the admin keeps working.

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

The admin shell must show a slot contribution only if all of its `requiredScopes` are granted to the
extension installation, and must order contributions by `order`. `project.settings.tabs` tabs are
shown after the "General" tab with the caption from `label`, and `project.settings.sections`
sections after the main project settings cards.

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

### BR-axr6 — Descriptors are requested for the current project

The admin shell must request `Query.adminExtensions` only on project pages and, when the project
changes, request descriptors again from the network. The previous project's descriptors must be
removed immediately when the project changes or the user leaves project pages: their pages, sidebar
items, and slot contributions are not shown until the new project's descriptors are received. On
organization, profile, and onboarding pages, the request is not made.

#### SC-axr6 — Switching projects

A user works in the project `shop`, where an App with a sidebar item is installed, and switches to
the project `blog`, where this App is not installed. The App item disappears from the sidebar before
the server responds, and the App page in the project `blog` shows loading and then a message that
the extension is inactive.

#### SC-axr7 — Organization page

A user opens the organization page `/workspace/acme`. The shell does not make the `adminExtensions`
request, and there are no GraphQL errors in the browser console.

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
