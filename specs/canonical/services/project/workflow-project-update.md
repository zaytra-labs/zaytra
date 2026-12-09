---
id: "ycgv"
type: feature
title: "`projectUpdate` workflow"
status: draft
service: project
owners:
  - project
parent: "[[specs/canonical/services/project/index]]"
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
api:
  - ProjectMutation.projectUpdate
implementation:
  - services/project/src/workflows/project-update/ProjectUpdateWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - workflow
  - dbos
  - project
  - aggregate-update
---

## Requirements

### BR-q4d8 — Changing the profile is allowed only within the scope of an accessible project

`projectUpdate` must require the `write` permission on the `project.profile` resource in the domain
`project:<projectId>` of the organization from the workflow context. The target project must belong
to the same organization, and the organization, project and actor identifiers in the command, the
stored context and the authorization context must not allow the tenant scope to change. An access
error must occur before the first write and event publication. Each non-null media ID in
`brandUpdate` must resolve to an existing File accessible in the same organization and project
scope; a missing or inaccessible File must not be stored as a brand reference.

#### SC-m7h2 — No permission for the project profile

A user without `project.profile:write` calls an update of a project accessible by identifier. The
operation is rejected, no section is changed and `projectUpdated` is not published.

#### SC-v5c9 — Project of another organization

The identifier refers to a project of another organization. The workflow does not reveal its
profile, returns a safe not-found or access error and does not apply the operations.

#### SC-g4w8 — Media file of another tenant

The brand refers to a File of another project or organization. The workflow returns a safe not-found
or access error with the full path of the media field, does not reveal information about the File,
does not change the brand and does not publish `projectUpdated`.

#### SC-z7p2 — The media file does not exist

A non-null media ID has a valid format, but the File is missing or deleted. `brandUpdate` receives
`NOT_FOUND` with the full path of the media field, the other positions receive batch errors, and the
batch is not written.

### BR-a2k6 — The command must contain at least one supported operation

The command must contain a non-empty ordered list of operations of only the types
`contactDetailsUpdate`, `addressUpdate`, `brandUpdate`, `defaultsUpdate`, `localeCreate`,
`localeDelete` and `localeSetDefault`. An empty command must return `REQUIRED` for `operations`,
`projectId: null`, an empty list of operation results and must not change the project or publish an
event. An unknown type must end with an explicit error before writing.

#### SC-r8p3 — Empty list of operations

The user passes no section to change. The result contains `REQUIRED` for `operations`, the project
is not changed, and there is no event.

#### SC-y1f7 — Unsupported operation type

An unknown type ends up in the internal command. The workflow ends with an explicit error without
choosing a fallback handler, writing or publishing an event.

### BR-n9t4 — The whole batch is pre-validated before the first write

Before applying the operations, the workflow must read a semantic snapshot of the non-deleted
project in the target organization and validate each operation. If the project is missing, the
result must contain `NOT_FOUND` for `projectId`, `projectId: null` and an unapplied result for each
operation. If at least one operation is invalid, no operation of the batch must be written, all
results must have `applied: false`, and `userErrors` must aggregate the operation errors.

An operation with its own error must receive it with the full field prefix. When another position
has an error, the remaining operations must receive `BATCH_VALIDATION_FAILED` for their own prefix.
An error of the whole aggregate must be attached to each operation. An event for a batch that failed
pre-validation is not allowed.

#### SC-b6w2 — Project not found

The command contains several valid operations, but the project is missing or deleted. `projectId` is
`null`, each operation is not applied and contains `NOT_FOUND`, and there are no local writes or
events.

#### SC-k3x8 — One invalid operation blocks the batch

The first operation is valid, and the second contains an invalid field. The second receives the
exact field error, the first receives `BATCH_VALIDATION_FAILED`; both have `applied: false`, and the
state of the first section does not change.

### BR-e7m5 — The fields of each section are validated against the domain contract

`contactDetailsUpdate` must require a non-empty `name` of up to 255 characters and a slug 3 to 63
characters long made of lowercase Latin letters, digits and single separating hyphens, allow a
nullable email only in a valid format and at most 20 unique E.164 phone numbers. `addressUpdate`
must require an uppercase two-letter ISO country code and allow nullable strings that are non-empty
after trim, with limits: company and address lines — 255, city and administrative area — 128, postal
code — 32 characters.

`brandUpdate` must accept nullable media file UUIDs, colors in `#RRGGBB` format, a nullable
non-empty slogan of up to 255 characters and a short description of up to 500 characters, as well as
at most 20 social links with unique normalized platform codes and HTTP(S) URLs.

`defaultsUpdate` must accept a valid IANA timezone. Locale operations must use a supported locale
code, and `localeCreate` additionally requires a boolean `isActive`. All errors must have the code
`INVALID_INPUT` and a path prefixed with the original operation.

#### SC-d4q9 — Normalization of string fields

A valid operation contains whitespace around strings, a platform in mixed case and a valid URL. The
normalized trimmed values and the platform in lowercase are saved; audit compares and reflects
exactly the normalized state.

#### SC-c5j7 — Duplicate phone numbers or social platforms

The contact details contain a repeated phone number, or the brand contains two links of the same
platform after normalization. The batch is not applied, and the faulty section receives
`INVALID_INPUT` with the full field path.

#### SC-w3k9 — Invalid contact details

Contact details contain an empty or too long display name, a slug of invalid length or format, an
invalid email, a phone number not in E.164 or more than 20 phone numbers. The faulty position
receives `INVALID_INPUT` with the path of the specific field, and the whole batch is rejected before
writing.

#### SC-p6r2 — Valid address with nullable fields

The address contains an uppercase two-letter country code, values at the allowed length boundaries
and `null` for the optional parts. Strings are saved after trim, missing parts remain `null`, and
the operation passes pre-validation.

#### SC-h4m7 — Invalid address

The address contains a lowercase country code, a code of another length or a two-letter code absent
from the supported ISO list, an optional string that is empty after trim, or a string exceeding the
limit of the corresponding field. The position receives `INVALID_INPUT` with the full path of the
violated field, and the batch is not written.

#### SC-k2d5 — Invalid brand data

The brand contains a non-UUID media ID, a color not in `#RRGGBB` format, an empty nullable slogan or
short description, an invalid platform code, a non-HTTP(S) URL or more than 20 social links. The
position receives `INVALID_INPUT` at the corresponding path, and no brand value is changed.

#### SC-m4w2 — Invalid defaults

Defaults contain a string that is not a valid IANA timezone. The position receives `INVALID_INPUT`
at the corresponding path, and the project defaults are not changed.

#### SC-q7l4 — Invalid locale operation

A locale operation contains an unsupported locale code, or `localeCreate` does not contain a boolean
`isActive`. The position receives `INVALID_INPUT` with the prefix of the original locale position,
and the whole batch is rejected before writing.

### BR-p3s6 — An active project slug must be globally unique

In `contactDetailsUpdate`, the new slug must be free among all non-deleted projects or already
belong to the target project. A slug taken by another project must produce `DUPLICATE_VALUE` at the
path `<fieldPrefix>.slug` and block the whole batch during pre-validation. The check must be
repeated inside the apply transaction so that a concurrent claim does not overwrite the owner.

#### SC-h9a4 — The slug is taken by another project

The user passes the slug of an active project, including a project of another organization. Contact
details receives `DUPLICATE_VALUE`, the other positions receive batch errors, and no section is
changed.

#### SC-f6v2 — The slug already belongs to the target project

The operation keeps the current slug and changes other contact fields. The uniqueness check passes,
and the fields that actually changed are applied.

#### SC-e6t8 — The slug is taken after pre-validation

The slug was free during pre-validation, but another project took it before the contact details were
applied. The repeated check inside the transaction returns `DUPLICATE_VALUE` for the slug, contact
details receives `applied: false`, previously committed independent operations are kept, and
subsequent valid positions continue executing.

### BR-w8r5 — Operations are applied independently and strictly in the original order

After successful overall validation, each operation must run in a separate local transaction in the
order of the input list and return its result at the same position. An operation must not be
executed more than once or reordered. An unexpected error must roll back the current transaction and
exit the workflow; successfully committed previous independent operations are kept, and subsequent
ones do not start until resumption.

A business error detected while applying an individual operation because of a change in concurrent
state must return `applied: false` and errors for it, without rolling back previously committed
independent operations; execution must continue with the next position.

#### SC-z2e7 — Sequential application of a batch

The batch contains changes to contact details, brand and defaults. The workflow commits three
separate transactions in this order and returns three results in the original order regardless of
the internal execution time.

#### SC-l7k3 — Runtime error of one operation

The batch passed pre-validation, but before the second operation was applied its condition became
invalid. The first operation remains applied, the second receives `applied: false` and the exact
error, and the valid third operation continues executing.

#### SC-g1m8 — Infrastructure failure of the current operation

The database aborts the current transaction. Its writes and checkpoint are rolled back, the previous
positions are not repeated on resumption, and the error is not turned into a successful operation
result.

### BR-t6c2 — Section operations replace the observable state entirely

`contactDetailsUpdate` must replace the display name, slug, nullable email and the ordered list of
phone numbers. `addressUpdate` must create or fully replace the address record. `brandUpdate` must
create or fully replace the brand and replace the entire ordered list of social links.
`defaultsUpdate` must replace the project timezone. All writes of a section must be atomic within
the transaction of its operation.

#### SC-q5b9 — Replacing contact details

The operation passes a new display name, email and a new order of phone numbers. After the commit
the old phone numbers are absent, the new ones are available in the passed order, and the other
sections of the project are unchanged.

#### SC-a8y4 — Full replacement of the brand

The brand already contains images and social links. An operation with nullable image IDs and a new
list saves the passed fields, deletes the previous links and creates the new ones in the passed
order in one transaction.

#### SC-v2d6 — Changing the timezone

Defaults receive a new valid timezone. The project saves it; repeating the same value does not
create an actual change.

#### SC-u4b6 — Creating and fully replacing the address

When there is no address, the operation creates a record with all passed values. A repeated
operation with a different full state replaces every field, including value-to-`null` transitions,
without changing other sections of the project.

#### SC-d7m5 — Full replacement of defaults

The operation passes another valid timezone. The value is saved atomically; no value of other
sections is created or changed.

#### SC-t8v1 — Clearing ordered collections

Contact details pass an empty list of phone numbers, or the brand passes an empty list of social
links. The operation deletes all previous elements of the corresponding collection, returns
`applied: true` if elements were deleted and saves the other section fields from the command.

### BR-k4f7 — Locale transitions are modeled sequentially for the whole batch

Pre-validation of locale operations must take into account the result of all previous valid locale
positions in the same command. `localeCreate` must reject an already configured code with
`LOCALE_ALREADY_EXISTS` and create a new code with the passed `isActive`. `localeDelete` must
prohibit deleting the current default locale with `DEFAULT_LOCALE_DELETE_FORBIDDEN` and return
`NOT_FOUND` for a code that is not configured. `localeSetDefault` must require a configured code,
failing with `LOCALE_NOT_FOUND`, activate it if necessary and set it as the default locale.

Applying each locale operation must lock the project row and recheck the tenant and the current
state so that a concurrent change does not break the invariants.

#### SC-r3u9 — Creating and selecting a new default locale

The batch first creates an inactive locale, then selects it as the default. Sequential validation
allows both positions; the locale becomes active and the project's default locale.

#### SC-n5x1 — Deleting the default locale

The user tries to delete the current default locale, including a code selected as the default by a
previous position of the same batch. The position receives `DEFAULT_LOCALE_DELETE_FORBIDDEN`, the
whole batch is blocked before writing, and the locale and the default locale are not changed.

#### SC-j8p4 — Creating a locale again

The code is already configured or was successfully created by a previous position of the batch. The
next `localeCreate` receives `LOCALE_ALREADY_EXISTS`, so the whole batch is not applied.

#### SC-e2w6 — Selecting an inactive locale as the default

A configured locale is inactive. `localeSetDefault` atomically activates it and makes it the default
locale; the operation result reflects both actual changes.

#### SC-a4f9 — Creating an active locale

The code is not configured yet, and `localeCreate` passes `isActive: true`. The locale is created
active, the project's default locale does not change, and the operation returns `applied: true`.

#### SC-f2k8 — Deleting a configured non-default locale

The code is configured and is not the default locale. `localeDelete` deletes it in one transaction,
returns `applied: true` and does not change the default locale or other configured codes.

#### SC-w6p1 — Deleting a missing locale

The code is not configured and was not created by a previous position of the batch. `localeDelete`
receives `NOT_FOUND`, and the whole batch is blocked at pre-validation without writes.

#### SC-y8c3 — Selecting a missing locale as the default

The code is not configured or was deleted by a previous position of the batch. `localeSetDefault`
receives `LOCALE_NOT_FOUND`, and the whole batch is blocked at pre-validation without changing the
default locale.

#### SC-k9r4 — Selecting another active locale as the default

A configured locale is already active but is not the default. `localeSetDefault` changes only the
project's default locale, returns `applied: true` and does not create a duplicate locale record.

#### SC-m3v7 — Re-selecting the current default locale

A configured locale is already active and is the default. `localeSetDefault` completes without
errors with `applied: false`, does not create an audit operation and does not publish an event if
there are no other changes.

#### SC-s6d2 — Deleting and re-creating a locale in one batch

The batch deletes a configured non-default locale, and the next position creates the same code with
a new `isActive`. The sequential pre-validation model allows both positions; application first
deletes and then creates the locale with the new state, preserving the original order of results.

#### SC-b5x9 — Creating and deleting a locale in one batch

The batch creates a new code, and the next position deletes it before it is selected as the default.
The sequential pre-validation model allows both positions; both operations are applied in the
original order, and the code is absent in the final state.

### BR-l7a3 — The activity of a configured locale is changed by a separate operation

`localeSetActive` must require a configured code, failing with `LOCALE_NOT_FOUND`, and a boolean
`isActive`; its absence in the `SET_ACTIVE` GraphQL input returns `REQUIRED`. The operation must
change only the activity flag of the locale and must not change the default locale. Deactivating the
current default locale, including a code selected as the default by a previous position of the same
batch, must be prohibited with `DEFAULT_LOCALE_DEACTIVATE_FORBIDDEN`. Setting the current value
again completes without errors with `applied: false`.

#### SC-q2z6 — Deactivating and reactivating a non-default locale

The code is configured, active and is not the default locale. `localeSetActive` with
`isActive: false` makes it inactive, returns `applied: true` and does not change the default locale;
a repeated operation with `isActive: true` makes it active again.

#### SC-h5n8 — Deactivating the default locale

The user deactivates the current default locale, including a code selected as the default by a
previous position of the same batch. The position receives `DEFAULT_LOCALE_DEACTIVATE_FORBIDDEN`,
the whole batch is blocked before writing, and locale activity and the default locale are not
changed.

#### SC-v3t7 — Changing the activity of a missing locale

The code is not configured or was deleted by a previous position of the batch. `localeSetActive`
receives `LOCALE_NOT_FOUND`, and the whole batch is blocked at pre-validation without writes.

#### SC-p4h8 — Concurrent locale change

The batch passed pre-validation, but before an individual locale position was applied, its current
state or the default locale changed concurrently. After locking the row, the transaction rechecks
the invariant, does not create a prohibited transition and returns the exact business error of the
position or applies the operation to the current valid state.

### BR-x7n3 — The operation result reflects only an actual semantic change

Before each transaction, the workflow must obtain a current semantic snapshot of the target section.
A successful write with a state semantically equal to the snapshot must return `applied: false`
without errors and must not add an audit operation. An actual difference must return
`applied: true`. The results of all positions and the aggregated `userErrors` must preserve the
original order; a successful overall result must contain `projectId` even if all operations turned
out to be no-ops or individual operations received runtime business errors.

#### SC-s9c5 — Fully idempotent update

All passed values are already saved. Each operation completes without errors with `applied: false`,
the payload contains the project, there are no audit operations and `projectUpdated` is not
published.

#### SC-b1h8 — Mixed result

The first operation actually changes data, the second is a no-op, the third receives a runtime
business error. The payload contains the same order, the flags `true`, `false`, `false`, and
`userErrors` contains only the errors of the third position.

### BR-m2q8 — Audit records only changed allowed fields

For each operation that actually changed state, the workflow must create an audit operation with its
original position and type. Section operations have the target Project and the action `UPDATE`; a
locale has the target ProjectLocale with the code as ID and the action `CREATE`, `DELETE` or
`UPDATE` depending on the command type. Changes must be deterministically ordered by path and use
`ADD`, `REMOVE` or `SET` based on the semantic state before the transaction and the normalized state
of the command.

The values of the address, contact email and phone numbers, brand slogan, short description and
social links must have the `OMITTED` state. The other explicitly allowed fields of contact details,
brand, defaults and locales may have the `VISIBLE` state. Technical record fields and disallowed
paths must not get into the audit.

#### SC-f8z3 — Sanitization of sensitive fields

The user changes the email, phone numbers, address and the public brand description. The audit
contains the paths and kinds of changes, but before and after for these values have `OMITTED` and do
not reveal the entered data.

#### SC-c6d1 — Audit of a locale operation

Creating a locale publishes an operation at the original position with the target ProjectLocale, the
action `CREATE` and deterministic changes for code and isActive. Unchanged fields and technical
timestamps are absent.

#### SC-r2y6 — Audit of all section operations

Contact details, address, brand and defaults actually change their states. For each position the
audit contains exactly one operation with the target Project, the action `UPDATE` and only the
semantically changed allowlisted paths; the changes of each operation are ordered lexicographically
by full path.

#### SC-v7k1 — Audit of deleting and selecting the default locale

A successful `localeDelete` creates an audit operation with the target ProjectLocale, the action
`DELETE` and `REMOVE` changes of the deleted state. A successful `localeSetDefault` creates the
action `UPDATE` with `SET` changes of the default locale and, only when activation is required, of
`isActive`; both operations keep their original positions.

### BR-h5v9 — The update event is published only when there are actual changes

After all operations are committed, and only if there is at least one audit operation, the workflow
must durably publish exactly one `projectUpdated`. The payload must contain `projectId` and an
`aggregate-mutation` audit envelope of version `1` for the `projectUpdate` command, the action
`UPDATE`, an aggregate of type Project and the operations of actual changes in the original order.
The audit `projectId` must be taken from the stored workflow context. Event context, subject and
actor must relate to the same organization and project, the actor is included only when a user is
present, and `emitKey` equals `project:<projectId>`.

A batch that failed pre-validation and a successful batch without semantic changes must not publish
an event.

#### SC-y4r7 — One event for several changes

Several operations actually change different sections. After all commits, one `projectUpdated` is
published, and the audit operations follow in the original order and contain only the changes of the
applied positions.

#### SC-p7a2 — Failure before publishing

All local operations are committed, but the workflow stops before Events. Resumption does not repeat
the writes and publishes one event with the saved audit changes.

### BR-d3g6 — Repeating the update command does not duplicate writes or the event

The API must start `projectUpdate` with time-based idempotency by organization, `projectId`, the
operation `projectUpdate`, the canonically serialized content of the operations, `requestTimestamp`
and a 5000-millisecond window. Executions for one project must be serialized by that project's queue
partition. Repeating an equivalent command in one window must join the same workflow and receive the
saved operation results without a repeated write or event. The order of operations is part of the
semantic content; a command with a different order or value is a new one.

#### SC-t1m4 — Repeating an update in one window

An equivalent command with the same order of operations is redelivered within five seconds. Both
deliveries receive the results of one execution, each actual write is executed once and at most one
`projectUpdated` exists.

#### SC-g8k2 — Changed order of operations

The repeat contains the same operations in a different order. It does not join the original
execution, is processed as a new command and checks the locale invariants according to the new
order.

### BR-t1vf — Changing languages publishes `projectLocalesUpdated`

After committing a batch in which at least one locale operation (`CREATE`, `DELETE`, `SET_DEFAULT`
or `SET_ACTIVE`) actually changed state, the workflow must durably publish exactly one
`projectLocalesUpdated` event with `projectId`, the current list of the project's configured
languages (`code`, `isActive`) and `defaultLocale`. The event must reflect the state after all
operations of the batch and must not be published before the commit. The event must not be published
if the batch was not applied (did not pass pre-validation), if all locale operations completed
without changes, or if the batch contains no locale operations.

#### SC-x3zf — Creating a language

The batch performs `localeCreate` with the active language `de`. After the commit, one
`projectLocalesUpdated` is published whose list contains `de` with `isActive = true`, and
`defaultLocale` is unchanged.

#### SC-tkib — Deleting a language

The batch performs `localeDelete` for the configured non-default language `fr`. After the commit,
`projectLocalesUpdated` is published whose list does not contain `fr`.

#### SC-t3j4 — Selecting the default language

The batch performs `localeSetDefault` for the inactive language `de`. After the commit,
`projectLocalesUpdated` is published where `de` is active and `defaultLocale = de`.

#### SC-wj99 — Several locale operations in one batch

The batch creates the language `de` and selects it as the default language. One event is published
with the final list and `defaultLocale = de`.

#### SC-tbag — The batch is blocked by pre-validation

The batch contains `localeDelete` of the current default language and is blocked with the
`DEFAULT_LOCALE_DELETE_FORBIDDEN` error. The `projectLocalesUpdated` event is not published.

#### SC-zi1m — Locale operation without changes

`localeSetDefault` selects the current active default language and completes with `applied: false`.
The `projectLocalesUpdated` event is not published.

#### SC-ubqn — A change without languages

The batch changes only the brand section. `projectLocalesUpdated` is not published.

#### SC-v6pu — Failure before publishing

Local writes are committed, and the workflow stopped before publishing. After resumption the writes
are not repeated, and exactly one `projectLocalesUpdated` is published with the saved final list of
languages.
