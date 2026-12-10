---
id: "zima"
type: feature
title: "Admin API query `MediaQuery.cdnDeliveryPreview`"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - MediaQuery.cdnDeliveryPreview
implementation:
  - services/media/src/api/graphql-admin/schema/base.graphql
  - services/media/src/api/graphql-admin/schema/cdn.graphql
includes:
  - spec: "qge5"
    ref: "[[specs/canonical/services/media/query-query-media-query]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-r4c8 — Preview accepts typed global IDs without relaxed reading

`fileId` must be decoded as a global ID of type `File`, and a passed `configurationId` as a global
ID of type `CdnConfiguration`, before reading the storage. If any ID is corrupted or has the wrong
namespace or type, the field must return a non-null `CdnDeliveryPreview` with `fallback: true`,
empty `url` and `originUrl`, `configuration: null`, `routingRule: null`, and `userErrors` containing
`code: INVALID_ID`. An invalid payload must not be passed to the repository as an internal key.

#### SC-e7v2 — Both IDs are valid

An administrator passes IDs of an active file and a CDN configuration of the correct types. The
field decodes them and continues reading only within the asset group of the selected project.

#### SC-n3k6 — One of the IDs is invalid

`fileId` is corrupted, or `configurationId` has the type of another entity. The response contains
`INVALID_ID` and a safe fallback contract with empty URLs; the file, configuration, and routing
rules are not read.

### BR-b9m1 — Preview resolves only an active file of the selected project

The file must be active and belong to a project-owned asset group of the selected project. A file
that is missing, soft-deleted, or belongs to another asset group must yield a safe result with
`fallback: true`, empty `url` and `originUrl`, `configuration: null`, `routingRule: null`, and a
`NOT_FOUND` error on the `fileId` field. The result must not allow distinguishing a foreign file
from a missing one.

#### SC-q5a9 — Active file of the current project

`fileId` points to an active file of the selected project. The field computes the preview from its
canonical provider URL and the settings of the same asset group.

#### SC-t1x7 — Foreign or deleted file

An administrator passes, in turn, the ID of a file of another project and of a soft-deleted file of
the current project. Both responses have the same safe `NOT_FOUND` contract, do not return an origin
URL, and do not read CDN settings of the foreign scope.

### BR-g6d4 — An explicit configuration is limited to the file's media library

A passed `configurationId` must take precedence over automatic routing and be resolved only among
the CDN configurations of the asset group of the found file. If there is no such configuration in
the group, the preview must return the file's canonical `originUrl` as `url`, `fallback: true`,
`configuration: null`, `routingRule: null`, and `userErrors` with the `configurationId` field and
the code `CDN_CONFIGURATION_NOT_FOUND`. A configuration of another asset group must not be loaded or
exposed.

#### SC-f2w8 — A configuration of the own group is explicitly selected

The ID points to a configuration of the file's asset group. The preview uses it regardless of
routing rules and returns this configuration and `routingRule: null`.

#### SC-y8p3 — Configuration of another project

A valid ID points to an existing configuration of another asset group. The response contains
`CDN_CONFIGURATION_NOT_FOUND`, uses the origin fallback, and does not expose properties of the
foreign configuration.

### BR-u3h5 — Automatic routing selects a deterministic applicable configuration

Without `configurationId` the field must consider only the enabled routing rules of the file's asset
group in ascending `priority` order and then by stable ID. The first rule whose conditions match the
media type, provider, extension, MIME type, size, and the country normalized to upper case must be
selected only if the linked configuration exists and is enabled. If no rule is selected, the enabled
default configuration of the same group must be used. If no configuration is found, a public file
must return the origin fallback without a fabricated configuration or rule.

#### SC-l4r7 — The first matching rule is selected

Several enabled rules match the file and country. The preview selects the rule with the lowest
`priority`, breaks ties by stable ID, returns its enabled configuration, and does not apply
subsequent rules.

#### SC-m8z2 — Matching rule with a disabled configuration

The first matching rule refers to a disabled configuration, and the next rule is applicable and
refers to an enabled one. The preview skips the first, selects the next, and does not return the
disabled configuration as an active delivery route.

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
values take precedence over rule overrides and defaults; the preview builds a CDN URL and returns
empty `userErrors`.

#### SC-v9e1 — The transform violates configuration constraints

The requested `quality` is outside the allowed range, and `preferredContentType` is not in the
allowed list. The preview returns the origin URL as the delivery URL, `fallback: true`, and errors
for both fields without calling the transform or signing adapter.

### BR-d2q6 — The preview result safely reports delivery and fallback

On successful public CDN delivery, `url` must contain the final URL, `originUrl` the canonical
provider URL, `fallback` `false`, and `userErrors` `[]`. An error or absence of a registered
transform/signing adapter, an adapter failure, or a URL outside the origin of the selected CDN
configuration must return `url` equal to `originUrl`, `fallback: true`, and the corresponding safe
error without secret text or an internal exception. For a non-S3 public file without a storage
object, the origin fallback must be used without an error. For a private file a signed URL with a
validity of 300 seconds and a `private, no-store` policy must be returned, with `fallback: false`,
without a public CDN configuration or routing rule.

#### SC-h6f3 — Successful CDN delivery

The configuration and adapters are available, the transform is valid, and the final URL stays within
the configured CDN origin. The preview returns the final URL, the selected objects,
`fallback: false`, and empty `userErrors`.

#### SC-z1b8 — Adapter unavailable or failed

The selected configuration refers to an unregistered adapter, or the adapter fails with an error.
The preview returns the origin fallback and a safe adapter error code, and does not expose the
secret reference, credentials, or the original exception.

#### SC-r7u5 — Preview of a private file

A private S3 file has an accessible storage object. The preview returns a private URL signed for 300
seconds with a `private, no-store` policy, the canonical `originUrl`, `fallback: false`,
`configuration: null`, `routingRule: null`, and empty `userErrors`, without applying public CDN
routing.

### BR-x4t2 — Preview is a read operation without side effects

Running the preview must not create or change a file, asset group, CDN configuration, routing rule,
secret, adapter registration, or domain mutation audit record. Identical inputs with unchanged data
and registry must yield a semantically identical selection and errors; only the short-lived
signature of a private URL may differ.

#### SC-w9c4 — Repeating the preview

An administrator runs the preview twice with identical inputs and unchanged state. The selection of
configuration, rule, fallback, and errors match, and the canonical state and registry remain
unchanged.

### BR-q1b5 — Country has an unambiguous public format

A non-empty `country` must, after trimming, be an ISO 3166-1 alpha-2 code of two ASCII letters and
be normalized to upper case before routing. An empty string must be treated as no country. Any other
value must return the origin fallback and `INVALID_COUNTRY` on the `country` field, and must not
select a country-specific rule.

#### SC-q1b6 — Country normalization

The client passes `ua`. Routing compares `UA` and may select the corresponding enabled rule.

#### SC-q1b7 — Invalid country

The client passes a three-letter code or a string with a digit. The preview returns
`INVALID_COUNTRY`, does not apply a country-specific rule, and does not call the adapter.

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

An unknown key or an array of the wrong type is found in the canonical state. The preview skips the
invalid rule, returns the safe diagnostic error `INVALID_ROUTING_RULE`, and continues with the next
rule or the default without executing arbitrary logic.

### BR-s2w9 — Transform config and overrides use a canonical set of keys

`transformConfig` may set the defaults `defaultWidth`, `defaultHeight`, `defaultFormat`,
`defaultScale`, `defaultQuality`, `defaultFit`, `defaultGravity`; the constraints `minWidth`,
`maxWidth`, `minHeight`, `maxHeight`, `minScale`, `maxScale`, `minQuality`, `maxQuality`; the
allowlists `allowedFormats`, `allowedFits`, `allowedGravities`; and a string map `parameterMap` only
for supported transform parameters. `transformOverrides` may contain only `maxWidth`, `maxHeight`,
`preferredContentType`, `scale`, `quality`, `fit`, and `gravity`. Unknown keys, non-numeric ranges,
min greater than max, empty allowlist elements, and a mapping to a dangerous query parameter name
must be treated as a configuration error rather than ignored.

#### SC-y5d8 — Full transform precedence chain

The configuration sets defaults, the rule overrides some of the values, and the request one more
value. The preview obtains the canonical result in the order request, rule, configuration and
validates it against ranges and allowlists before the adapter.

#### SC-c9p4 — Corrupted transform configuration

A stored range has min greater than max, or the parameter map contains an unsupported key. The
preview returns the origin fallback and `INVALID_TRANSFORM_CONFIGURATION` without calling adapters.

### BR-r7m6 — Delivery errors have a closed safe catalog

The contract must use `INVALID_ID`, `NOT_FOUND`, `CDN_CONFIGURATION_NOT_FOUND`,
`INVALID_ROUTING_RULE`, `INVALID_TRANSFORM_CONFIGURATION`, `TRANSFORM_OUT_OF_RANGE`,
`TRANSFORM_VALUE_NOT_ALLOWED`, `TRANSFORM_ADAPTER_UNAVAILABLE`, `SIGNING_ADAPTER_UNAVAILABLE`,
`ADAPTER_FAILED`, and `INVALID_DELIVERY_URL`. An error must be bound to the most precise input path
and must not contain an exception message, a signed URL, a secret reference, or credentials.
Multiple errors must be returned in the order of the public transform fields, then the routing and
adapter stages.

#### SC-h3x8 — Several safe errors

The transform violates two constraints, so the preview returns both errors in canonical order
without calling the adapter and without internal messages.
