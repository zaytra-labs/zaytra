---
id: "m7rf"
type: feature
title: "Admin API `File` read model contract"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
  - services/media/src/infrastructure/cdn/CdnDeliveryService.ts
  - services/media/src/infrastructure/cdn/routingConditions.ts
  - services/media/src/infrastructure/cdn/transformSchema.ts
  - services/media/src/resolvers/admin/FileResolver.ts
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
`File.url(transform, country)` must be computed for the current request using the canonical CDN
selection, transform validation and safe fallback rules. Delivery must not change the file or
settings. A private object is not returned by the Admin API; its owning App must get a signed URL
with a validity of at most 300 seconds and a `private, no-store` policy without exposing the secret,
rather than a public CDN URL. An unexpected error building a required URL must not be masked with an
empty string.

#### SC-q3m5 — URL with an allowed CDN transform

For a public S3 file an applicable CDN configuration is selected, and the transform is allowed by
its constraints. `originUrl` remains the canonical provider URL, while `url` contains the computed
delivery URL and does not create records or state changes.

#### SC-z7b4 — URL of a private object

The file is marked private and has an accessible storage object. Its owning App gets a short-lived
private URL with a no-public-caching policy, does not apply the public CDN configuration, and does
not expose the secret reference.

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
Media reports the code `MEDIA_SOURCE_INTEGRITY`; the public gateway shows the client only an
internal error, as for every other fault of the stored data.

### BR-h7k2 — The S3 read model exposes only allowed addressing information

`S3ObjectData.bucketId` must be a global ID of type `Bucket`. `objectKey` may be returned only as
the address of an object inside an already authorized Bucket of the selected media scope; it is not
a credential and must not contain an endpoint, access key, secret, signing material, or data of
another tenant. The address has no access policy of its own: a subject who may read the File may
read `s3Data`, and a subject who may not read the File receives neither. `etag` and `storageClass`
must reflect canonical metadata and must not be computed from the URL.

#### SC-f1w8 — Reading an allowed S3 address

The subject can read the File and its Bucket. The response contains a global `bucketId`, the exact
`objectKey`, and canonical metadata without access credentials or signed parameters.

#### SC-c6z3 — S3 metadata of an inaccessible File

A subject of another project requests an S3 File with its `s3Data`. The whole File is `null`, and
the bucket, object key, and the existence of the object are not exposed through partial fields or an
error.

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

### BR-u3h5 — Automatic routing selects a deterministic applicable configuration

Without `configurationId` the field must consider only the enabled routing rules of the file's asset
group in ascending `priority` order and then by stable ID. The first rule whose conditions match the
media type, provider, extension, MIME type, size, and the country normalized to upper case must be
selected only if the linked configuration exists and is enabled. If no rule is selected, the enabled
default configuration of the same group must be used. If no configuration is found, a public file
must return the origin fallback without a fabricated configuration or rule.

#### SC-l4r7 — The first matching rule is selected

Several enabled rules match the file and country. The delivery service selects the rule with the
lowest `priority`, breaks ties by stable ID, returns its enabled configuration, and does not apply
subsequent rules.

#### SC-m8z2 — Matching rule with a disabled configuration

The first matching rule refers to a disabled configuration, and the next rule is applicable and
refers to an enabled one. The delivery service skips the first, selects the next, and does not
return the disabled configuration as an active delivery route.

#### SC-k7s6 — No rules and no default

No valid rule and no enabled default configuration is found. The response returns identical `url`
and `originUrl`, `fallback: true`, `configuration: null`, `routingRule: null`, and an empty
`userErrors` list.

### BR-p5n9 — The transform is merged and validated before building the delivery URL

The effective transform must merge the request's `maxWidth`, `maxHeight`, `preferredContentType`,
`scale`, `quality`, `fit`, and `gravity` on top of the same-named overrides of the selected rule and
the configuration defaults. Configuration constraints on these values must be checked before calling
the adapter. Before config-specific constraints, `maxWidth` and `maxHeight` must be integers from 1
to 16384, `scale` an integer from 1 to 4, and `quality` an integer from 1 to 100; the default value
`scale: 1` is subject to the same check. `fit`, `gravity`, and `preferredContentType` are limited by
GraphQL enums. An invalid value must return the origin fallback, the selected `configuration` and
`routingRule`, `fallback: true`, and one or more `TRANSFORM_OUT_OF_RANGE` or
`TRANSFORM_VALUE_NOT_ALLOWED` errors with a path inside `transform`. The adapter must not be called
for a transform known to be invalid.

#### SC-a2j4 — A valid transform overrides defaults

The request sets valid `maxWidth`, `maxHeight`, `fit`, `preferredContentType`, and `quality`. These
values take precedence over rule overrides and defaults; the delivery service builds a CDN URL and
returns empty `userErrors`.

#### SC-v9e1 — The transform violates configuration constraints

The requested `quality` is outside the allowed range, and `preferredContentType` is not in the
allowed list. The delivery service returns the origin URL as the delivery URL, `fallback: true`, and
errors for both fields without calling the transform or signing adapter.

### BR-d2q6 — The internal delivery result safely reports delivery and fallback

On successful public CDN delivery, `url` must contain the final URL, `originUrl` the canonical
provider URL, `fallback` `false`, and `userErrors` `[]`. An error or absence of a registered
transform/signing adapter, an adapter failure, or a URL outside the origin of the selected CDN
configuration must return `url` equal to `originUrl`, `fallback: true`, and the corresponding safe
error without secret text or an internal exception. For a non-S3 public file without a storage
object, the origin fallback must be used without an error. For a private file a signed URL with a
validity of 300 seconds, or less if the file expires sooner, and a `private, no-store` policy must
be returned, with `fallback: false` and `originUrl: null`, because a private object has no public
address, and without a public CDN configuration or routing rule.

#### SC-h6f3 — Successful CDN delivery

The configuration and adapters are available, the transform is valid, and the final URL stays within
the configured CDN origin. The delivery service returns the final URL, the selected objects,
`fallback: false`, and empty `userErrors`.

#### SC-z1b8 — Adapter unavailable or failed

The selected configuration refers to an unregistered adapter, or the adapter fails with an error.
The delivery service returns the origin fallback and a safe adapter error code, and does not expose
the secret reference, credentials, or the original exception.

#### SC-r7u5 — Delivery of a private file

A private S3 file has an accessible storage object. The delivery service returns a private URL
signed for 300 seconds with a `private, no-store` policy, `originUrl: null`, `fallback: false`,
`configuration: null`, `routingRule: null`, and empty `userErrors`, without applying public CDN
routing.

### BR-x4t2 — Delivery is a read operation without side effects

Running the delivery service must not create or change a file, asset group, CDN configuration,
routing rule, secret, adapter registration, or domain mutation audit record. Identical inputs with
unchanged data and registry must yield a semantically identical selection and errors; only the
short-lived signature of a private URL may differ.

#### SC-w9c4 — Repeating delivery

An administrator requests delivery twice with identical inputs and unchanged state. The selection of
configuration, rule, fallback, and errors match, and the canonical state and registry remain
unchanged.

### BR-q1b5 — An unknown country selects no country-specific rule

`country` must be normalized to upper case before routing and compared with the ISO 3166-1 alpha-2
codes of the rules. A missing country, an empty string, and any value that is not such a code must
not select a country-specific rule and must not be an error: the remaining rules and the default
configuration apply.

#### SC-q1b6 — Country normalization

The client passes `ua`. Routing compares `UA` and may select the corresponding enabled rule.

#### SC-q1b7 — Invalid country

The client passes a three-letter code or a string with a digit. The delivery service does not apply
a country-specific rule and returns the delivery of the next applicable rule or the default
configuration without an error.

### BR-e8k3 — Routing conditions have closed typed semantics

A rule's `conditions` may contain only `mediaTypes`, `mimeTypes`, `providers`, `extensions`,
`countries`, `minSizeBytes`, and `maxSizeBytes`. Arrays must contain unique non-empty strings; media
type and provider are normalized to upper case, extension to lower case without a leading dot,
country to upper-case ISO 3166-1 alpha-2, and MIME to lower case, which may end only with the
supported wildcard `/*`. Sizes must be non-negative safe integers, and min must not exceed max. An
unknown key or a wrong type makes the rule invalid and must not be silently treated as the absence
of a constraint.

#### SC-f4a7 — Matching normalized conditions

A rule contains a lower-case country, an extension with a dot, and a MIME wildcard. After canonical
normalization it matches a suitable File and a two-letter country and takes part in routing.

#### SC-n6u1 — Unknown condition of a stored rule

An unknown key or an array of the wrong type is found in the canonical state. The delivery service
skips the invalid rule and continues with the next rule or the default without executing arbitrary
logic.

### BR-s2w9 — Transform config and overrides use a canonical set of keys

`transformConfig` may set the defaults `defaultWidth`, `defaultHeight`, `defaultFormat`,
`defaultScale`, `defaultQuality`, `defaultFit`, `defaultGravity`; the constraints `minWidth`,
`maxWidth`, `minHeight`, `maxHeight`, `minScale`, `maxScale`, `minQuality`, `maxQuality`; the
allowlists `allowedFormats`, `allowedFits`, `allowedGravities`; and a string map `parameterMap` only
for supported transform parameters. Provider profiles may also define `valueMap` for translating
normalized values and `compose` for the documented single path or query options block. A composed
profile preserves the base path and unrelated query parameters and emits no flat transform fields.
`transformOverrides` may contain only `maxWidth`, `maxHeight`, `preferredContentType`, `scale`,
`quality`, `fit`, and `gravity`. Unknown keys, non-numeric ranges, min greater than max, empty
allowlist elements, and a mapping to a dangerous query parameter name must be treated as a
configuration error rather than ignored.

#### SC-y5d8 — Full transform precedence chain

The configuration sets defaults, the rule overrides some of the values, and the request one more
value. The delivery service obtains the canonical result in the order request, rule, configuration
and validates it against ranges and allowlists before the adapter.

#### SC-c9p4 — Corrupted transform configuration

A stored range has min greater than max, or the parameter map contains an unsupported key. The
delivery returns the origin fallback and `INVALID_TRANSFORM_CONFIGURATION` without calling adapters.

### BR-r7m6 — Delivery errors have a closed safe catalog

The contract must use `CDN_CONFIGURATION_NOT_FOUND`, `INVALID_TRANSFORM_CONFIGURATION`,
`INVALID_BASE_URL`, `SECRET_REF_REQUIRED`, `INVALID_URL_TEMPLATE`, `TRANSFORM_OUT_OF_RANGE`,
`TRANSFORM_VALUE_NOT_ALLOWED`, `TRANSFORM_ADAPTER_UNAVAILABLE`, `TRANSFORM_ADAPTER_FAILED`,
`SIGNING_ADAPTER_UNAVAILABLE`, and `SIGNING_ADAPTER_FAILED`. An adapter that returns a URL outside
the origin of the configuration has failed. An error must be bound to the most precise input path
and must not contain an exception message, a signed URL, a secret reference, or credentials.
Multiple errors must be returned in the order of the public transform fields, then the adapter
stages.

#### SC-h3x8 — Several safe errors

The transform violates two constraints, so the delivery service returns both errors in canonical
order without calling the adapter and without internal messages.

### BR-mpv4 — Origin, usage and visibility are independent

An ordinary image used as a poster must retain its library membership. Private documents and
processor-owned outputs must not contribute library rows, counts or cursors. Editing user JSON must
not change visibility, ownership, retention or delivery policy.

#### SC-mpv4 — A selected poster is a library asset

A user selects an existing image as a video poster. Removing the video preserves that image in the
library. Private documents remain absent even for a negated usage filter.

### BR-ds47 — Resolve prepared sources within the parent group

A public, active derived source in the parent's group must resolve through its source link. Library
discovery must continue to exclude derived files.

#### SC-ds47 — Read a prepared rendition

Reading a video returns its linked rendition as a non-null source file. Trashing the rendition
removes it from subsequent source lists.
