---
id: "shpg"
type: shared
title: Windows and unavailable pages of the Admin shell
owners:
  - admin
related:
  - "[[specs/canonical/shared/admin-modal-url-projection]]"
  - "[[specs/canonical/shared/admin-localization]]"
  - "[[specs/canonical/services/iam/contract-rbac]]"
tags:
  - admin
  - navigation
implementation:
  - admin/src/app/not-found.tsx
  - admin/src/app/global-error.tsx
  - admin/src/shared/components/full-page-state.tsx
  - admin/src/layouts/modals/components/modal-dialog.tsx
  - admin/src/layouts/modals/components/modals.tsx
  - admin/src/layouts/modals/components/use-dialog-title.ts
  - admin/src/layouts/modals/store/modals.ts
  - admin/src/ui-kit/server-form/use-server-form.ts
---

## Requirements

### BR-shp1 — A window closes only itself

Closing a window must remove that window and the windows that were above it at that moment. A window
opened while another one is still closing must open and stay open. A window with unsaved changes
must ask before it closes, and a refusal must keep the entered values. Every window must have an
accessible name.

#### SC-shp1 — A window is opened while another one closes

A user closes the window that creates an organization and immediately opens it again. The first
window finishes closing and the second one stays open with an empty form. The user types a name and
presses Escape. The page asks whether to leave, and staying keeps the typed name.

### BR-shp2 — A page that cannot be shown says why

An address without a page must show that the page was not found. An organization or project that
does not exist and one that the user cannot access must look the same and must offer the way back to
the organizations. A failed request must be shown as an error with a retry, not as missing access. A
section whose read is denied must say that the user has no permission and must not show an empty
list.

#### SC-shp2 — A member opens unavailable pages

A member opens an unknown address and sees the not-found page. The address of a foreign organization
and that of an organization that does not exist give the same answer. In their own project the
member opens the files, which their role does not allow. The page says that they have no permission
and does not claim that the project has no files. When the network fails, the page offers a retry.
