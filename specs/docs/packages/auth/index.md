---
tags:
  - package
  - authentication
  - react
---

# @zaytra/auth

Authentication for every product built on Zaytra IAM. It provides sign-in, sign-up, password
recovery, email verification, reverification and account management in the style of Clerk. The UI is
built on shadcn/ui primitives and the default shadcn theme tokens. The IAM headless API and this
package are the source of truth for authentication UI. Admin, the operator console and customer
applications integrate the same package and differ only in configuration.

## Entries

The package is published to npm on its own, next to `zaytra` and `@zaytra/cli`, so that a customer
application installs only the authentication code: `npm install @zaytra/auth`. React and React DOM
are optional peer dependencies used by `@zaytra/auth/react`, so the components run on the React of
the application. The Admin shell of `zaytra` bundles the package, so every release of `@zaytra/auth`
comes with a release of `zaytra`.

| Entry                 | Clerk counterpart      | Contents                                                                   |
| --------------------- | ---------------------- | -------------------------------------------------------------------------- |
| `@zaytra/auth`        | `@clerk/clerk-js`      | `AuthClient`, the browser protocol types, `AuthError`, `safeReturnUrl`     |
| `@zaytra/auth/react`  | `@clerk/clerk-react`   | Provider, hooks, control components and the UI; starts with `"use client"` |
| `@zaytra/auth/server` | `@clerk/backend`       | `createZaytraAuth`: a Fetch API route handler, `getAuth`, `toNodeHandler`  |
| `@zaytra/auth/nextjs` | `@clerk/nextjs/server` | The server entry plus `createAuthProxy` for Next.js proxy (middleware)     |

The core has no dependencies, so it also serves other UI frameworks. Each entry is bundled on its
own; `AuthError` uses a global brand, so `instanceof AuthError` works across entries.

## One package for every realm

| Realm       | Issuer                    | Client         | Audience                      | Used by               |
| ----------- | ------------------------- | -------------- | ----------------------------- | --------------------- |
| Application | `/auth/applications/<id>` | the web client | `urn:zaytra:application:<id>` | customer applications |
| Platform    | `/auth/platform`          | `zaytra-admin` | `urn:zaytra:admin`            | Admin                 |
| Operators   | `/auth/ops`               | `zaytra-ops`   | `urn:zaytra:ops`              | the operator console  |

`createZaytraAuth` derives the realm, the audience, the expected actor type (`application_user` or
`platform_user`) and the account operations from the issuer. Operations that a realm does not
publish, such as `profile/update` on the platform realm, are not shown. The platform client also
proxies operator invitations (`operator-invitation`).

## Architecture

The headless API accepts only a confidential server client. Every call carries HTTP Basic client
credentials and the end-user IP, and IAM rejects requests with an `Origin` header. See
[[specs/docs/adrs/iam-headless-application-auth|IAM: headless authentication of application users]].
The browser therefore never talks to IAM. The components send same-origin JSON requests to the route
handler of the application, which holds the client secret.

| Data                          | Where it lives                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------- |
| Client secret                 | Server configuration only                                                       |
| PKCE verifier, nonce, state   | Encrypted `HttpOnly` attempt cookie (A256GCM, `Path=<basePath>`), at most three |
| IAM transaction ID            | Inside the attempt cookie; rotated on every step, also after a failed step      |
| Refresh token                 | Encrypted `HttpOnly` cookie `zaytra_refresh`, at most `maxSessionAge`           |
| Session presence              | Encrypted `HttpOnly` cookie on `/` without a token (`__Host-` prefix on HTTPS)  |
| Reset and email change proofs | Short-lived encrypted cookies; the GET link handler strips them from the URL    |
| Access token                  | Browser memory only; returned on sign-in and refresh, sent as `Bearer`          |

Every POST must come from the application origin (`Origin`, `Sec-Fetch-Site`) and host, with the
`X-Zaytra-Auth: 1` header and a JSON body of at most 8 KiB, so cross-site forms cannot use the
cookies. Account calls also require that the access token belongs to the session in the cookie. Only
the `zaytra_*` cookies count toward the size limit of a request, and a cookie that another path or
subdomain shadows is ignored and cleared instead of locking the user out. Without offline access the
session cookie keeps the ID token, so sign-out still ends the IAM session with `id_token_hint`.
Tokens are verified against the realm JWKS: EdDSA, issuer, audience, client, actor type and
application; an unreachable or broken key set is `AUTH_UNAVAILABLE`, not a bad token. Refresh tokens
rotate under a Web Lock, so tabs never spend the same refresh token twice. Sign-in, sign-out and
session replacement are broadcast to the other tabs.

### Offline access needs consent

A refresh token keeps a user signed in across page loads, so it is requested only after the user
agreed ([[specs/docs/adrs/admin-platform-oauth|Admin platform OAuth]]). With
`offlineAccess: "consent"` (the default) the sign-in and sign-up screens show the notice "By
continuing, you allow <app> to keep you signed in on this device for up to <n> days". Continuing
sends `consent: true` with the attempt, and only then does the handler add `offline_access`. Every
sign-in attempt must state the decision (`consent: true` or `false`); an attempt without it is
rejected. A consented sign-in that returns no refresh token fails as a configuration error. With
`offlineAccess: "never"` the session ends with the access token.

### Reverification

IAM requires a recent sign-in for sensitive account changes (`reauthentication_required`). The
client then opens a reverification dialog, like Clerk's `useReverification`, instead of signing the
user out:

1. The dialog starts a `reverification` attempt with the current access token. The attempt cookie is
   bound to the current login and to the user's email address and phone number: a code or password
   step for another identifier gets `ACCESS_DENIED` before it reaches IAM.
2. The user signs in again with a password, an email or SMS code, or a social provider. Sign-up,
   recovery and email verification steps are refused in this channel.
3. On completion the handler checks that the new tokens belong to the same subject. It revokes the
   stale refresh token and stores the new one. Another account gets `ACCESS_DENIED` and the old
   session stays.
4. The client swaps the session in place: the user, the generation and the page state are kept.
   Other tabs learn the new login through the broadcast.
5. The original action fails with `REVERIFIED` ("Identity confirmed. Repeat the action to
   continue."). IAM requires a new decision after a sign-in, so the declined command is never sent
   again on its own: the user repeats it.

Closing the dialog rejects the action with `REAUTHENTICATION_REQUIRED`, and a sign-out closes it
with `SIGN_IN_REQUIRED`. A social reverification leaves the page and returns to it; when it fails,
the page gets `?reverify_error=<code>`, the provider shows the error and the user stays signed in. A
reverification stores a refresh token only when the stale login had one. Outside the components,
`client.reverify()` opens the dialog, for example after a GraphQL API answered
`REAUTHENTICATION_REQUIRED`. Clerk repeats the action automatically; Zaytra does not, because the
IAM account contract forbids it.

### Two-step verification

Platform users (Admin, operators) can protect their sign-in with an authenticator app:

- In Ops, an instance Owner can require MFA for Admin and Ops. On first password sign-in,
  `two_factor_setup_required` returns the setup key and backup codes only. Render the QR code
  locally. Do not log, persist or forward the response. Submit a TOTP through `two-factor/verify`.
  After `sign_in_required`, discard setup material and start a fresh sign-in. The profile hides
  the disable action while `requireMfa` is true.
- `SignIn` and the reverification dialog show a step for the 6-digit code when IAM answers
  `two_factor_required`, with a switch to a single-use backup code. The step stays in the same
  attempt; the handler exchanges the code only after it.
- `UserProfile` → Security shows a "Two-step verification" section when the session list reports
  `twoFactorEnabled`. Turning it on asks for the password, shows the setup key as a QR code and the
  backup codes, and takes effect after a code from the app confirms it.
- Confirming or turning it off ends every session of the user. The handler clears the session
  cookie, also when the result is uncertain (`LOGOUT_UNCONFIRMED`), and the client signs the page
  out. Application realms answer these operations with 404.

## Server

```ts
// auth.ts — a server-only module: it holds the client secret.
import { createZaytraAuth } from "@zaytra/auth/nextjs"; // or "@zaytra/auth/server"

export const auth = createZaytraAuth({
  issuer: process.env.ZAYTRA_AUTH_ISSUER!, // https://api.example.com/auth/applications/<id>
  clientId: process.env.ZAYTRA_AUTH_CLIENT_ID!,
  clientSecret: process.env.ZAYTRA_AUTH_CLIENT_SECRET!,
  origin: "https://app.example.com",
  secret: process.env.ZAYTRA_AUTH_COOKIE_SECRET!, // at least 32 characters; newest first
});

// app/api/auth/[...auth]/route.ts
export const { GET, POST } = auth;
```

Register `https://app.example.com/api/auth/callback` as the redirect URI of the web client (Admin →
application → authentication). The handler derives everything else:

| Option                       | Default                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------- |
| `basePath`                   | `/api/auth`                                                                       |
| `resource`                   | the audience of the realm (see the table above)                                   |
| `scopes`                     | `openid profile email` and the account scopes of the realm                        |
| `secret` or `cookieKeys`     | `cookieKeys` (32-byte keys by ID) with `activeKey`, for managed key rotation      |
| `offlineAccess`              | `consent`                                                                         |
| `maxSessionAge`              | 7 days                                                                            |
| `pages`                      | `/sign-in`, `/reset-password`, `/verify-email`, `/confirm-email`, `/account`, `/` |
| `clientIpHeader`, `clientIp` | the rightmost `X-Forwarded-For` entry, then `127.0.0.1`                           |
| `allowedHosts`               | the host of `origin`                                                              |
| `internalUrl`                | the issuer origin                                                                 |

Set `clientIpHeader` to a header that the ingress overwrites: IAM applies its per-IP limits to this
value. A configured header that is missing or invalid fails the request.

Routes under `basePath`:

| Method | Path                       | Purpose                                                        |
| ------ | -------------------------- | -------------------------------------------------------------- |
| POST   | `configuration`            | Enabled sign-in methods, password rules and the session policy |
| POST   | `start`, `step`            | Sign-in, sign-up, recovery and reverification attempts         |
| POST   | `refresh`, `logout`        | Session rotation and sign-out                                  |
| POST   | `discard`                  | Forget a session whose logout could not be confirmed           |
| POST   | `user`                     | The current user from IAM userinfo                             |
| POST   | `reset`                    | New password with the proof from the reset link                |
| POST   | `account/*`                | Sessions, password, email, profile and connected accounts      |
| POST   | `operator-invitation`      | Platform realm only: accept an operator invitation             |
| GET    | `callback`                 | Social sign-in return; completes the code exchange             |
| GET    | `reset-link`, `email-link` | Move a one-time proof into a cookie and open the page          |
| GET    | `verified`                 | Email verification result → `pages.verifyEmail?result=`        |

`auth.getAuth(request)` verifies the `Bearer` token of a request to the application's own API and
returns `{ userId, sessionId, claims }` or `null`. `auth.hasSession(request)` only checks the
session presence cookie and never throws. For Express:
`app.all("/api/auth/*", toNodeHandler(auth.handler, { origin }))`.

### Next.js proxy

```ts
// proxy.ts
import { createAuthProxy } from "@zaytra/auth/nextjs";
import { auth } from "./auth";

const protect = createAuthProxy(auth, {
  // The sign-in page and the handler path are always public. Email links open the others.
  publicRoutes: [
    "/",
    "/pricing",
    "/sign-up",
    "/forgot-password",
    "/reset-password",
    "/verify-email",
    "/confirm-email",
  ],
});
export const proxy = (request: Request) => protect(request);
// The route handler and the application APIs check access themselves.
export const config = { matcher: ["/((?!api/|_next/|favicon.ico).*)"] };
```

The proxy reads the session presence cookie that the handler sets on `/` next to the credentials
cookie; it holds no token. Visitors without a session get a `303` redirect to sign-in with a local
`redirect_url`; requests other than `GET` and `HEAD` get `401` with `SIGN_IN_REQUIRED`. Redirects
are built from the configured `origin`, never from the request. `"/"` matches only the home page and
other routes match their path and the paths below it. The proxy does not verify tokens: pages
restore the session in the browser and APIs call `getAuth`.

## React

```tsx
import {
  SignedIn,
  SignedOut,
  SignInButton,
  UserButton,
  ZaytraAuthProvider,
} from "@zaytra/auth/react";

<ZaytraAuthProvider appName="Acme" logo={<Logo />} navigate={router.push}>
  <SignedIn>
    <UserButton />
  </SignedIn>
  <SignedOut>
    <SignInButton />
  </SignedOut>
</ZaytraAuthProvider>;
```

| Component                                                             | Page or place                                                              |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `SignIn`                                                              | Email → password or email code, phone code, social providers               |
| `SignUp`                                                              | Names, email and password; code or social sign-up; verification notice     |
| `ForgotPassword`                                                      | Requests a reset link in a separate recovery attempt                       |
| `ResetPassword`                                                       | `pages.resetPassword`; sets the new password, handles `?error=invalid`     |
| `VerifyEmail`                                                         | `pages.verifyEmail`; shows the `?result=` of the link                      |
| `ConfirmEmailChange`                                                  | `pages.confirmEmail`; confirms a new address in the requesting browser     |
| `UserButton`                                                          | Avatar menu: "Manage account", custom items, sign-out                      |
| `UserProfile`                                                         | Profile, email, phone, connected accounts, password, devices, custom pages |
| `SignInButton`, `SignUpButton`, `SignOutButton`                       | Wrap your own button; return to the current page                           |
| `SignedIn`, `SignedOut`, `AuthLoading`, `Protect`, `RedirectToSignIn` | Rendering by state                                                         |

The provider mounts the reverification dialog. The components render only what the realm enables:
methods, sign-up, password reset, the phone channel and providers come from `configuration`. Account
sections follow the session capabilities (`canChangePassword`, `canSetPassword`, `canChangeEmail`).

### Hooks

- `useAuth()`: `status` (`loading`, `signed-in`, `signed-out`, `blocked`), `isLoaded`, `isSignedIn`,
  `userId`, `user`, `generation`, `notice`, `error`, `getToken()`,
  `signOut({ everywhere, redirectUrl })`, `reload()`, `retry()`, `acknowledge()` and `dismiss()`.
- `useUser()`: the user and its loading state.
- `useReverification(action)`: wraps an action of your own. When it fails with
  `REAUTHENTICATION_REQUIRED`, the dialog opens; after the user signed in again the action rejects
  with `REVERIFIED`, and the user repeats it.
- `useAuthClient()`: the `AuthClient` for custom flows (`start`, `step`, `account`).

`generation` changes whenever the signed-in login changes. Key data caches by it, for example
`onLoginChange={() => apollo.clearStore()}` on the provider. `notice` is `signed-out` after a
sign-out in another tab and `scope-reset` when the selected tenant was suspended or the admin
context became invalid.

### Customization

- `UserProfile.Page` adds pages after the built-in ones; `hiddenPages` removes built-in ones.
  `UserButton.Action` and `UserButton.Link` add menu items; `userProfilePages` passes pages to the
  profile dialog of the button.
- `localization` on the provider overrides any string, including the error messages (`errors`).
- `returnUrlParam` names the return query parameter (default `redirect_url`).
- `appearance.variables` sets theme tokens for the components only (`colorPrimary`,
  `colorBackground`, `colorDanger`, `borderRadius`, `fontFamily` and others).
- `appearance.elements` adds classes per element: `card`, `header`, `logo`, `title`, `subtitle`,
  `body`, `footer`, `socialButtons`, `socialButton`, `divider`, `input`, `primaryButton`,
  `secondaryButton`, `alert`, `notice`, `consent`, `userButton`, `userButtonMenu`, `userProfile`,
  `userProfileNav` and `reverification`.

Every element also carries `data-zaytra-element="<key>"` and every input
`data-zaytra-field="<name>"`. They are stable hooks for styles and end-to-end tests.

### Styling

The components use only the shadcn/ui theme tokens (`background`, `foreground`, `card`, `muted`,
`primary`, `destructive`, `border`, `input`, `ring`, `radius`) and Tailwind CSS v4 utilities. They
follow the theme of the host application, including dark mode. Tailwind must scan the package:

```css
@import "tailwindcss";
@source "../node_modules/@zaytra/auth/dist/react.js";
```

## How Admin integrates the package

Admin is a client of the package like any other application; it keeps no authentication logic of its
own:

- `admin/src/server/auth/platform-auth.ts` creates the handler for the platform issuer from the
  Admin configuration: managed `cookieKeys`, the ingress `clientIpHeader` (or the loopback address
  behind the local launcher) and the Admin pages. A configuration error answers JSON requests with
  `AUTH_CONFIGURATION_ERROR` and sends links to their error pages without the proof.
- `admin/src/domains/auth/client.ts` exports the page's `AuthClient`. The Apollo link, the account
  screens and the components share it, so a login change, a reverification and a tenant reset reach
  all of them. The Apollo cache is cleared through `onLoginChange`.
- `AdminAuthProvider` passes Next.js navigation, the branding, `returnUrlParam="returnUrl"` and the
  strings of the active Admin locale (`admin.auth.ui.*` in the `auth` catalog) to the provider.
- The sign-in, sign-up and recovery pages render the package components. The profile page keeps its
  Admin layout and calls the account operations through the shared client.

The operator console and any other application built on Zaytra IAM integrate the same way with their
own issuer.

## Backend operations used by the account screens

The account screens use the headless account API. Two operations exist for them:
`account/password/set` (an identity without a password adds one) and `account/profile/update`
(application realms; first and last name). The administrator-managed web client of an application
holds all account scopes; a service-linked client holds those its provisioning lists. See
[[specs/canonical/services/iam/contract-realm-account|Public realm endpoints and account self-service]].
