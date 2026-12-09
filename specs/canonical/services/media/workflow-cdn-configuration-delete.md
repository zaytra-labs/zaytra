---
id: "1nes"
type: feature
title: "`cdnConfigurationDelete` workflow"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
  - services/media/src/workflows/cdn-configuration-delete/CdnConfigurationDeleteWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-cd1a — A CDN configuration is deleted only by an allowed project

`cdnConfigurationDelete` must require the `write` permission on the `project.data` resource in the
domain `project:<projectId>` of the organization from the workflow context. The target configuration
must belong to the project-owned asset group of the selected project. A valid ID of another tenant
must return a safe `NOT_FOUND` without revealing the name, provider, default state, or rules. An
access error must occur before the deletion and the event.

#### SC-cd1b — Deleting a setting of the current project

An allowed user deletes a configuration of their project media. It disappears from the settings of
this project only.

#### SC-cd1c — ID of another project's setting

The command passes a global ID of a configuration of another tenant. The payload contains
`NOT_FOUND`, `deletedConfigurationId` is `null`, and the foreign record does not change.

### BR-cd2v — ID and existence are checked before an observable deletion

The Admin API must accept a valid global ID of type CdnConfiguration; a wrong format or type must
return `INVALID_ID` for `cdnConfigurationId` before the workflow starts. If the current asset group
has no configuration with the decoded ID, the result must contain `NOT_FOUND`, perform no write, and
publish no event. An infrastructure read or delete error must not be masked as `NOT_FOUND`.

#### SC-cd2w — Wrong global ID type

An ID of another entity is passed instead of a CdnConfiguration. The response contains `INVALID_ID`,
and media settings are neither read nor changed.

#### SC-cd2x — The configuration is already gone

A new semantic command deletes a missing configuration. It gets `NOT_FOUND` and does not create a
repeated deletion event.

### BR-cd3n — Deleting a configuration atomically deletes its routing rules

A successful local transaction must delete the target CDN configuration and all routing rules that
refer to it. Other configurations, their rules, the asset group, and media files must be preserved.
If the default configuration was deleted, the workflow must not implicitly select or promote another
one: the media library stays without a default until an explicit `setDefault`. A partial state with
rules without a configuration is not allowed.

#### SC-cd3p — Deleting a configuration with rules

The target has enabled and disabled routing rules. After the transaction the configuration and all
its rules are gone, while the rules of a neighboring configuration remain unchanged.

#### SC-cd3q — Deleting the default

The current default configuration is deleted while other enabled configurations exist. None of them
becomes the default automatically; subsequent delivery applies the documented fallback until an
explicit assignment.

### BR-cd6h — Deleting a configuration does not delete the external secret

`secretRef` is a reference to a resource of an external secret store that the CDN configuration does
not own. Deleting the configuration must not delete, change, or resolve the secret value. The
reference may be included only in restricted operator diagnostics without the secret value and must
not end up in the event. Cleaning up an unused secret is a separate, explicitly authorized operation
of the secret owner.

#### SC-cd6j — Deleting a signing configuration

The configuration contains `secretRef`. After the canonical record is deleted, the secret store is
not called, and the event contains neither the reference nor the secret value.

### BR-cd4e — Commands on one configuration are serialized and do not duplicate the result

Create-independent update and delete commands on one configuration must be serialized by a partition
key that includes `projectId`, the type `cdnConfiguration`, and the ID. A retry of the same command
within the idempotency window must join the original workflow and return its result. A new command
arriving after a completed deletion must get `NOT_FOUND` rather than a repeated success.

#### SC-cd4f — Update and delete arrived simultaneously

Both commands for the same ID run in queue order. If delete was first, update gets `NOT_FOUND`; the
deleted configuration does not reappear and does not receive the later change.

#### SC-cd4g — Retry of a single HTTP request

The transport repeats a semantically identical command within the defined time window. Both sides
get one durable result, and the local deletion and the event exist as a single instance.

### BR-cd5t — Success returns the ID and publishes one deletion event

After the deletion is committed, the workflow must durably publish exactly one
`cdnConfigurationDeleted` event with `cdnConfigurationId` and `projectId`, the context of the
current organization and user, the subject of the configuration, and
`emitKey: cdnConfiguration:<id>`. The `aggregate-mutation` audit envelope of version `1` must
describe the `cdnConfigurationDelete` command, the `DELETE` action, and one delete operation at
position `0` without secret values. Only after a successful publication must the payload contain the
deleted ID and an empty `userErrors`; on a business error the ID is `null` and there is no event.

#### SC-cd5u — Successful deletion payload

The configuration and its rules are deleted. The response contains a global ID of type
CdnConfiguration and empty errors, and Events receives one event with the correct tenant, actor, and
audit.

#### SC-cd5w — Publication failure after deletion

The local transaction is committed, but Events is temporarily unavailable. Resuming does not repeat
the deletion and achieves one publication with the same durable identity before returning full
success.

### BR-cd7m — Deletion immediately excludes the configuration from new routing

After the local commit, new previews and `File.url` must not select the deleted configuration or its
rules from a cross-request cache. A request-scoped snapshot started before the commit may complete
with the old consistent state, but the next request must see the deletion. The deletion event is not
a precondition for local cache invalidation, and its transient failure must not return the deleted
record to routing.

#### SC-cd7n — Preview after deletion

Immediately after the commit, a new preview request does not select the deleted default
configuration and uses the origin fallback, even if the event is still being retried.

### BR-cd8p — Delete uses short idempotency without turning a new command into a success

A public delete must use a `time-window` of 5000 milliseconds with the tenant, the configuration ID,
and the `cdnConfigurationDelete` operation. A retry within the window gets the original successful
result; after the window, a new command for a missing configuration gets `NOT_FOUND`. Actor, request
ID, and timestamp are not part of the semantic identity.

#### SC-cd8q — Retry after the window

The first delete succeeds, then the same command arrives after five seconds. The second call gets
`NOT_FOUND`, does not publish an event, and does not present the earlier success as a new deletion.
