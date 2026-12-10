---
id: "a6tp"
type: feature
title: "Admin API mutation `MediaMutation.cdnConfigurationTest`"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - MediaMutation.cdnConfigurationTest
implementation:
  - services/media/src/api/graphql-admin/schema/base.graphql
  - services/media/src/api/graphql-admin/schema/cdn.graphql
  - services/media/src/scripts/cdn/CdnConfigurationTestScript.ts
includes:
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - admin
  - graphql
  - mutation
  - cdn
---

## Requirements

### BR-ct1a — CDN testing is available only to the project settings administrator

`MediaMutation.cdnConfigurationTest` must require a verified administrator context of the selected
project and the effective permission `project.data:write` in the domain `project:<projectId>`. The
input must not accept an asset group or tenant identity. The denial must happen before resolving the
secret reference, calling an adapter, or reading the media storage, and must not reveal whether
another project has settings.

#### SC-ct1b — Allowed test of a draft configuration

An administrator with `project.data:write` passes a valid configuration and `objectPath`. The
operation only performs a safe computation of the preview result in the scope of the selected
project.

#### SC-ct1c — Reader without write permission

The subject has only `project.data:read`. The operation returns `FORBIDDEN`, does not resolve the
secret reference, and does not call the transform or signing adapter.

### BR-ct2v — The draft configuration is validated against the canonical create contract

The `configuration` fields must be normalized and validated using the same rules for URL, template,
signing, provider JSON, transformations, and adapter keys as `cdnConfigurationCreate`, but without
the name uniqueness check and without creating an asset group. `enabled` must not prevent an
explicit test of a draft and must not change routing of the selected project. All errors must have a
path prefixed with `input.configuration`.

#### SC-ct2w — Testing a disabled configuration

A valid configuration is passed with `enabled: false`. The explicit test still computes its delivery
URL but does not make the configuration available for regular routing.

#### SC-ct2x — Unsafe URL template

The template changes the origin or contains an unsupported placeholder. The result contains
`INVALID_URL_TEMPLATE` at the exact path and `preview: null`; adapters are not called.

### BR-ct3n — The object path is a relative safe key

After trimming surrounding whitespace, `objectPath` must be a non-empty string of at most 2048
characters, split by `/` into non-empty UTF-8 segments. An absolute URL, a leading `/`, `.` or `..`
segments, control characters, a backslash, NUL, and already encoded path, query, or fragment
separators must return `INVALID_OBJECT_PATH`. Each segment must be encoded exactly once when
building the URL; the path must not be interpreted as a Bucket name or an internal File ID.

#### SC-ct3p — Safe nested object path

A path of several valid segments with a space and Unicode is passed. The preview computation encodes
each segment exactly once and keeps the configured CDN origin.

#### SC-ct3q — Escaping the path boundaries

The path contains `../`, a backslash, or an absolute URL. The operation returns
`INVALID_OBJECT_PATH` without calling an adapter and without reading the object storage.

### BR-ct4e — The test result uses the safe preview contract

On success `preview` must contain the computed `url`, `originUrl`, `fallback`, and `userErrors`
according to the common CDN delivery contract, but `configuration` and `routingRule` must be `null`,
since a draft is not a canonical entity and has no global ID. An unavailable adapter or an invalid
transformation must return a safe fallback and stable errors; an unexpected system error must
surface as a GraphQL error rather than as a successful `preview: null`.

#### SC-ct4f — Successful adapter test

The draft configuration, object path, and transformation are valid, and the adapters are available.
The preview result contains the final URL, `fallback: false`, and empty errors, and does not return
a fake configuration or routing rule.

#### SC-ct4g — Adapter unavailable

An unregistered adapter is specified. The preview result returns an origin fallback and the safe
code `TRANSFORM_ADAPTER_UNAVAILABLE` or `SIGNING_ADAPTER_UNAVAILABLE` without internal runtime data.

### BR-ct5t — A configuration test creates no canonical state or events

The operation must not create or change an asset group, CDN configuration, routing rule, File,
Bucket, secret, adapter registration, mutation audit record, or integration event. A repeat with the
same inputs and an unchanged registry must produce the same selection and errors; only the URL
signature may differ, if the adapter uses the allowed current time.

#### SC-ct5u — Repeating the test

An administrator tests the same draft twice. No records appear in the media storage or Events, and
the semantics of the preview result match except for the short-lived signature.
