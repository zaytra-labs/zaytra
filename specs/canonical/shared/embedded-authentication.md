---
id: "ea7k"
type: shared
title: Embedded authentication components and route handler
status: verified
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/iam/contract-application-headless-auth]]"
  - "[[specs/canonical/services/iam/contract-realm-account]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
related_adrs:
  - "[[specs/docs/adrs/iam-headless-application-auth]]"
  - "[[specs/docs/adrs/admin-platform-oauth]]"
implementation:
  - packages/auth/src/react/components/enrollment-details.tsx
  - packages/auth/src/react/localization.ts
  - packages/auth/src/core/client.ts
  - packages/auth/src/core/protocol.ts
  - packages/auth/src/server/config.ts
  - packages/auth/src/server/cookies.ts
  - packages/auth/src/server/handler.ts
  - packages/auth/src/server/iam.ts
  - packages/auth/src/nextjs.ts
  - packages/auth/src/react/provider.tsx
  - packages/auth/src/react/components/shared.tsx
  - packages/auth/src/react/components/sign-in.tsx
  - packages/auth/src/react/components/sign-up.tsx
  - packages/auth/src/react/components/recovery.tsx
  - packages/auth/src/react/components/reverification.tsx
  - packages/auth/src/react/components/user-profile.tsx
---

## Requirements

### BR-ea71 — The browser never holds the client secret or the refresh token

The route handler must be the only client of the IAM headless API. It must keep the client secret in
server configuration, the refresh token in an encrypted HttpOnly cookie scoped to its base path, and
attempt state in encrypted per-attempt cookies. The browser must receive only the access token, its
expiry and an opaque login ID. Every POST must come from the configured origin and host with the
auth request header and a JSON body. A separate encrypted presence cookie on `/`, without any token,
must tell page requests outside the base path whether a session exists, and must be cleared with the
session. Without offline access the handler must still end the IAM session on sign-out.

#### SC-ea71 — A user signs in with a password

A user enters an email address and then a password. The completed step returns the access token, its
expiry, the login ID and the status, and nothing else. The refresh token is stored only in the
encrypted cookie. A request from another origin, without the auth header or for another host is
rejected before IAM is contacted.

### BR-ea72 — Offline access requires an explicit decision

A sign-in or sign-up attempt must state the user's decision about staying signed in. The handler
must request offline access only when the session policy allows it and the user agreed. The screens
must tell the user, before they continue, that continuing keeps them signed in on the device and for
how many days. A consented sign-in that returns no refresh token must fail.

#### SC-ea72 — The user continues past the notice

The sign-in screen shows the notice with the application name and the session lifetime. Continuing
starts an attempt that requests offline access. An attempt without a decision is rejected, and an
attempt that declines does not request offline access.

### BR-ea73 — Reverification keeps the login and leaves the decision to the user

When IAM requires a recent sign-in, the client must let the same user sign in again without leaving
the page. The handler must bind the reverification attempt to the current login and its email
address and phone number, and accept only sign-in steps for those identifiers in it. It must accept
the result only for the same subject, then end the stale session and store the new one. It must
store a refresh token only when the stale login had one. The page must keep the signed-in user and
its state, and other tabs must learn the new login. The declined command must not be sent again on
its own: the user repeats it.

#### SC-ea73 — The user confirms their identity

A profile change returns `reauthentication_required`. A dialog asks the user to sign in again, and
the user enters their password. The change reports that the identity was confirmed and is not
applied. The user is still signed in on the same page, the stale refresh token is revoked, and
repeating the change succeeds with the new access token.

#### SC-ea74 — Another account signs in during reverification

The user enters the email address of a different account in the reverification dialog. The handler
refuses the step with `ACCESS_DENIED` before it reaches IAM; a provider that returns another subject
is refused the same way, and a failed provider sign-in returns to the page with the reason. The
original session stays and no command runs. A recovery or sign-up step in a reverification attempt
is rejected.

#### SC-ea75 — The user closes the dialog

The user closes the reverification dialog. The pending command fails with
`REAUTHENTICATION_REQUIRED` and nothing else changes.

### BR-ea74 — The components follow the realm configuration

The components must offer only the sign-in, sign-up, recovery and provider options that the realm
configuration enables, and only the account operations that the realm publishes and the session
allows. The same components must serve application realms, the platform realm and the operator
realm, with the audience and actor type derived from the issuer. The handler of the operator realm
must only sign operators in: it must publish no sign-up, recovery or phone sign-in, refuse those
steps and every account, invitation and recovery route, and still complete a platform second factor.

#### SC-ea76 — Admin uses the platform realm

Admin mounts the handler for the platform issuer. Sign-in accepts only `platform_user` tokens for
the Admin audience, and the account screens do not offer the application profile update. On the Ops
host the same server mounts the handler for the operator issuer: the sign-in page offers no sign-up
or password reset, and account routes return 404.

### BR-ea75 — Recovery cannot sign a user in

A recovery attempt must only request a reset link and must not request offline access. After a reset
in a browser with a login, the client must check that login again: a login of the reset account
ends, and a login of another account stays. A new password that is too short or differs from its
confirmation must be reported at the field it concerns before anything is sent.

#### SC-ea77 — The user resets a password while signed in

A signed-in user requests a reset link and opens it in the same browser. A confirmation that differs
from the new password is reported below the confirmation field. The user corrects it. The page
reports the change, and the browser is signed out because IAM ended the sessions of the account.
Opening the link again shows the invalid-link page without the password form.

### BR-ea76 — Navigation stays local and attempts stay fresh

Return navigation must accept only local paths outside the auth pages. A provider redirect must end
the attempt it was sent with, so a return to the page starts a new attempt. While IAM asks the
client to wait, the forms must not send another attempt.

#### SC-ea78 — The user returns from a provider and is rate limited

A user starts a social sign-in and comes back without completing it. The next click starts a new
attempt. IAM rate limits it with a two-second delay: the error names the delay, the buttons stay
disabled until it passes, and a return URL to another site opens the default page instead.

### BR-ea77 — Two-step verification stays inside the attempt

On a platform realm, a correct password for a user with two-step verification must keep the attempt
open until the user enters a code from the authenticator app or a single-use backup code. The
handler must not exchange a code before that step completes. Turning two-step verification on must
show the setup key and the backup codes and change nothing until a code confirms it. Confirming or
turning it off must end every session of the user, this browser included, and an uncertain result
must still end the local session. Application realms must not offer these operations.

When the instance requires MFA, the first sign-in on either platform host must offer only local
authenticator setup and a TOTP confirmation. No application may request that setup. The browser must
receive no session token or OAuth code during enrollment. After confirmation the client must start a
new sign-in. Account settings must hide the option to disable a required factor.

#### SC-f8ui — Enroll from the Ops sign-in page

A password-only operator enters the correct password while MFA is required. The page shows the setup
key, QR code and single-use recovery codes. Only an authenticator code can confirm setup. The form
then discards the setup material and starts a fresh password and second-factor challenge. An
ordinary sign-in with an existing factor still offers a backup code.

#### SC-ea79 — A platform user with two-step verification signs in

The user enters the email address and password and sees the two-step verification step. The user
switches to a backup code and enters it; the sign-in completes and the original attempt is used.
Later the user turns two-step verification off from the account page: the page is signed out on this
and every other device.
