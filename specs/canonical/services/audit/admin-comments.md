---
id: "c7m4"
type: feature
title: Admin comments in the activity log
status: draft
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - AuditMutation.commentCreate
  - AuditQuery.activityLog
implementation:
  - services/audit/src/api/graphql-admin/schema/audit.graphql
  - services/audit/src/repositories/AuditCommentRepository.ts
  - services/audit/src/repositories/AuditActivityRepository.ts
tags:
  - admin
  - audit
  - comments
  - graphql
---

## Requirements

### BR-q3m7 — A comment is bound to a typed entity

`AuditMutation.commentCreate` must accept `entityId` as the global ID of a supported Zaytra entity
and store the entity type and internal ID as a single identity. A corrupted ID, a different
namespace, or an unknown entity type must return the user error `INVALID_ID` without creating a
comment.

#### SC-k5v8 — Comment added to an entity

An administrator passes the global ID of a supported entity and a non-empty message. The mutation
creates a comment bound to the exact pair of entity type and internal ID and returns its global ID.

#### SC-r8f2 — Unsupported ID passed

An administrator passes a corrupted string, an ID from another namespace, or an ID of an unknown
type. The mutation returns `INVALID_ID`, does not create a comment, and does not weaken the binding
to a bare internal ID.

### BR-n6w4 — The comment author and scope are derived from the verified context

The organization, project, and comment author must be determined only from the verified Admin
context. The caller cannot override these values in the input. Creating requires the `write`
permission on `project.audit`, and reading through the activity log requires the `read` permission
on the same resource of the current project.

#### SC-b9h3 — Comment author is recorded

An authorized administrator creates a comment. The returned comment contains this user as the
author, and a subsequent read in the current project keeps the same identity.

#### SC-y2p6 — A matching entity exists in another project

In another project, comments or events exist for the same pair of type and internal ID. The activity
log of the current project does not return the other project's items and does not count them in
`totalCount`.

### BR-t4c9 — Comment text is normalized and bounded

Before saving, the mutation must trim whitespace at the edges of the message. The resulting text
must contain from `1` to `5000` characters. Empty text must return `COMMENT_EMPTY`, and exceeding
the limit must return `COMMENT_TOO_LONG`; in both cases the comment is not created.

#### SC-a7d5 — Edge whitespace is trimmed

An administrator sends a message with content and whitespace at the edges. The mutation stores and
returns the content without that whitespace.

#### SC-f3j8 — Message fails the limit

An administrator sends a message that is empty after normalization or longer than `5000` characters.
The mutation returns the corresponding user error and does not change the log.

### BR-p5x1 — Repeated creation is idempotent

Within an organization and project, the same transport request ID must create at most one comment. A
repeat with the same normalized data must return the previously created comment. A repeat with a
different message, entity, or author must return `IDEMPOTENCY_CONFLICT` and must not change the
existing record.

#### SC-m7q4 — Identical request repeated

A single create request is delivered again with the same request ID and the same data. Both
responses point to the same comment, and the log contains it exactly once.

#### SC-v9s2 — Request ID repeated with different content

The request ID of a created comment is reused for a different message or entity. The mutation
returns `IDEMPOTENCY_CONFLICT`, the original comment remains unchanged, and no new record is
created.

### BR-g8r6 — Comments are immutable activity log items

After creation, a comment, its author, entity, text, and time must not be changed or deleted. The
public Admin API must not provide operations to change or delete a comment, and the storage must
reject update and delete.

#### SC-c4n7 — Attempt to change a stored comment

After a comment is created, an attempt is made to update or delete it at the storage level. The
operation is rejected, and a subsequent read returns the original data.

### BR-h2k5 — The activity log combines audit events and comments

`AuditQuery.activityLog(entityId)` must return a single connection containing audit entries in which
the entity is the aggregate or the target of the operation, and admin comments bound directly to the
same typed entity. Each item must resolve as `AuditEntry` or `AuditComment` without losing its own
type fields.

#### SC-w6e3 — History contains an event and a comment

An audit event and an admin comment are stored for an entity. `activityLog` returns both items: the
event is available as `AuditEntry`, and the comment text and author as `AuditComment`.

### BR-z7u4 — The activity log has stable bounded Relay pagination

The log must support the `first`/`after` and `last`/`before` pairs, use a default page size of `50`
and a maximum of `100`. Items must be sorted by time from newest to oldest with a stable unique
secondary key that includes the item kind and its ID. The cursor must be bound to the current
organization, project, and `entityId`.

#### SC-d5a9 — Mixed history is paged through

The entity history contains more than one page of events and comments, including items with the same
time. Reading the pages sequentially returns each item exactly once in a stable order and reports
`totalCount` for the same result set.

#### SC-l3b8 — Cursor applied to another entity

An administrator passes the log cursor of one entity while reading another entity. The field fails
with a GraphQL contract error and does not return data from the new scope.
