---
id: "s9l2"
type: shared
title: Admin interface localization
status: verified
owners:
  - admin
related_adrs:
  - "[[specs/docs/architecture/admin-localization]]"
tags:
  - admin
  - localization
---

## Requirements

### BR-lc01 — A translation is complemented by the English catalog

The interface must use the available package of the selected language. Missing messages and areas of
an additional language must be filled in with English messages. For an unsupported regional locale,
the available parent language must be used, and if it is absent, English. The text direction must
match the selected package.

#### SC-lc11 — Partial translation

The Ukrainian package contains a translation of one message of the notifications area and does not
contain the others. When notifications is opened, the interface shows this message in Ukrainian and
the others in English. When a missing regional variant of Ukrainian is selected, the same Ukrainian
package is used.

### BR-lc02 — Loading areas precedes displaying text

The interface must load the common messages and the areas of the active screen together with their
dependencies. Until loading completes, a pending indicator must be displayed. Technical IDs must not
replace text during loading. Reusing an already loaded area must not repeat the catalog request.
Changing the language must update the areas of the current screen and of open windows.

#### SC-lc12 — Navigating between screens and changing the language

An administrator opens the notifications page, then settings, and then notifications again. When the
areas are opened for the first time, a pending state is shown; on returning, the already loaded
catalogs are used. After the language is changed, the page and the open window show messages in the
new language with the English fallback.

### BR-lc03 — An invalid catalog is not allowed into the build

Every ID must belong to exactly one area. The English catalog must contain the messages in use.
Unknown areas and incompatible ICU parameters in a translation must abort the build.

#### SC-lc13 — Collision or incompatible translation

One ID is declared in two areas, or a translation replaces a number parameter with a date parameter.
The build fails with an error pointing to the message. A missing area in an additional language is
not an error by itself.

### BR-lc04 — A failed load can be retried

When delivering a catalog fails, the interface must offer a retry and must not replace messages with
technical IDs.

#### SC-lc14 — Load recovery

A catalog request fails with a network error. The administrator retries the load after the
connection is restored and gets a screen with texts in the selected language and the English
fallback.
