---
id: "q8mu"
type: feature
title: "Binary file creation and profile avatar upload"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - Mutation.fileCreate
  - Mutation.profileAvatarUpload
  - Mutation.organizationLogoUpload
implementation:
  - services/media/src/repositories/StorageCapacity.ts
  - services/media/src/limits.ts
  - services/media/src/scripts/file/GeneratedFileScripts.ts
  - services/media/src/actions/index.ts
  - services/media/src/runtime-declaration.ts
  - services/media/migrations/domains/0300_uploads/0302_uploads__capacity.sql
  - admin/src/domains/media/hooks/use-upload-files.ts
  - services/media/src/api/graphql-admin/schema/base.graphql
  - services/media/src/resolvers/admin/MediaMutationResolver.ts
  - services/media/src/scripts/file/FileUploadScript.ts
  - services/media/src/api/graphql-admin/server.ts
  - services/media/src/resolvers/admin/MutationResolver.ts
  - services/media/src/resolvers/admin/OrganizationLogoMutationResolver.ts
  - services/media/src/repositories/ManagedUpload.ts
  - services/media/src/__tests__/media-closure.integration.test.ts
tags:
  - admin
  - graphql
  - upload
  - file
---

## Requirements

### BR-u4p7 — A binary file is uploaded into the media library of the current project

The transport and upload script must use the same deployment ceiling, initially 50 MiB. Media must
apply the smallest deployment, operation and applicable project bound to the declared length, bytes
consumed and final object. It must stop an excessive stream before buffering or writing the whole
object.

`fileCreate(input: { upload: ... })` must accept a file in a multipart HTTP request to Admin
GraphQL, limit the size of a single file to the effective bound, and allow only supported image and
video types. The actual type must be determined by the content, not only by the passed name or MIME
type. A successful upload must create a File of provider `S3`, a storage object in the bucket of the
current project, and an active lifecycle state, and then return the created File in the same HTTP
response without user errors. The client must not need a separate progress query for a binary
upload.

#### SC-u4p8 — Uploading a valid image

An authorized user uploads a non-empty JPEG of an allowed size into the selected project. The
mutation response contains a File with the original name, the actual MIME type and the size. The
object is available in the storage of this project and can be linked to a product being created or
edited.

#### SC-u4p9 — Attempt to upload unsupported content

The request passes a file whose content is not one of the allowed images or videos. The command is
rejected, and the File, lifecycle, and storage object are not created.

#### SC-u4qa — Exceeding the size limit

The stream exceeds the default 50 MiB ceiling. The command stops reading, returns an error, and
leaves no File, lifecycle, or storage object.

#### SC-m4ub — Unknown length and deployment ceiling

An unknown-length upload crosses a project bound below the parser cap. Media aborts the stream
without writing an object. A lower deployment ceiling limits an already installed higher bound.
Publishing or assigning a value above the ceiling returns VALUE_ABOVE_CEILING.

#### SC-m4ug — Generated artifacts

An artifact above 16 MiB requires the installation grant for large generated files. Even with that
grant, the smaller of 20 MiB and the applicable file bound applies. A smaller project bound rejects
both forms before storage.

### BR-u4qb — A partial upload does not leave an object without a canonical File

An unconfirmed write must remain reserved until registration or confirmed cleanup. An aborted stream
with no possible object write must relinquish its reservation.

If the object has already been written to the storage, but creating the canonical File, S3Object,
and lifecycle records does not complete successfully, the command must release its reservation for
cleanup and report the error. The garbage collector must then delete the written object. The command
must not delete it itself: when the response of a commit is lost, the object may already belong to a
File. A successful payload is not allowed until both stages are completed.

#### SC-u4qc — Error after the object is written

The storage accepted the binary object, after which the transaction of the canonical records failed.
The command reports the error and leaves no partial File or lifecycle. The next run of the garbage
collector deletes the written object without waiting for the reservation to expire.

### BR-v1pa — An avatar is uploaded into the ownership of the current user's profile

An avatar must use the deployment and avatar bounds only. It must not require or consume an
organization policy, storage reservation or project allowance.

`profileAvatarUpload` must require an authenticated platform user, not require a project context,
accept a binary file via Admin GraphQL, and create a File owned by `user_profile/<currentUserId>`.
The owner identifier must not be accepted from the client. The created File must be available for
the subsequent atomic IAM command `userUpdateProfile`.

#### SC-v1pb — A user uploads their own avatar

An authenticated user uploads a valid profile image. Media stores the file owned by the
`user_profile` of this user and returns the File without user errors.

#### SC-v1pc — Anonymous avatar upload

A request without a verified user gets `file: null` and `UNAUTHENTICATED`; the asset group, File,
lifecycle, and storage object are not created.

### BR-u5lg — A logo is uploaded into the ownership of the selected organization

`organizationLogoUpload` must require `org.profile:write` in the selected organization and must not
require a project. It must accept only an image, count it in the storage of the organization, and
create a File owned by `organization/<organizationId>`. The owner identifier must not be accepted
from the client. The created File must be available for the subsequent `organizationUpdate`. The
upload and the pages of the organization must return the File although no project is selected.

#### SC-u5lg — An owner sets the logo of the organization

The owner uploads an image and saves the organization with the returned File. The organization shows
the logo. The same image uploaded as an avatar is refused with `MEDIA_FILE_FORBIDDEN`.

#### SC-u5lh — A member without the permission uploads a logo

A member without `org.profile:write` uploads an image. The request is denied, and no File or storage
object is created.

### BR-gq40 — File creation accepts one typed source

`Mutation.fileCreate` must require `project.data:write` on the selected project and exactly one
non-null branch of `FileCreateInput`. Multipart uploads must map `variables.input.upload.file`. The
external branch must register metadata without downloading the URL. Both branches must return `file`
and `userErrors` with field paths relative to their actual input branch. Avatar uploads must
continue to use the current platform user. Private evidence and private app files must never be
exposed as ordinary library uploads.

#### SC-gq40 — A missing or ambiguous source

A client supplies neither source, a null source or both sources. The response contains no file and
an error at `input`. No binary upload, external command or URL import starts.

#### SC-gq41 — A new project uploads and reads a file

A project with configured storage uploads an image using the multipart map. The file appears in the
active library and is readable by ID without a separate bucket or CDN management mutation. An avatar
and a private library object are absent from this connection.

### BR-mau1 — Each managed object has a recoverable registration

Managed project and organization assets must share one organization storage gauge. A stream must
reserve bounded space and extend it under lock before accepting more bytes. Registration must
convert reserved to actual bytes and release surplus in the file commit. Repeated settlement must
not charge twice. External references must not consume storage.

Media must reserve a unique storage address for each new upload before writing bytes. A file, its
provider data, deletion state, required attachment and registration outcome must commit together.
Closing an owner must stop admission and wait for or compensate outstanding writes. An external
reference must not allocate an object. The same application command must return its committed file
only for matching content, metadata, owner and installation.

#### SC-mau1 — Interrupted registration

Storage accepts a document and the process exits before registering the file. The incomplete attempt
can be found and removed without touching a later upload or any committed object.

#### SC-mau3 — The storage write fails

Storage rejects or times out the write of a reserved address. The reservation is marked abandoned at
once, so reconciliation removes the key and a closing owner does not wait for it to expire.

#### SC-mau4 — Repeat a command after its file is gone

An application repeats a command whose committed file has expired or was permanently deleted. Media
registers a new file for the same command instead of reporting a conflict. An expired predecessor
loses the link of that command and becomes collectable.

#### SC-mau2 — Close while writing

A project closes while the object is being written. The late registration is refused and cleanup
accounts for the reserved address before the group disappears.

#### SC-m4us — Two writers contend for storage

Two projects belonging to one organization compete for the last bytes. Only one object is written.
An interrupted writer repeats registration with the original attempt and gets the same file. An
organization asset counts against the same gauge. A personal avatar does not.

### BR-pe47 — Stage an installation's evidence before claiming it

An authorized App requesting generated private evidence must use its own `<appCode>.evidence` role
and entity type, the `apps` service and its installation ID. The App must have permission to claim
evidence. Media creates the file without an active reference. A first claim is allowed within 24
hours. Repeating the same successful claim must preserve its link.

#### SC-pe47 — Replay before evidence is claimed

The same installation repeats an identical upload command. Both results identify one private file.
Claiming the file adds one reference and protects it from unclaimed evidence collection.
