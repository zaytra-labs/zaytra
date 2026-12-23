---
id: "uij1"
type: feature
title: Batch image upload from URLs in Admin
service: media
owners:
  - media
parent:
  spec: "16gk"
  ref: "[[specs/canonical/services/media/index]]"
api:
  - Mutation.fileUploadFromUrl
  - Query.fileUploadFromUrlJob
implementation:
  - services/media/src/infrastructure/media/remoteImageFetch.ts
  - services/media/src/workflows/file-upload-from-url-item/FileUploadFromUrlItemWorkflow.ts
  - services/media/src/resolvers/admin/MediaMutationResolver.ts
  - services/media/src/resolvers/admin/MediaQueryResolver.ts
  - admin/src/domains/media/hooks/poll-upload-job.ts
---

## Requirements

### BR-uij1 — Accepting a batch creates a durable job

`fileUploadFromUrl` must accept a request key and from 1 to 20 HTTP(S) image URLs. An invalid batch
must be rejected as a whole before a job is created. A successful response must return the job once
processing has been enqueued, without waiting for the download. Repeating the request with the same
key and list in the current project must return the existing job; a different list with the same key
must be rejected. Creation requires the project data write permission. Each status query must
require the read permission. Jobs of another organization or project are not accessible.

#### SC-uij1 — Limit and request retry

Batches of 0 and 21 URLs are rejected without a job. A batch of 20 URLs is accepted; a retry after a
lost response returns the same job without reprocessing. Another project cannot read its results.

Another staff member with write permission in the same project repeats the same key and list,
including while the first request is still enqueuing the items. They receive the existing job once
enqueuing completes, without the items being reprocessed. A different list with the same key is
rejected regardless of the staff member.

### BR-uij2 — Items are processed independently with file reuse

URL imports must apply the smallest of 25 MiB, the deployment ceiling and the project bound to
declared and streamed bytes. Reuse must require no additional capacity. Exhausted storage must fail
only the affected item.

Each item must keep its original position and a queued, processing, success, or error state.
Processing must validate the address, redirects, the actual type, and an image size of up to 25 MiB,
store the image in the project storage, and reuse an active file with the same source URL. Success
returns a File; an error returns safe diagnostics without internal data. The job completes once
results for all items are obtained, including partial success. A failure to record a successful
result does not turn it into a download error.

Creating a new File must end with a durable publication of `fileCreated` with the audit of the file
actually created. Reusing a File does not create an event. A transient failure of the internal
database, storage, or event publication must allow retry and recovery without turning the item into
a source error. An unknown infrastructure error must not be disguised as download diagnostics. URL
signatures and internal storage keys do not go into the audit.

#### SC-uij2 — Partial success

One link returns a JPEG, the second returns 404, the third already exists in the project. The first
creates a file, the third reuses the existing one, the second gets an error; the job completes with
two successes and one error in the original order.

#### SC-uij5 — Recovery after an infrastructure failure

The source returns a valid image, but the internal storage is temporarily unavailable. The item
keeps its processing state and, after the storage recovers, gets a File and success. If the process
was interrupted after the file commit and before the event publication, recovery publishes one
`fileCreated` with audit without creating a second File. Uploading an existing File again does not
create another event.

#### SC-m4ur — A remote source omits its length

The response crosses a project bound below 25 MiB during reading. Media stops ingestion, frees the
unused reservation, and leaves another successful item available.

### BR-uij3 — Admin polls the stored upload job

While the upload modal is open and the accepted job is incomplete, Admin must periodically query
`Query.fileUploadFromUrlJob(id)` for the current items and counters. Admin must wait for each
response before scheduling another query. It must stop polling when the job completes or the modal
closes. If a read fails, times out or returns no job, Admin must pause polling and allow the user to
retry the same job without submitting a new upload.

#### SC-uij3 — Completion before the first status query

The job completes after the mutation returns and before the first status query. Admin displays all
results from the first query and sends no further status requests.

#### SC-uij6 — Resuming after a failed status query

A status request fails or receives no response for 15 seconds while an upload is in progress. Admin
retains the results already displayed and allows the user to close the modal or retry. A late
response from the timed-out request is ignored. The user checks the job again and receives the
latest snapshot for the original identifier. No new upload is created.

### BR-uij4 — The modal shows the result of each image

Admin must show queued, processing, success, or error next to each link, as well as an overall
counter of completed images. Successful files are available for confirmation; failed links remain
visible and available for re-upload. A retry must send only the unsuccessful items. An unknown
outcome of request acceptance must be checked by retrying with the same key. Adding a URL to the
list must not be announced as a successful file upload.

#### SC-uij4 — Retrying failed images

Out of three pictures, two are ready and one failed to download. The user sees the results of all
three, retries only the failed link, then confirms the ready files. Successful items of the first
job are not downloaded again and are not lost on a partial error.

### BR-uj47 — Close a project without orphaning an upload

An interrupted import must retain the reserved bytes while an object may still exist.

Closing a project must retain its group while a URL worker can still write. An interrupted admission
must stop before cleanup can retire unstarted positions. For a processing item, the worker must have
a confirmed terminal status. Recheck item identities under the job lock.

#### SC-uj47 — A worker stops before updating its item

The project closes while its item is processing. An unknown or running worker prevents closure.
After the worker terminates with an internal error, cleanup retires the job and can finish closure.
