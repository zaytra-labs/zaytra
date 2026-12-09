---
id: "1arw"
type: feature
title: "`userUpdateProfile` workflow"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/user-update-profile/UserUpdateProfileWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-up01 — A user changes only their own profile

`userUpdateProfile` must require a verified platform user and use their ID as the only ID of the
profile being changed. The client must not pass a trusted `userId` or change another user's profile.
The subject and the execution scope must be restored from the stored workflow context.

#### SC-up11 — A user changes their profile

An authenticated user passes valid profile fields. The workflow binds the command to this user's ID
and continues the update.

#### SC-up12 — Anonymous update

A request without a verified user receives `user: null` and `UNAUTHORIZED`; the profile and the
Media back-references are not changed.

### BR-up02 — The profile is updated partially and validated before the write

A present `firstName` and `lastName` must contain from 1 to 100 characters. A present locale must be
a syntactically valid BCP 47 code from 2 to 10 characters long and be included in the current
registry of locales supported by IAM; before the check and storage, the language is normalized to
lowercase and the region to uppercase. A syntactically valid but unsupported code must return
`INVALID_INPUT` for `locale` without a write. A present `avatarId` must be a UUID or `null`. A
missing field must keep the previous value; `avatarId: null` must remove the avatar. A command with
no fields passed must be a successful no-op.

#### SC-up13 — Partial name change

The user passes only `firstName`. The last name, locale and avatar are kept, and the first name is
updated.

#### SC-up14 — Empty command

No profile field is passed. The workflow returns the current user without errors and does not
perform a write or a Media call.

#### SC-up15 — Invalid field

The first name is empty, or `avatarId` is not a UUID. The payload contains a validation error with
the field path, and the profile and Media links are kept.

#### SC-k5df — The locale is normalized and checked against the registry

The supported value `uk-ua` is stored as `uk-UA`. A syntactically valid locale that is not included
in the registry returns `INVALID_INPUT` for `locale`; the profile and Media links are not changed.

### BR-up03 — The composite name and locale keep the profile consistent

When the name changes, the full name field must be rebuilt from the new and stored components in the
order `firstName lastName`, with outer whitespace removed. A missing component must be taken from
the current profile; if both components produce an empty string, the previous full name must be
kept. A passed valid locale must be stored as the user's language preference.

#### SC-up16 — Only the last name is changed

The profile contains the name `Ada Lovelace`, and the command passes a new last name. The previous
`firstName`, the new `lastName` and the rebuilt full name are stored.

#### SC-up17 — The locale is changed

The user passes a supported locale without name fields. The language preference changes, and the
name and avatar are kept.

### BR-up04 — A missing user causes no external effects

Before linking a new avatar, the workflow must durably read the current profile. If the user is
missing, the payload must contain `user: null` and `NOT_FOUND` for `userId`, and Media must not
receive link or unlink operations.

#### SC-up18 — The profile was deleted before execution

The stored workflow context points to a user who no longer exists. The workflow returns `NOT_FOUND`
and does not link the passed avatar file.

### BR-up05 — A new avatar is checked and linked before the local write

When actually replacing the avatar with a non-null `avatarId`, the workflow must first link the
active Media file to the entity `iam/user/<userId>`, with the role `avatar` and the owner
`user_profile/<userId>`. A non-existent file must return `MEDIA_FILE_NOT_FOUND`, an inactive one
`MEDIA_FILE_INACTIVE`, a mismatched owner `MEDIA_FILE_FORBIDDEN`, and a final link failure
`MEDIA_LINK_FAILED`; the error path must be `avatarId`.

#### SC-up19 — A valid avatar

The active file belongs to the current user's profile. Media confirms the link, after which IAM
stores the file ID as the avatar.

#### SC-up20 — Another user's avatar file

Media reports an owner mismatch. The payload contains `MEDIA_FILE_FORBIDDEN`, the previous avatar is
kept, and there is no new back-reference.

#### SC-up21 — The current avatar is passed again

`avatarId` matches the stored one. Media link and unlink are not called, but the other valid profile
fields are applied.

### BR-up06 — Profile changes are committed atomically

The name, its components, the locale and the stored avatar ID must be updated in a single
transactional operation. A write error must roll back all fields and return `UPDATE_FAILED`; the
user disappearing during the consistent update must return `NOT_FOUND`. An unexpected database error
must not be converted into a successful domain result.

#### SC-up22 — Failure of a compound update

The new name components are prepared, but storing the avatar or locale fails. The transaction is
rolled back, and all previous profile values are kept.

#### SC-up23 — Successful compound update

The command changes the name, locale and avatar. The payload returns the user only after all values
are atomically committed.

### BR-up07 — Avatar links are compensated and cleaned up in a safe order

If a new back-reference was created but the profile was not updated, the workflow must durably
remove the new link and keep the previous one. After a successful local commit, it must record the
compensation boundary and then remove the back-reference of the previous avatar. With
`avatarId: null`, no new link is created, and the previous one is removed after the empty value is
committed.

#### SC-up24 — Error after linking the new avatar

Media linked the new file, but the transactional update returned a business error. The new link is
removed; the previous avatar and its back-reference are kept.

#### SC-up25 — Transient failure unlinking the previous avatar

The new avatar ID is already committed, but Media temporarily does not remove the old link. The
workflow retries the cleanup, does not roll back the new profile and does not report final success
until the cleanup is complete.

### BR-up08 — The payload and execution retries reflect a single result

On success, the payload must contain the current user and an empty `userErrors`; on an expected
error, `user: null` and typed errors. Repeating the same workflow must return the stored result and
must not repeat the write or the Media effects. Changes to one user must be serialized by their
aggregate identity.

#### SC-up26 — Resuming after the profile is committed

The workflow stops after the local update but before unlinking the old avatar. After resuming, the
profile write is not repeated, only the cleanup is completed, and the same user is returned.

#### SC-w1pr — Concurrent profile changes are serialized

Two commands of the same user change different fields and the avatar at the same time. They are
executed in an unambiguous order by aggregate identity; the second reads the result of the first,
does not lose the fields missing from its own input and removes only the truly previous avatar
back-reference.
