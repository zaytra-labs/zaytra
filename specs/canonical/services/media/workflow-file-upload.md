---
id: "q8mu"
type: feature
title: "`fileUpload` workflow"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
  - services/media/src/scripts/file/FileUploadScript.ts
  - services/media/src/api/graphql-admin/server.ts
  - services/media/src/resolvers/admin/MutationResolver.ts
tags:
  - admin
  - graphql
  - upload
  - file
---

## Requirements

### BR-u4p7 — A binary file is uploaded into the media library of the current project

`fileUpload` must accept a file via multipart Admin GraphQL, limit the size of a single file to 50
MiB, and allow only supported image and video types. The actual type must be determined by the
content, not only by the passed name or MIME type. A successful upload must create a File of
provider `S3`, a storage object in the bucket of the current project, and an active lifecycle state,
and then return the created File without user errors.

#### SC-u4p8 — Uploading a valid image

An authorized user uploads a non-empty JPEG of an allowed size into the selected project. The result
contains a File with the original name, the actual MIME type, and the size; the object is available
in the storage of this project and can be linked to a product being created or edited.

#### SC-u4p9 — Attempt to upload unsupported content

The request passes a file whose content is not one of the allowed images or videos. The command is
rejected, and the File, lifecycle, and storage object are not created.

#### SC-u4qa — Exceeding the size limit

The stream size exceeds 50 MiB. The command stops reading, returns an error, and leaves no File,
lifecycle, or storage object.

### BR-u4qb — A partial upload does not leave an object without a canonical File

If the object has already been written to the storage, but creating the canonical File, S3Object,
and lifecycle records does not complete successfully, the written object must be deleted. A
successful payload is not allowed until both stages are completed.

#### SC-u4qc — Error after the object is written

The storage accepted the binary object, after which the transaction of the canonical records failed.
The command reports the error, deletes the written object, and leaves no partial File or lifecycle.

### BR-v1pa — An avatar is uploaded into the ownership of the current user's profile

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
