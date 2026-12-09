---
id: "mupr"
type: shared
title: Restoring selected Admin modals from the URL
status: accepted
owners:
  - admin
tags:
  - admin
  - navigation
---

## Requirements

### BR-mup1 — URL participation is chosen on open

The calling code must explicitly choose whether each modal instance participates in the URL. By
default, an instance does not participate. The choice must not depend on whether the modal is a
card, a form, or a picker. The URL must contain the selected instances in stack order, including
instances above skipped transient modals. Other URL parameters and its fragment must be preserved.

#### SC-mup1 — Mixed stack

The following are open: a member card with projection enabled, another member card without
projection, a transient form, and a self-restorable picker with projection enabled. The URL contains
the first card and the picker in this order. The page filter and the URL fragment are preserved.

### BR-mup2 — Open parameters are restored

After a reload, the selected modals must be restored from their registered open parameters.
Registration must complete before the projection is read. Handlers, unsaved form values, and
in-progress save flags must not be serialized automatically. Entity data must be loaded by the
regular domain mechanism. A restorable modal must not depend on a skipped transient parent.

#### SC-mup2 — Reloading a mixed stack

An administrator reloads a page with a member card, a transient form, and a selected picker. After
the types are registered, the card and the picker open with new runtime identifiers. The transient
form and its unsaved input are not restored.

### BR-mup3 — Projection parameters are validated

Opening with projection but without a registered restore method, or with invalid parameters, must be
rejected before the stack changes. An invalid incoming projection, unknown types, and exceeded
limits must not lead to partial restoration. An invalid modals parameter is removed from the URL,
respecting the protection of already open forms.

#### SC-mup3 — Non-restorable modal and corrupted link

An attempt to open a modal without a restore method with projection enabled returns an error to the
developer and does not change the stack. When a corrupted link is loaded, the application keeps the
page available, does not open any modals, and removes the invalid projection while preserving the
page filters.

### BR-mup4 — Changing the projection respects unsaved work

A URL change within the current path must preserve matching stack instances. Removing a modal with
unsaved changes, or its transient descendant, requires confirmation. Removing a modal with an
in-progress save is blocked. The projection replaces the current URL and does not create a separate
browser history entry on each open or close.

#### SC-mup4 — Unsaved transient form

A transient form with changes is open above an addressable card. Navigating to a URL without the
card triggers a confirmation. If declined, the stack and its projection are preserved; if accepted,
the card and the form are closed. If the form is being saved, closing is blocked without a
confirmation.

### BR-mup5 — A completed path change does not carry over the old stack

After navigating to a different path, the application must restore the projection of the target URL
instead of the previous page's stack. Old entities must not remain open in the context of another
project.

#### SC-mup5 — Navigating to another project

A member card is open in one project. After navigating to a page of another project without a modal
projection, the stack is empty and the member identifier from the previous project is not added to
the URL.

### BR-mup6 — An Admin link contains the top-level card

The Copy admin URL action inside an entity card must copy a link with the modal of the first runtime
level. The card is included regardless of the projection flag on open. Child modals are not
included. Building the link must use the shared restore logic, preserve the page parameters, and not
change the open stack, unsaved forms, or the address bar. The button tooltip in the English locale
must be "Copy URL". After a successful write to the clipboard, the link icon must be replaced with a
checkmark for 1.5 seconds. A copy error must not be shown as success.

#### SC-mup6 — Copying a card without an original projection

An entity card is open with projection disabled. The stack also contains a child form and a picker.
Copying the Admin link produces a link that restores only the top-level card. Child modals and
unsaved input remain open in the original window. After a successful copy, the button shows a
checkmark and returns the link icon after 1.5 seconds. Another successful copy restarts the
countdown; if the clipboard refuses, no new checkmark appears.

### BR-mup7 — A page link does not include modals open above it

The Copy admin URL action in the header of a regular page outside a modal context must copy the page
address without the modal projection.

#### SC-mup7 — Copying the organization page

When the Admin link is copied from the organization page header, the link contains the page path,
the other query parameters, and the fragment, but not the projection of modals open above it.
