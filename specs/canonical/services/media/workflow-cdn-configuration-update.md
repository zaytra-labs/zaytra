---
id: "1d8g"
type: feature
title: "Internal `cdnConfigurationUpdate` workflow"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
  - services/media/src/workflows/CommandEffects.ts
  - services/media/migrations/domains/0700_commands/0700_commands__results.sql
  - services/media/src/repositories/Repository.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/media/src/workflows/cdn-configuration-update/CdnConfigurationUpdateWorkflow.ts
  - services/media/src/workflows/cdn-configuration-update/scripts/CdnConfigurationOperationScripts.ts
  - services/media/src/infrastructure/cdn/normalizeSettings.ts
  - services/media/src/infrastructure/cdn/routingConditions.ts
  - services/media/src/infrastructure/cdn/transformSchema.ts
  - services/media/src/repositories/CdnConfigurationRepository.ts
  - services/media/src/repositories/CdnRoutingRuleRepository.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
related:
  - "[[specs/canonical/shared/command-application-recovery]]"
---

## Requirements

### BR-cu1a — Changing CDN settings is limited to the current project

`cdnConfigurationUpdate` must require the `write` permission on the `project.data` resource in the
domain `project:<projectId>` of the organization from the workflow context. The target configuration
and all routing rules of the command must belong to the project-owned asset group of this project. A
valid ID of an object of another tenant must yield a safe `NOT_FOUND` without revealing its fields.
Authorization and the ownership check must complete before the first write and event publication.

#### SC-cu1b — Changing a configuration of the current project

An allowed user updates a configuration and the rules of its asset group. The changes are visible in
the settings of the current project and do not affect another media library.

#### SC-cu1c — Configuration of another tenant

The command contains the ID of a configuration of another project. The result returns `NOT_FOUND`,
the configuration is `null`, the operation results are empty, and the foreign settings are not
revealed.

### BR-cu2v — The command contains at least one well-formed operation

The input must contain at least one `fields`, `lifecycle`, `routingRuleCreate`, `routingRuleUpdate`,
or `routingRuleDelete` operation. An empty list must return `EMPTY_OPERATIONS` for `operations`. The
values of `fields` and of a rule update must not be empty, and a rule update and delete must contain
`routingRuleId`; a violation must return `INVALID_OPERATION` for the operation and block the whole
batch. An unknown type must fail the workflow with an explicit error before writing.

#### SC-cu2w — Empty update

The list of operations is empty. The result contains `EMPTY_OPERATIONS`, the configuration does not
change, and there are no operation results and no event.

#### SC-cu2x — Routing rule update without an ID

A `routingRuleUpdate` operation does not contain `routingRuleId`. It is rejected as
`INVALID_OPERATION` before the first write, the other operations get `PREVALIDATION_FAILED`, and
neither the configuration nor the rules change.

#### SC-cu2y — Unsupported operation type

An unknown type reaches the internal contract. The workflow fails with an explicit error before
selecting a handler and performs no write or publication.

### BR-cu3n — The aggregate and rule ownership are prevalidated as a whole

Before the first write, the workflow must confirm that the configuration exists in the current asset
group and verify that each ID of an updated or deleted routing rule belongs to exactly this
configuration. A missing configuration must return `NOT_FOUND` for `cdnConfigurationId`,
`configuration: null`, and an empty list of results. A rule that is foreign, missing, or belongs to
another configuration must yield `NOT_FOUND` with the full prefix of its operation and block the
whole batch; the other positions get `PREVALIDATION_FAILED`. Until the batch is fixed, no operation
is applied and no event is published.

#### SC-cu3p — The configuration is missing

The current asset group has no specified configuration. The workflow returns an aggregate error,
applies no operations, and does not reveal a possible record of another project.

#### SC-cu3q — A rule belongs to another configuration

One of several operations specifies a rule of the same asset group but of another configuration.
This position gets an exact `NOT_FOUND`, the others `PREVALIDATION_FAILED`; the whole batch remains
unwritten.

### BR-cu4e — Independent operations run in the original order

After a successful common check, each operation must run in its own local transaction strictly in
the order of the input list and return its result at the same position. A business error of one
position must give it `applied: false`, keep previously successfully applied independent positions,
and allow subsequent ones to continue. An unexpected infrastructure error must roll back the current
transaction and exit the workflow, and on resumption must not repeat already committed positions.
Commands on one configuration must be serialized by a partition key of project, aggregate type, and
ID.

#### SC-cu4f — Mixed successful batch

The batch changes fields, creates a rule, and assigns the default. Three transactions run in the
original order, and three results with `applied: true` are returned at the corresponding positions.

#### SC-cu4g — Runtime error of one position

The first operation is applied; by the time the second is written, its target rule disappears; the
third remains valid. The second gets `applied: false` and `NOT_FOUND`, the first is kept, and the
third runs.

#### SC-cu4h — Infrastructure transaction failure

The database rejects the current write. The transaction and the position checkpoint are rolled back,
the error is not masked as a user error, and completed positions are not repeated after resumption.

### BR-cu5t — Configuration fields keep safe CDN invariants

The `fields` operation must support changing `name`, `provider`, `baseUrl`, `pathPrefix`, `enabled`,
`isDefault`, `signingMode`, `secretRef`, `transformStrategy`, `urlTemplate`, `providerConfig`, and
`transformConfig`. Strings must be normalized according to the rules of the create contract, and
`null` for JSON configurations must turn into an empty object. The resulting merge of old and new
fields must again pass the checks of an absolute HTTP(S) `baseUrl`, a required `secretRef` when
signing, and a same-origin `urlTemplate`. An invalid result must return a stable field error and not
change the configuration. A taken `name` must return `ALREADY_EXISTS`.

#### SC-cu5u — A partial change keeps the other fields

The operation changes only the normalized path prefix. The other configuration values are kept, the
position is applied, and the audit contains only the path of the changed input field.

#### SC-cu5w — Enabling signing without a secret reference

The existing configuration has no `secretRef`, and the operation sets a signing mode other than
`NONE`. The position gets `SECRET_REF_REQUIRED`, and the configuration stays unchanged.

#### SC-cu5x — Unsafe new template

The operation sets a template of another origin. It gets `INVALID_URL_TEMPLATE`, and the previous
template continues to be used.

### BR-cu6r — Default assignment is atomic

The lifecycle operation `setDefault` and a trusted change of `isDefault: true` must, in one
transaction, lock the set of configurations of the asset group, clear the default on all others, and
set the target configuration to `isDefault: true` and `enabled: true`. Two enabled default
configurations must never be observable in the group. A target missing at the time of application
must return `NOT_FOUND` without changing the previous default.

#### SC-cu6s — Moving the default

Another configuration was the default. A successful lifecycle operation atomically moves the flag to
the target and guarantees that the new default is enabled.

#### SC-cu6t — The target disappeared before application

The configuration passed the preliminary read but was deleted before the lifecycle transaction. The
position gets `NOT_FOUND`, and the previous default is not cleared.

### BR-cu7p — Routing rules change only within the target configuration

A rule create must require a non-empty normalized `name` of at most 128 characters, an optional
integer `priority` from 0 to 1000000 inclusive, a boolean `enabled`, and JSON objects `conditions`
and `transformOverrides`; missing values get `priority: 0`, `enabled: true`, and empty objects. An
update must change only the passed fields, and `null` for the two JSON objects must clear them to
`{}`. A delete must delete only the selected rule. A rule name must be unique within the asset
group; a taken name must return `ALREADY_EXISTS` for `name`. The target configuration binding must
not be changed via update. An error must be bound to the original position.

#### SC-cu7q — Creating a routing rule

The operation passes a name and conditions without a priority and overrides. The created rule is
linked to the target configuration, enabled, has priority `0` and empty overrides; the result
contains its ID and read model.

#### SC-cu7s — An update clears JSON settings

The operation sets `conditions: null` and `transformOverrides: null`. The stored rule contains two
empty objects and changes neither the owner nor the configuration.

#### SC-cu7t — Deleting a missing rule after prevalidation

The rule belonged to the configuration at check time but was concurrently deleted before the
transaction. The position gets `NOT_FOUND`, does not claim a deletion, and does not affect other
rules.

### BR-cu0h — Conditions and transform overrides are validated before the position is written

`conditions` must accept only the canonical routing keys `mediaTypes`, `mimeTypes`, `providers`,
`extensions`, `countries`, `minSizeBytes`, and `maxSizeBytes`, with the types and normalization of
the CDN delivery contract. `transformOverrides` must accept only `maxWidth`, `maxHeight`,
`preferredContentType`, `scale`, `quality`, `fit`, and `gravity`. Both objects are limited to a
depth of 4, 128 keys, and 32 KiB of canonical JSON; an unknown key, a wrong type, a duplicate after
normalization, inconsistent min/max, or an invalid enum value must return
`INVALID_ROUTING_CONDITIONS` or `INVALID_TRANSFORM_OVERRIDES` for the current position. Partially
cleared or partially written JSON is not allowed.

#### SC-cu0j — Normalization of a new rule

A create passes an extension with a dot, a lower-case country, and valid transform overrides. The
position stores the closed canonical JSON form, and delivery applies it deterministically.

#### SC-cu0k — Unknown routing key

An update passes an unknown condition or a credential-like key in the overrides. The position gets
an exact error, the previous JSON values are kept, and subsequent independent positions may run.

### BR-cu8m — Operation results and common errors are consistent

For each started position, the result must contain the type `fields`, `lifecycle`, or `routingRule`,
`applied`, an optional ID of the affected entity, a nullable read model of the created or updated
rule, and errors with the full prefix of the original field. The `userErrors` of the final payload
must be the concatenation of the result errors in the original order. On a successful common check,
`configuration` must contain the aggregate ID even on a business error of an individual position; if
the aggregate is missing, it must be `null`.

#### SC-cu8n — Partially successful payload

Two positions are applied, and one got a business error. The payload contains the configuration and
three results in the original order, and `userErrors` repeats only the errors of the unapplied
position.

### BR-cu9d — The event contains only successfully applied operations

If at least one position is applied, the workflow, after the local commits, must durably publish
exactly one `cdnConfigurationUpdated` with the configuration ID, `projectId`, and an ordered
`changedOperationTypes`. The array must contain one element per applied position, keep the original
order, and allow a repeated type for several operations of the same kind. Context, subject, actor,
and `emitKey: cdnConfiguration:<id>` must match the tenant of the command. The `aggregate-mutation`
audit envelope of version `1` for the `cdnConfigurationUpdate` command must include only
successfully applied operations with their original positions, actions, targets, and paths of
changed fields. A fully unsuccessful batch and a prevalidation failure must not publish an event.

#### SC-cu9e — Event of a partially successful batch

The fields and one rule are successfully changed, and another rule operation got an error. One event
lists only the two applied positions in the original order and does not claim the unsuccessful
change. The private audit retains each applied position's own application time and group when
publication is retried. The public payload contains no audit data.

#### SC-cu9f — No applied operations

All positions got business errors. The payload returns their results, but there is no
`cdnConfigurationUpdated` event.

### BR-cu0m — Update has exact short-term command idempotency

A start must use a `time-window` of 5000 milliseconds with the tenant, the configuration ID, the
`cdnConfigurationUpdate` operation, and the normalized ordered list of operations. Reordering
positions makes a different command; actor, request ID, and timestamp are not part of the content. A
retry within the window must get the stored operation results and must not apply already completed
positions or the event again. After the window a new command evaluates the current state.

#### SC-cu0n — Retry of a partially successful update

After losing the response, the client repeats the same ordered batch within five seconds. It gets
the same results and userErrors, and the applied writes and the single event are not duplicated.

### BR-cu0p — Enabled and default keep an unambiguous state

A configuration must not store `isDefault: true` together with `enabled: false`. Disabling the
current default must, in the same transaction, set `isDefault: false` and leave the group without a
default; enabling a configuration must not make it the default automatically. An explicit
`isDefault: false` clears the flag, and `isDefault: true` uses the atomic `setDefault` semantics.

#### SC-cu0q — Disabling the default

Fields disables the current default configuration. One transaction clears both flags, does not
assign a neighboring configuration, and subsequent delivery uses the fallback until an explicit
`setDefault`.

### BR-cuc9 — Independent operations have durable results

Validation and each operation position have separate command results. The service commits a position
with its result and preserves the outcomes of other positions on a business refusal.

#### SC-cuc9 — A committed position is retried

A retry with the same command identity reuses the recorded position and continues pending effects
without applying that position again.
