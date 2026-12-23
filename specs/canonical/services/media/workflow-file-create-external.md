---
id: "5whb"
type: feature
title: "External metadata branch of file creation"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - Mutation.fileCreate
implementation:
  - services/media/src/api/graphql-admin/schema/base.graphql
  - services/media/src/resolvers/admin/MediaMutationResolver.ts
  - services/media/src/workflows/file-create-external/FileCreateExternalWorkflow.ts
  - services/media/src/workflows/file-create-external/scripts/FileCreateExternalScript.ts
  - services/media/src/workflows/file-create-external/validateExternalFile.ts
  - services/media/src/kernel/userMetadata.ts
  - services/media/src/repositories/ExternalMediaRepository.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-fx1a — An external file is created only in the media library of the current project

`fileCreate(input: { external: ... })` must require the `write` permission on the `project.data`
resource in the domain `project:<projectId>` of the organization from the workflow context. The file
and its external metadata must belong to the project-owned asset group of the selected project; if
the group does not exist yet, it may be created only for the pair `ownerType: project`,
`ownerId: projectId`. The input must not allow substituting the owner. An access error must occur
before the group, the file, or the event is created.

#### SC-fx1b — Creation in a newly opened media library

The allowed project has no asset group yet. The workflow creates one project-owned group and puts
the new external file into it, without creating groups for the organization or the user.

#### SC-fx1c — Attempt to write into a foreign project

The authorization context does not allow writing to the selected project domain. The command is
rejected, the asset group and the file are not created, and information about the media library of
another tenant is not revealed.

#### SC-fe47 — External registration uses the verified project binding

A project group already exists. External registration cannot reuse it with a missing or different
organization ID. The original source and its ownership remain unchanged.

### BR-fx2v — The contract accepts only supported external media

`provider` must be one of `YOUTUBE`, `VIMEO`, or `URL`. `externalId` and `url` must be non-empty
after trimming and at most 255 and 2048 characters long respectively. `url` and `thumbnailUrl` must
be absolute HTTP(S) URLs without userinfo and control characters; for `YOUTUBE` the host of `url`
must belong to the canonical YouTube allowlist, for `VIMEO` to Vimeo, and the URL must address one
media item. A violation of these URL rules must return `INVALID_URL` for the URL field. `externalId`
must match the ID extracted from the URL; otherwise the command must return `EXTERNAL_ID_MISMATCH`
for `externalId`. Redirects, DNS, and resource availability are not checked by this command. The
optional `thumbnailUrl`, `originalName`, and `altText` must be at most 2048, 255, and 255 characters
long; `width` and `height` must either both be absent or both be positive integers; `durationMs`
must be a positive integer. An optional client idempotency key comes from the verified transport
context, not from `FileCreateExternalInput`, and after trimming must be from 1 to 255 characters
long. A violation must return a user error with the exact field path and create no records,
including the asset group of the project.

#### SC-fx2w — Creating YouTube media with metadata

The command passes `YOUTUBE`, a non-empty external ID and URL, positive dimensions and duration, a
thumbnail, a name, and alt text at the allowed boundaries. Validation passes, and the values are
stored in the canonical external file.

#### SC-fx2x — Unsupported provider

The command passes a provider other than `YOUTUBE`, `VIMEO`, and `URL`. The result contains
`INVALID_PROVIDER` for `provider`, `file` is `null`, and there are no records and no event.

#### SC-fx2y — Invalid dimensions

Width, height, or duration is zero, negative, or not an integer. The command returns an error for
the corresponding field and creates neither a File nor external metadata.

#### SC-fx2z — Dimensions passed partially

The command passes only width or only height. The result contains `INCOMPLETE_DIMENSIONS` for the
missing field and does not create a File that the read model would later present without dimensions.

### BR-fx7h — Provider metadata has a safe bounded shape

`providerMeta` must be a JSON object with a depth of at most 8, at most 256 keys, and a size of at
most 64 KiB in canonical UTF-8 serialization. A root scalar/array, a non-finite number,
prototype-pollution keys, credentials, access tokens, cookies, and arbitrary HTML are not allowed.
Metadata must not override the canonical `provider`, `externalId`, `url`, dimensions, or tenant;
duplicated known fields must either match after trimming or return `CONFLICTING_PROVIDER_METADATA`
with the path of the field inside `providerMeta`. Any other violation must return
`INVALID_PROVIDER_META` for `providerMeta`.

#### SC-fx7j — Valid provider metadata

YouTube media contains safe provider-specific flags without credentials. The object is stored in
canonical form and does not change the canonical external ID or URL.

#### SC-fx7k — Token inside metadata

The metadata contains an access token or exceeds the limit. The command returns
`INVALID_PROVIDER_META`, the value is not stored, and there is no event.

### BR-fx3n — The external file and its lifecycle are created atomically

A successful command must, in one local transaction, create the canonical File, the linked external
media record, and the initial lifecycle state `ACTIVE`. The File must store the passed public URL as
`url` and `sourceUrl`, have `sizeBytes: 0`, `isProcessed: true`, `processingStatus: READY`, and
nullable optional fields without fabricated values. For `YOUTUBE` and `VIMEO` the MIME type must be
`video/mp4`, for `URL` `application/octet-stream`. `providerMeta` must store the passed object and
`thumbnailUrl`, if set. A partial state without any of the three records is not allowed.

#### SC-fx3p — Minimal external URL

The command passes `URL`, `externalId`, and `url` without optional metadata. The created File is
active and ready to be read, has zero size, the canonical MIME type, and `null` for the missing
dimensions, duration, and text.

#### SC-fx3q — External metadata write error

The File is prepared for creation, but writing the external metadata fails. The transaction leaves
no File, lifecycle, or partial external record, and neither success nor an event is returned.

### BR-fx4e — Retries and deduplication are limited to one asset group

A non-empty client idempotency key from the transport context must identify one successful command
within the organization, API identity, and the `fileCreateExternal` operation, and take precedence
over deduplication by external ID. A retry with the same key must return the original active File,
even if the other fields of the retry differ, and must not change its data. If there is no key
match, an active File of the same provider and `externalId` in the same asset group must be returned
as existing without being updated. Matches in another asset group or with another provider must not
be merged. Concurrent equivalent commands must not create duplicates.

#### SC-fx4f — Retry with the same idempotency key

After a successful creation, the command is repeated with the same key and a different URL and name.
The result returns the original ID, the stored data does not change, and there is no new record or
second event.

#### SC-fx4g — External ID match in another project

Two projects create media with the same provider and `externalId`. Each gets its own File in its own
asset group; neither tenant gets the ID or metadata of the other.

#### SC-fx4h — One external ID with different providers

One asset group already has `YOUTUBE` media with the given `externalId`, after which `VIMEO` media
with the same value is created. The records remain separate because the provider is part of the
semantic identity.

#### SC-fx4i — One client key in different tenants

Two projects use the same transport idempotency key for their commands. The contexts are not merged;
each project gets its own File and does not see the result of the other tenant.

### BR-fx5t — The result distinguishes creation, deduplication, and error

On creation or successful deduplication, the result must contain the ID of an accessible active File
and an empty `userErrors`. On a business error, `file` must be `null`, and `userErrors` must contain
a stable code and field path. An infrastructure error must not be masked as a user error or as a
successful existing File.

#### SC-fx5u — Successful payload

The external File is created or found by a valid deduplication key. The payload contains a global ID
of type File when exposed through the Admin API and an empty list of errors.

### BR-fx6r — The creation event is published only for a new File

After a new File is committed, the workflow must durably publish exactly one `fileCreated` event
with `fileId` and `projectId`, the context of the current organization and user, the File subject,
and `emitKey: file:<fileId>`. The `aggregate-mutation` audit envelope of version `1` must describe
the `fileCreateExternal` command, the `CREATE` action, and one create operation at position `0`.
Returning an already existing File by deduplication and any error must not publish a new creation
event.

#### SC-fx6s — Publication for a new external File

The three linked records of the new File are committed. Events receives one `fileCreated` with the
correct tenant, actor, subject, and audit, after which the workflow returns a successful payload.

#### SC-fx6t — Deduplicated retry

The workflow returns an existing File by idempotency key or external ID. No new `fileCreated` event
is published, because the state of the media library has not changed.
