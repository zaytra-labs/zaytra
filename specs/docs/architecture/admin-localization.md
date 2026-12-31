# Admin localization by language and scope

This document describes Admin UI strings: the message catalogs bundled together with the interface.

Catalogs are organized as `locale × scope`. Shared messages live in `core`, navigation items in
`navigation`; the remaining catalogs are loaded when the corresponding screen, modal window, or
application contribution is opened.

## Packages

All built-in translation packages live in `packages/admin-locales/<locale>/`, for example
`packages/admin-locales/en/` and `packages/admin-locales/de/`. `@zaytra/admin-locale-en` contains
the mandatory English catalog, and `@zaytra/admin-locale-de` contains the built-in German catalog.
Additional packages are listed comma-separated in `ADMIN_LOCALE_PACKAGES`. A package exports
`./manifest` and `./messages/*`; subdirectories are exported without the JSON extension.

```json
{
  "locale": "fr",
  "name": "Français",
  "direction": "ltr",
  "scopes": ["core", "navigation", "media"]
}
```

Each declared scope corresponds to a `messages/<scope>.json` file. For `app:zaytra-smtp` the path is
`messages/apps/zaytra-smtp.json`. An additional language may omit an entire scope or individual
messages. A declared but missing file is treated as a package error. The English catalog defines the
list of allowed scopes. For a new application, the English scope is added first.

## Composition

`ModuleConfig.localization.scopes` lists the scopes of the page and of the shared components it
uses. The `domain` field still selects the layout. Shells load their own dependencies, and modal
window definitions contain separate scopes: a window can be opened from any domain. The universal
picker loads the scopes of the supported configurations.

The modal window registry may use static arrays from `MODAL_SCOPE_PRESETS` via spread. The validator
reads the sets from `layouts/modals/registry/scope-presets.ts` without executing code and checks
each scope against the English manifest; unknown sets and dynamic values are rejected.

`IntlScopeBoundary` merges the scopes of the parent boundary with its own dependencies. English
messages are merged first, then the translations of the selected language. Navigating to another
screen does not add the previous scopes to the new catalog. Loaded files and in-flight requests are
cached by the `(locale, scope)` pair; finished compositions are also reused.

While loading, the shared `Spinner` indicator is used. A loading error shows a retry button; other
component errors are passed to the regular handlers. Switching the language loads the current
scopes, including the scopes of open windows. An unsupported regional locale is resolved through the
parent language, then through `en`; the `lang` and `dir` attributes match the package actually
selected.

The shell theme sets the `dir` attribute of the document from the metadata of the selected package,
and the shadcn/ui components follow it. Their own strings come from the Admin catalogs.
`localization/date-locale.ts` maps the built-in languages `en` and `de` to `react-day-picker`
locales for calendars and registers the Day.js locales used to format dates. When the language
changes, date pickers update together with the Admin translations. For a regional locale the parent
language is used; if there is no match, the English locale is used. When adding a new language, add
the corresponding `react-day-picker` and Day.js locales to this mapping.

The application module loader wraps pages, modal windows, and slot contributions in a single
localization boundary. If the English catalog declares `app:<appCode>`, the boundary loads it
together with the shared dependencies of built-in applications. No standalone protocol for
delivering translations from a remote server is introduced: packages are included at Admin build
time.

## Extraction and build

`admin/config/localization/` contains package resolution, ownership rules, AST reading, validation,
and generation. `next.config.ts` invokes composition without serializing messages through
environment variables. The generated `catalog-loaders.ts` contains metadata and static `import()`
expressions. For local `file:` and `portal:` dependencies, paths point directly to the package
sources so that a stale copy in `node_modules` does not replace the catalog. Installed external
packages use the public exports.

`localization:extract` reads IDs from the sources, updates English messages from `defaultMessage`,
and preserves existing translations. If there is no text for a new ID, extraction fails. Keys use
the format `admin.<scope>.<context>.<messageName>`, for example
`admin.apps.management.appManagementModal.app`. Context parts are written in camelCase; technical
folders and repeated file names are omitted. Applications use the `admin.app.<appCode>` namespace,
for example `admin.app.zaytra-smtp.page.save`. The owner is determined by the scope namespace,
regardless of where the message consumer is located. An ambiguous path requires an explicit
`// intlScope: "scope"` comment.

Hash suffixes in source keys are not used and are rejected by the validator. If an automatically
suggested name collides with a different text, choose an explicit key with a qualifier: `label`,
`placeholder`, `ariaLabel`, `requiredLabel`, `ascending`, or another description of the purpose. An
exact duplicate of a text in the same context may use a single key. Moving a file or changing a
translation does not by itself require renaming an existing key.

`localize-module-config.mjs` saves converted strings to the catalog of the source file's scope. New
scopes are first declared in the English manifest and created as JSON files.

Before starting Next, the build checks that English text exists for the IDs in use, that each
message has a single owner, that there are no collisions, that module and modal window scopes are
known, ICU syntax, and that translation parameters match. Argument types, plural/select, plural
offset, and formatting tags are checked; the sets of language plural categories may differ.
