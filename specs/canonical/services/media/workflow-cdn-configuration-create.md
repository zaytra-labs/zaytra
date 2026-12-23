---
id: "2ub3"
type: feature
title: "Internal `cdnConfigurationCreate` workflow"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
  - services/media/src/workflows/cdn-configuration-create/CdnConfigurationCreateWorkflow.ts
  - services/media/src/workflows/cdn-configuration-create/scripts/CdnConfigurationCreateScript.ts
  - services/media/src/infrastructure/cdn/CdnDeliveryService.ts
  - services/media/src/infrastructure/media/urlFetchPolicy.ts
  - services/media/src/infrastructure/cdn/normalizeSettings.ts
  - services/media/src/infrastructure/cdn/transformSchema.ts
  - services/media/src/repositories/CdnConfigurationRepository.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-cc1a — A CDN configuration is created only for an allowed project

`cdnConfigurationCreate` must require the `write` permission on the `project.data` resource in the
domain `project:<projectId>` of the organization from the workflow context. The configuration must
belong to the project-owned asset group of the selected project; if the group is missing, the
workflow may create it only for this project. Input parameters must not allow selecting another
asset group. An access error must occur before the group, the configuration, and the event are
created.

#### SC-cc1b — Creating a setting of the current project

An allowed user creates a configuration in the selected project domain. It appears only in the
internal configuration for this project and is not accessible to another tenant.

#### SC-cc1c — Attempt to write without permission

A user without `project.data:write` calls the command. The configuration and the asset group are not
created, and `cdnConfigurationCreated` is not published.

### BR-cc2v — Identifying fields and URLs are normalized before validation

`name`, `provider`, and `baseUrl` must be non-empty after trimming; their maximum lengths must be
128, 64, and 2048 characters respectively. `baseUrl` must be an absolute HTTP(S) URL without
userinfo, query, and fragment, and be stored with a canonical lower-case/IDNA host, the default port
removed, and no trailing `/`. Loopback, link-local, and private hosts must not be accepted unless
they are in an explicit development allowlist. A violation must return `INVALID_BASE_URL`.
`pathPrefix` must be stored after trimming without leading and trailing `/`; segments `.` and `..`,
backslash, control characters, and pre-encoded path/query delimiters are not allowed. `signingMode`
and `transformStrategy` must be stored after trimming, and empty `secretRef` and `urlTemplate` as
`null`. An invalid value must return a user error for the field and `configuration: null`, and must
not create a record.

#### SC-cc2w — Normalization of the CDN URL and prefix

The command passes an HTTP(S) base URL with surrounding whitespace and a trailing `/`, and a path
prefix with several leading and trailing `/`. The stored configuration contains the canonical URL
and prefix.

#### SC-cc2x — Invalid base URL

`baseUrl` is a relative URL, uses a protocol other than HTTP(S), has a private host, userinfo, or a
query, or cannot be parsed as a URL. The result contains `INVALID_BASE_URL` for `baseUrl`; there is
no record and no event.

### BR-cc3n — Signing and the URL template must not create an unsafe configuration

When `signingMode` is other than `NONE`, a non-empty `secretRef` must be set; a secret value must
not be accepted instead of a reference, must not be stored in `providerConfig`, and must not be
returned in the event. A non-empty `urlTemplate`, after substituting supported parameters, must
resolve to the same origin as `baseUrl`; otherwise the command must return `INVALID_URL_TEMPLATE`.
Storing an adapter key absent from the current runtime registry is allowed, but must not declare
such an adapter available and must not bypass the safe delivery fallback.

#### SC-cc3p — Signing without a secret reference

The command enables a signing mode other than `NONE` and does not pass `secretRef`. The result
contains `SECRET_REF_REQUIRED`, and the configuration is not created.

#### SC-cc3q — The template changes the origin

Substituting a test object path into `urlTemplate` produces a URL of another origin. The command
gets `INVALID_URL_TEMPLATE`, and the unsafe template is not stored.

#### SC-cc3r — The adapter will be connected later

The configuration contains a non-empty key of a transform adapter not yet registered in the runtime
and passes the other checks. It is stored, and delivery before registration uses the documented
fallback with an unavailable adapter error.

### BR-cc7h — The URL template uses a closed set of safe placeholders

`urlTemplate` may contain only `{baseUrl}`, `{pathPrefix}`, `{objectPath}`, `{width}`, `{height}`,
`{format}`, `{scale}`, `{quality}`, `{fit}`, `{gravity}`, and `{query}`. `{objectPath}` must be
present exactly once and be encoded by segments; `{query}` is the encoded query string of the
transform; the other transform values must be encoded as separate query/path components. An unknown,
nested, or unclosed placeholder, literal userinfo or a fragment, a change of scheme/host/port, or a
result outside the `baseUrl` origin must return `INVALID_URL_TEMPLATE`. The check must be performed
on path and transform values with reserved characters, not only on a simple test word.

#### SC-cc7j — Safe template with a transform

The template contains `{objectPath}` and supported transform placeholders. The check with reserved
characters keeps the origin and encodes the values once, and the configuration is created.

#### SC-cc7k — Unknown placeholder

The template contains `{token}` or two `{objectPath}`. The command gets `INVALID_URL_TEMPLATE`;
there is no record and no event.

### BR-cc8m — JSON configurations have a closed shape and limited size

`providerConfig` and `transformConfig` must each be JSON objects with a depth of at most 8, at most
256 keys, and at most 64 KiB in canonical UTF-8 serialization. An array or scalar at the root, a
non-finite number, prototype-pollution keys, and credentials are not allowed. `transformConfig` may
contain only the defaults, ranges, allowlists, and `parameterMap` listed by the CDN delivery
contract; min must not exceed max, quality must be within 1..100, scale a positive integer,
dimensions positive integers, and allowlists unique non-empty values. An invalid `transformConfig`
must return `INVALID_TRANSFORM_CONFIGURATION`. `providerConfig` holds public options of the provider
and must not contain a secret, token, password, private key, or access key; such values must be
stored only via `secretRef`. An invalid `providerConfig` must return `INVALID_PROVIDER_CONFIG`.

#### SC-cc8n — Valid transform config

The configuration sets consistent ranges, defaults, allowlists, and a parameter map. The JSON is
stored in canonical form and used by the delivery service without undescribed keys.

#### SC-cc8p — A credential is placed in providerConfig

The object contains an access token field or exceeds the limit. The command returns
`INVALID_PROVIDER_CONFIG`, does not store the value, and does not publish an event.

### BR-cc4e — Missing settings get canonical default values

In the absence of optional fields, the configuration must get `pathPrefix: ""`, `enabled: true`,
`isDefault: false`, `signingMode: NONE`, `transformStrategy: NONE`, `secretRef: null`,
`urlTemplate: null`, and empty objects for `providerConfig` and `transformConfig`. If a trusted
internal call creates a configuration with `isDefault: true`, it must be enabled regardless of the
passed `enabled`.

#### SC-cc4f — Creation with a minimal set

Only `name`, `provider`, and a valid `baseUrl` are passed. The stored configuration is enabled, is
not the default, and contains canonical empty settings without `null` for JSON objects.

### BR-cc5t — Name and default are unique within the media library

An active configuration must be unique by the combination of asset group and normalized `name`. At
most one enabled default configuration may exist in an asset group at a time. When creating a new
default, the workflow must, in one transaction, clear `isDefault` on all other configurations of the
group and write the new one as `enabled: true`. Repeated or concurrent creation of a taken name must
return `ALREADY_EXISTS` for `name` without changing existing settings.

#### SC-cc5u — The name is taken in the same project

The asset group already has a configuration with this normalized name. The new command returns
`ALREADY_EXISTS`, `configuration` is `null`, and the existing record does not change.

#### SC-cc5w — Same name in different projects

Two projects create the same configuration name. Both commands succeed and create independent
records in their asset groups.

#### SC-cc5x — New default configuration

The group already has an enabled default configuration. A trusted command creates a new one with
`isDefault: true`; one transaction clears the previous default and sets the new one, never leaving
two defaults at the same time.

### BR-cc6r — Success is returned after commit and event publication

A successful result must contain the ID of the created configuration and an empty `userErrors`.
After the local commit, the workflow must durably publish exactly one `cdnConfigurationCreated`
event with `cdnConfigurationId` and `projectId`, the context of the current organization and user,
the subject of the configuration, and `emitKey: cdnConfiguration:<id>`. The `aggregate-mutation`
audit envelope of version `1` must describe the `cdnConfigurationCreate` command, the `CREATE`
action, and one create operation at position `0` without secret data. An error and a deduplicated
retry must not create a second record or event.

#### SC-cc6s — Successful creation

The configuration is atomically committed. The result contains its ID and empty errors, and Events
receives one event with the correct tenant, actor, and audit.

#### SC-cc6t — Events failure after creation

The local record exists, but publication temporarily fails. Resuming does not create a second
configuration and repeats only the durable publication with the same identity.

### BR-cc9r — Create retries use normalized content within the window

A start must use `time-window` idempotency of 5000 milliseconds with the tenant, the
`cdnConfigurationCreate` operation, and all normalized configuration fields. Actor, request ID, and
timestamp are not part of the content hash. An equivalent retry within the window must return the
original result; after the window, the name is checked by the regular unique constraint. Creations
by different tenants are not merged.

#### SC-cc9s — Retry after a lost response

The client repeats the same configuration within five seconds after losing the response. One
workflow runs, and there is one configuration and one event.
