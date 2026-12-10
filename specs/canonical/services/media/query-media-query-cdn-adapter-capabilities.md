---
id: "l903"
type: feature
title: "Admin API query `MediaQuery.cdnAdapterCapabilities`"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - MediaQuery.cdnAdapterCapabilities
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

### BR-a8g2 — Capabilities reflect the CDN adapters actually available

`MediaQuery.cdnAdapterCapabilities` must return a snapshot of the keys of transform and signing
adapters registered and available in the runtime serving the request. `transformStrategies` must not
contain signing keys, and `signingModes` must not contain transform keys. A key that is
unregistered, unloaded, or only stored in a tenant configuration must not be declared available.

#### SC-w4n7 — The runtime contains adapters of both kinds

At the time of the request, transform and signing adapters are registered. The response returns each
key in the corresponding non-null list, and the client can tell apart the availability of the two
kinds of adapters.

#### SC-k1r6 — Configuration with an unavailable adapter

A project CDN configuration stores a key for which there is no registration in the current runtime.
The key does not appear in the capabilities merely because the configuration exists.

### BR-f3p9 — Capability keys are normalized, unique, and safe

Each returned key must be a non-empty normalized string in the case of the canonical registry key
and appear in its list at most once. An empty registry must return `[]`, and each list must be
sorted by canonical key in binary order; the field and both lists must remain non-null. The response
must not contain adapter functions, secret references, provider credentials, tenant configuration,
or other internal runtime data.

#### SC-z6d5 — Re-registration of a normalized key

An adapter is registered again with a key that differs in whitespace or case. The capabilities
return one normalized key for the registration actually in effect, without a duplicate.

#### SC-c7y4 — No adapters registered

The runtime has no transform or signing adapters. The response contains `transformStrategies: []`
and `signingModes: []`, does not return `null`, and does not expose information about project
configurations.

### BR-m5u8 — Capabilities are read anew and are not mixed between runtimes

The result must match the registry of the serving instance at the time of each request. A
cross-request cache must not retain a removed registration or attribute to an instance an adapter
available only in another runtime. A registry change after a previous request must be visible to the
next request served by this instance.

#### SC-h2b3 — The registry changed between requests

After the first request an adapter is correctly registered or removed. The next request on the same
runtime reflects the new set of keys and does not return a stale snapshot from a shared cache.

### BR-y7e4 — A registry read error is not masked by empty capabilities

If the runtime cannot obtain a consistent registry snapshot because of an internal error, the field
must fail with a system GraphQL error and must not return two empty lists as if adapters were
absent. One response must be built from one logical snapshot, so that the transform and signing sets
do not refer to different moments of registry change.

#### SC-d2u9 — The registry is unavailable during the snapshot

Obtaining the registry fails with an unexpected error. The field returns a system error without a
partial list and without falsely claiming that no adapters are registered.
