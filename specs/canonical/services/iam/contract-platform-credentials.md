---
id: "c9rd"
type: contract
title: Platform user credentials and authorization readiness
status: accepted
service: iam
owners:
  - iam
---

## Requirements

### BR-c9a1 — Changing credentials requires a valid platform session and the current password

Changing the email or password must verify the user's current password and a valid session belonging
to that user. An application session, another user's session or an expired session must not allow
the change. An incorrect password must not change credentials or revoke sessions. Plaintext
passwords must not end up in durable workflow inputs or logs.

#### SC-c9a1 — Incorrect password

A user with a valid session submits an incorrect current password. The operation returns
`INVALID_CREDENTIALS`; credentials and sessions remain unchanged.

#### SC-c9a5 — Invalid session

A user submits another user's or an expired session and the correct password. The operation returns
`UNAUTHORIZED` without changing credentials.

### BR-c9a2 — Changing the password atomically revokes the other sessions

The new password must contain 8 to 128 characters and be stored only as a hash compatible with
platform sign-in. The credentials change, the revocation of the other sessions and the version bump
of the user's cache tag, on which the user's cached contexts depend, must be committed in a single
transaction. The current session is preserved.

#### SC-c9a2 — Successful password change

After the password change, the new password passes verification and the old one does not. The
current session remains, the user's other sessions are revoked, and the user's cache tag version is
bumped in the same transaction.

### BR-c9a3 — Changing the email requires re-authentication and does not verify the new address

`userUpdate.operations.email` must accept `newEmail` and a required `currentPassword`. The new
address is normalized by trimming surrounding whitespace and converting to lowercase. A successful
operation changes the platform login email, resets `emailVerified` and revokes the other sessions.
The interface must not report that an email was sent or that ownership of the new address was
verified. This is a semantic security command; it does not pass the password into a durable
workflow.

#### SC-c9a3 — Normalizing the new email

A user submits a new address with whitespace and uppercase letters and the correct current password.
The normalized address is stored with `emailVerified: false`; the interface reports that the address
was changed.

### BR-c9a4 — Email stays unique under concurrency

Two users must not get the same login email. A uniqueness conflict must be returned as
`EMAIL_ALREADY_EXISTS`, without partially changing the credentials or sessions of the losing
request.

#### SC-c9a4 — Two concurrent changes

Two users simultaneously change their address to the same email. Exactly one request succeeds, the
other receives `EMAIL_ALREADY_EXISTS`.

### BR-crb1 — Extension permissions take part in the Admin Context

IAM and the gateway must take into account the registered service resources, including resources of
the client project. Expanding role permissions must preserve the action hierarchy and the
organization and project constraints, regardless of the organization owner or platform administrator
flags.

#### SC-crb1 — Regular member permissions on an extension resource

A service registers a new resource and the member role allows writing. The member's Admin Context
allows reading and writing this resource in the selected project, but not administration and not
access in another project or organization. The gateway accepts this context.

#### SC-crb2 — Extension resource of a defineService service

A client project service built with `defineService` registers a resource through the contributions
of its `src/service.ts`. The gateway starts, reads the resource from the generated declaration of
the built service and accepts an Admin Context that grants it, exactly as for a built-in service.

### BR-r9l1 — Application-auth replicas use shared atomic limits

In staging and production, the standard deployment must use a shared atomic rate limit store. If the
configuration is missing or the store is unavailable at startup, the runtime must not become ready.
At runtime, required limits must return `503` when the store fails; exceeding a limit must return
`429` with a retry time.

#### SC-r9l1 — Shared limit across two replicas

Two IAM replicas simultaneously process requests for the same bucket. The total number of allowed
requests does not exceed the window limit; a Redis failure does not turn a required limit into a
local one.
