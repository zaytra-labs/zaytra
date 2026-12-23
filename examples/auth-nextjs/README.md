# Embedded authentication in a Next.js application

A minimal customer application that signs its users in to a Zaytra application realm with the
components from `@zaytra/auth/react` and the route handler from `@zaytra/auth/nextjs`. The same
components work in any React framework: there, take the route handler from `@zaytra/auth/server` and
pass your router's navigation callback to the provider.

## Set up the application in Admin

Start the backend and edge using the [quickstart](../../README.md#quickstart). Admin uses port 3000
behind its ingress on 8080. This example uses a separate origin on port 3100. In the example
directory, run `cp .env.example .env.local` once. Keep that file private.

1. Open the application, then its authentication settings, and add the callback URL
   `http://localhost:3100/api/auth/callback`. Admin creates the confidential web client and shows
   its secret once.
2. Enable the sign-in methods you want: password, email code, phone code, Google or Facebook.
3. Set the issuer to `http://localhost:10010/auth/applications/<application-id>` for local IAM. In
   `.env.local`, supply the client ID, client secret and a random cookie secret of at least 32
   characters (`openssl rand -base64 48`).

## Run

```bash
npm install
npm run dev
```

Open `http://localhost:3100`. The pages are:

| Page               | Component            | Purpose                                         |
| ------------------ | -------------------- | ----------------------------------------------- |
| `/sign-in`         | `SignIn`             | Password, email or phone code, social providers |
| `/sign-up`         | `SignUp`             | Registration and email verification notice      |
| `/forgot-password` | `ForgotPassword`     | Request a reset link                            |
| `/reset-password`  | `ResetPassword`      | Opened from the reset email                     |
| `/verify-email`    | `VerifyEmail`        | Opened from the verification email              |
| `/confirm-email`   | `ConfirmEmailChange` | Opened from the email change confirmation       |
| `/account`         | `UserProfile`        | Profile, email, connections, password, devices  |

`proxy.ts` sends visitors without a session to `/sign-in` before a protected page renders. It only
checks that the encrypted session cookie exists; the page still restores the session in the browser,
and your API verifies the access token.

Account changes that need a recent sign-in, such as a new password, open a dialog where the user
signs in again without leaving the page; the user then repeats the change. Call `useReverification`
to get the same behaviour for your own actions.

`app/api/me/route.ts` shows how your own API verifies the access token that `useAuth().getToken()`
returns.

## Styling

`app/globals.css` contains the default shadcn/ui theme. If your application already uses shadcn/ui,
keep your theme and add only the `@source` line, so that Tailwind generates the classes of the
components.
