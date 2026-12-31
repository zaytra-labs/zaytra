---
id: "q8fd"
type: shared
title: Cleanup of external references to Media files
status: verified
owners:
  - media
tags:
  - events
  - media
  - lifecycle
---

## Requirements

### BR-m2s7 — References to an unavailable File are cleaned up after the first deletion

A service that stores a File identifier from Media must idempotently delete the link row or set the
nullable reference field to null after receiving the `fileDeleted` event, which reflects the File
moving to the trash. The `fileHardDeleted` event must perform the same cleanup as a safeguard for
permanent deletion in case the soft event was not processed. A storage error must result in a
retryable handler outcome, and redelivery of either event must not corrupt other references.

#### SC-f4d8 — Cleanup after soft deletion

The service stores one or more references to a File and receives the first `fileDeleted` event. All
references to that File are deleted or set to null, while references to other Files remain
unchanged.

#### SC-y7k3 — Redelivery and permanent deletion

After the cleanup has already been performed, the service receives `fileDeleted` again or later
receives `fileHardDeleted`. The handler completes successfully without new changes and without
deleting references to other Files.
