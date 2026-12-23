---
"@zaytra/auth": minor
"zaytra": patch
---

### Added

- The new `@zaytra/auth` package provides a browser `AuthClient` and a server route handler
  for Zaytra IAM. Use `createZaytraAuth` from `@zaytra/auth/server` with Fetch or Node.js,
  or use `@zaytra/auth/nextjs` with `createAuthProxy` to protect Next.js pages. The handler
  keeps refresh tokens in encrypted HttpOnly cookies.
- `@zaytra/auth/react` provides `ZaytraAuthProvider`, `SignIn`, `SignUp`, recovery and
  verification forms, `UserButton` and `UserProfile`. Users can manage sessions, edit their
  profile and add a password after signing in with a code or social provider. Platform users
  can enroll an authenticator and save single-use backup codes.

### Breaking changes

- Applications now host sign-in, registration, consent and account pages. IAM no longer serves
  these pages or supports public OAuth clients. Admin GraphQL no longer signs users in or
  manages sessions. Use the headless transaction and account APIs with a confidential web client.
- Scripts calling Admin auth routes directly must send `X-Zaytra-Auth: 1` and include the
  `consent` decision when starting headless sign-in. Custom platform clients must handle
  `two_factor_required` and `two_factor_setup_required` and restart sign-in after enrollment.

### Upgrade notes

- Install `@zaytra/auth@beta`, mount the handler at `/api/auth` and register the exact application
  origin plus `/api/auth/callback`. Use the issuer from `Application.auth.protocolUrls`. Keep the
  client secret and a separate random cookie secret of at least 32 characters on the server.
- For React, wrap the application in `ZaytraAuthProvider`. With Tailwind CSS v4, add
  `@source "../node_modules/@zaytra/auth/dist/react.js";` to the stylesheet that imports Tailwind.
  See the [Next.js example](https://github.com/zaytra-labs/zaytra/tree/main/examples/auth-nextjs).
