---
id: "m7rf"
type: feature
title: "Admin API `File` read model contract"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
  - services/media/src/api/graphql-admin/schema/file.graphql
tags:
  - admin
  - graphql
  - query
  - file
  - read-model
---

## Requirements

### BR-c2v8 — `File` represents a file only from an allowed media scope

A `File` object returned by a media query must belong to an asset group allowed by the contract of
the consuming field and pass authorization of the current request. Its `id` and all IDs of nested
entities must be global IDs of the correct type; internal storage keys must not be exposed. Nested
references to a file that is not accessible in the current scope must return `null`, must not
perform a global lookup, and must not expose properties of another tenant's file.

#### SC-g5k1 — Representation of a file of the current project

The query returns an accessible file of the asset group of the selected project. `File.id` is
encoded as a global ID of type `File`, and the selection of nested fields reads only this canonical
record and the relations allowed for it.

#### SC-y9s3 — Inaccessible preview file

An accessible file has `previewFileId` set, pointing to a file that is missing, deleted, or not
accessible to the current subject. The `previewFile` field is `null`, and the data and tenant of the
target file are not exposed.

### BR-p4a6 — `File` fields reflect a consistent canonical state

The fields for provider, media type, processing, metadata, dimensions, duration, name, MIME type,
extension, size, sources, and timestamps must reflect the canonical state of the selected record at
read time. `dimensions` must be non-null only when both width and height are present. `s3Data` must
be returned only for `S3`, and `externalData` only for external providers that own such a contract;
for a provider to which it does not apply, the corresponding field must be `null`. Missing nullable
values must not be replaced with fabricated values.

#### SC-n8e2 — Reading an S3 file

An accessible file of provider `S3` has a width and height and has no external provider data. The
response returns its canonical scalar fields, a non-null `dimensions`, and `s3Data`, while
`externalData` is `null`.

#### SC-d1h7 — Reading external media without dimensions

An accessible file of an external provider has no width or height. The response returns
`externalData`, `dimensions: null`, and `s3Data: null`, without substituting zero dimensions or fake
S3 details.

### BR-u6t9 — Delivery URL and origin URL have distinct semantics

`File.originUrl` must return the canonical provider URL before CDN routing and transformations.
`File.url(transform, country)` must be computed for the current request using the same rules for CDN
selection, transform validation, and safe fallback as `MediaQuery.cdnDeliveryPreview`; it must not
change the file or settings. For a private object a signed URL with a validity of 300 seconds and a
`private, no-store` policy must be returned without exposing the secret, rather than a public CDN
URL. An unexpected error building a required URL must not be masked with an empty string.

#### SC-q3m5 — URL with an allowed CDN transform

For a public S3 file an applicable CDN configuration is selected, and the transform is allowed by
its constraints. `originUrl` remains the canonical provider URL, while `url` contains the computed
delivery URL and does not create records or state changes.

#### SC-z7b4 — URL of a private object

The file is marked private and has an accessible storage object. `url` returns a short-lived private
URL with a no-public-caching policy, does not apply the public CDN configuration, and does not
expose the secret reference.

### BR-w5j2 — File lifecycle and usage do not expose other tenants' references

Lifecycle fields must reflect the actual deletion state of the selected file. For an active file
without a separate state record, `deletionState` must be `ACTIVE` and the deletion error fields must
be `null`. `usage` of an active file must count unique accessible references by entity type and keep
`totalCount` consistent with `byEntity`; for a soft-deleted file it must return `fileActive: false`,
`totalCount: 0`, and `byEntity: []` without traversing references. Counting must not expose the
identities or number of references from another tenant scope. `byEntity` elements must have a
positive `count` and a unique non-empty canonical `entityType`, and must be sorted by `entityType`
in binary order; zero groups are not returned.

#### SC-r2f8 — Usage of an active file

An active file is used by several entities of the current accessible scope. The response returns
`fileActive: true`, the number of unique entities per type, and a consistent sum in `totalCount`,
without listing the entities themselves.

#### SC-k8x6 — Usage of a deleted file

A soft-deleted file is read through a field that explicitly allows deleted files. Its `usage`
contains `fileActive: false`, a zero total count, and an empty breakdown, even if historical
references still exist.

### BR-n3d7 — Prepared sources have a stable and safe read contract

`File.sources` must contain only relations owned by the selected File to accessible source Files of
the same asset group. Elements must be ordered by `kind`, then `sortOrder`, then the stable ID of
the source File. `MediaSource.sourceFile` must not perform a global lookup; a missing, permanently
deleted, or foreign required target must fail the element with a referential integrity error. A
soft-deleted source File may be shown only in a read contract that explicitly allows trash; the
active view must not expose it through a nested relation.

#### SC-v5p1 — Several prepared sources

An active File has several source relations of its asset group with the same kind or sort order. The
response returns each relation once in canonical order and resolves the source File within the same
tenant scope.

#### SC-a9r5 — Corrupted source relation

A relation points to a missing or foreign source File. The required field reports a referential
integrity violation, does not perform a global lookup, and does not expose properties of the target.

### BR-h7k2 — The S3 read model exposes only allowed addressing information

`S3ObjectData.bucketId` must be a global ID of type `Bucket`. `objectKey` may be returned only as
the address of an object inside an already authorized Bucket of the selected media scope; it is not
a credential and must not contain an endpoint, access key, secret, signing material, or data of
another tenant. If the access policy does not allow viewing the object address, the whole `s3Data`
must be `null` rather than a partially masked object. `etag` and `storageClass` must reflect
canonical metadata and must not be computed from the URL.

#### SC-f1w8 — Reading an allowed S3 address

The subject can read the File and its Bucket. The response contains a global `bucketId`, the exact
`objectKey`, and canonical metadata without access credentials or signed parameters.

#### SC-c6z3 — S3 metadata not accessible to the subject

The File is accessible, but a separate policy forbids exposing the object address. `s3Data` is
`null`, and the bucket, object key, and the existence of the object are not exposed through partial
fields or an error.

### BR-fa8p — App files are private and isolated by the App namespace

A file created by an App must be private and must not be returned by the general Admin API for
files, including reads, URLs, and delivery preview. An App must create, read, issue a temporary
link, and attach evidence only in roles prefixed with its own App code when the contract permission
is granted. The 20 MiB limit for a single created file must be provided by the declared and granted
permission `media.largeGeneratedFiles`; without it the standard limit applies.

#### SC-fa8p — App document and a foreign namespace

An App creates a private PDF in its role. The general Admin API file query does not find it, while
the App gets the content and a temporary link. An attempt by the same App to use a role prefixed
with another App's code is rejected. A compiled document larger than the standard limit is accepted
only when the increased-limit permission is granted.
