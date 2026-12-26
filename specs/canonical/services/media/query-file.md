---
id: "yd6x"
type: feature
title: "Admin API query `Query.file`"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - Query.file
implementation:
  - services/media/src/repositories/FileRepository.ts
  - services/media/src/loaders/FileLoader.ts
  - services/media/src/resolvers/admin/MediaQueryResolver.ts
  - services/media/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "qge5"
    ref: "[[specs/canonical/services/media/contract-media-read-context]]"
  - spec: "m7rf"
    ref: "[[specs/canonical/services/media/contract-file-read-model]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-e3n7 — `file` accepts only a global ID of type `File`

`Query.file(id)` must decode `id`, validating the namespace and the `File` type, before reading
the storage. A corrupted ID, an ID of another type, or an unsupported payload must fail the field
with the contract GraphQL error `BAD_USER_INPUT` without accessing the repository and without
attempting to treat the input as an internal key. Only a valid ID of a missing or inaccessible File
must return `null`; an error of a single nullable field must not be replaced with a successful
absence.

#### SC-j6p4 — Valid file ID

An administrator passes a global ID of type `File`. The field decodes it once, reads the file in the
scope of the selected project, and, if accessible, returns a `File` object according to the common
read model contract.

#### SC-c9u2 — ID of another type

An administrator passes a valid global ID of a CDN configuration or a corrupted string. The field
fails with `BAD_USER_INPUT`, does not pass the payload to the loader, and does not read the file.

### BR-a5d1 — `file` returns only an active file of the selected project

`Query.file` must look up a non-deleted file only in the project-owned asset group of the
selected project. A file that is missing, soft-deleted, or belongs to the asset group of an
organization, a user profile, another project, or another organization must be returned as `null`.
These cases must be indistinguishable by data, errors, and observable side indicators. The field
must not return a partial object and must not restore the record from a cross-request cache.

#### SC-v4g8 — Active file of the selected project

The ID points to an active file of the project-owned asset group of the selected project, and the
subject has read permission. The field returns a `File`, and nested fields read the same canonical
record.

#### SC-m1s9 — File of another tenant

The ID points to an existing active file of another project. The field returns `null`, does not
create an object resolver for the foreign record, and does not expose its provider, URL, state, or
existence.

#### SC-h7k3 — File is missing or deleted

An administrator passes, in turn, the IDs of a missing and a soft-deleted file of the selected
project. Both requests return `null` without a distinguishable reason; a deleted file is accessible
only through the list read contract explicitly intended for trash.

#### SC-fl47 — Incomplete project context

A lookup supplies the correct project and file IDs without a verified organization. It cannot
resolve a project-owned file.

### BR-t8q5 — Repeated file reads are limited to the current GraphQL request

The existence check and field loading of one `File` must use the loader of the current GraphQL
request with a key that includes the effective media scope. Repeated accesses may be combined within
the request, but the result and negative cache must not carry over between requests, projects, or
subjects with different access scopes.

#### SC-b2y6 — One file requested repeatedly

One GraphQL request selects the same accessible file through repeated fields or relations. The
accesses are combined without changing the result, and the next request of another project does not
receive the cached record or `null` of the previous tenant.

### BR-j4c8 — One File representation uses a consistent identity

After resolving a valid ID, the object resolver must pass to nested fields only the minimal File
identity and the effective media scope of the current request. All fields of one instance must load
the same canonical record; deletion or a change of accessibility between preload and a nested read
must fail the non-null representation with a contract error rather than mix values of different
versions or return a partial object of another tenant.

#### SC-q8m2 — File deleted between preload and field reads

A valid File was found when resolving the field but was permanently deleted before the required
nested state was loaded again. The resolver reports a representation consistency error and does not
substitute values from an earlier cross-request cache or a neighboring File.
