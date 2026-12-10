---
id: "eyq4"
type: feature
title: "Admin API query `MediaQuery.mediaSettings`"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - MediaQuery.mediaSettings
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

### BR-q6c2 — `mediaSettings` resolves settings of the selected project only

`MediaQuery.mediaSettings` must look up exactly one project-owned asset group by the stable ID of
the selected project from the verified Admin context. An asset group of an organization, a user
profile, another project, or another organization must not be treated as the settings of the current
project. The global `assetGroupId` in the result must have the type `MediaAssetGroup` and must not
expose the internal key.

#### SC-f8m4 — Settings of the selected project

The selected project has a project-owned asset group. The field returns `MediaSettings` with its
global `assetGroupId` and reads configurations and rules only within this group.

#### SC-x1v7 — The storage has groups of several owners

Identical or related media data exist for the project, its organization, and another project.
`mediaSettings` selects only the project-owned group of the selected project and does not merge the
owners' lists.

### BR-d9k5 — Missing settings are represented as `null`

If the selected project has no project-owned asset group or it is canonically inaccessible, the
field must return `null` without automatically creating a group, without a default value, and
without a global lookup. An unexpected infrastructure error must remain a GraphQL error and must not
be masked as `null`.

#### SC-b3r8 — The asset group has not been created yet

An authenticated administrator reads the settings of a project without a media asset group. The
field returns `null`, does not create a group, and does not return an empty `MediaSettings` object.

#### SC-u7a2 — Asset group read error

The repository cannot perform the read because of an infrastructure error. The field passes the
error through the GraphQL contract and does not present the failure as missing settings.

### BR-n4s6 — Settings return complete ordered lists of their asset group

`cdnConfigurations` must return all CDN configurations of the selected asset group, including
disabled ones, ordered by `name` ascending and then by the stable `CdnConfiguration.id` ascending.
`cdnRoutingRules` must return all rules, including disabled ones, ordered by `priority` ascending
and then by the stable `CdnRoutingRule.id` ascending. An empty set must be returned as `[]`;
configurations and rules of another asset group must not end up in the response.

#### SC-p2h9 — Project without CDN settings

The asset group exists, but it has no CDN configurations or routing rules. The field returns
non-null empty lists for both fields and a correct `assetGroupId`.

#### SC-g8w1 — Reading enabled and disabled records

The asset group has enabled and disabled configurations and rules with matching names or priorities.
The response contains all records and breaks ties by stable global IDs in the prescribed order.

### BR-z5e3 — Nested CDN objects keep ownership and referential integrity

Each `CdnConfiguration` and `CdnRoutingRule` must be loaded again within the boundary of the same
asset group and pass authorization of the current request. `CdnRoutingRule.configuration` must refer
to a configuration of the same group by a global ID of type `CdnConfiguration`. A missing or
inaccessible required configuration of a rule is a violation of the read contract and must not be
replaced with a foreign configuration or a default object. The fields `secretRef`, `providerConfig`,
and `transformConfig` must be returned only to a subject allowed to see the whole `MediaSettings`.

#### SC-c6j4 — Rule with a configuration of its own group

The rule and its configuration belong to the asset group of the selected project. The nested
`configuration` field returns exactly this configuration, and both IDs are encoded with the correct
types.

#### SC-r9t5 — A rule reference goes beyond the asset group

Corrupted canonical state links a rule to a missing or foreign configuration. The required nested
field fails with a contract error without a global lookup and without exposing the foreign
configuration.

### BR-k2a7 — Sensitive CDN settings have a separate read policy

`secretRef`, `providerConfig`, and `transformConfig` must be returned only to a subject with
effective `project.data:write` for the selected project; plain `project.data:read` must return
`secretRef: null`, `providerConfig: {}`, and `transformConfig: {}` without a distinguishable
indication of hidden values. Even when reading is allowed, the JSON must not contain credentials,
secret values, private keys, access tokens, or signing material; detecting such data is a violation
of canonical state and must fail the corresponding required field with a safe system error.

#### SC-e4s8 — Reader without write permission

The subject has `project.data:read` but not `project.data:write`. They see configurations and rules,
but get canonical empty safe values instead of the secret reference and adapter configurations.

#### SC-w6n1 — Settings administrator

The subject has `project.data:write`. The field returns the allowed JSON settings and `secretRef`,
but does not expose the secret value or a credential accidentally placed into the JSON.

### BR-p8r5 — MediaSettings is read as one consistent tenant snapshot

The asset group, configurations, rules, and required references of one response must be read within
one consistent query boundary. A concurrent deletion of a configuration must not cause a rule from
the earlier snapshot to be linked to a new or foreign configuration; either a fully consistent
response or a referential integrity error is acceptable.

#### SC-g3m9 — A configuration is deleted while settings are read

Between reading the lists, a concurrent deletion of a configuration with rules is performed. The
response does not contain an orphaned rule and does not substitute its reference; it returns a
consistent snapshot before or after the transaction, or a safe contract error.
