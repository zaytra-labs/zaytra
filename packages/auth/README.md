# @zaytra/auth

Authentication for applications built on Zaytra IAM, in the style of Clerk: React components on
shadcn/ui, a browser session client and a server route handler for the IAM headless API.

```sh
npm install @zaytra/auth@beta
```

| Entry                 | Contents                                                                    |
| --------------------- | --------------------------------------------------------------------------- |
| `@zaytra/auth`        | `AuthClient`, the browser session for the route handler, and protocol types |
| `@zaytra/auth/react`  | `ZaytraAuthProvider`, `SignIn`, `SignUp`, `UserButton`, `UserProfile`, ...  |
| `@zaytra/auth/server` | `createZaytraAuth`: a Fetch API route handler and `toNodeHandler`           |
| `@zaytra/auth/nextjs` | The route handler and `createAuthProxy` for Next.js                         |

`react` and `react-dom` (18.2 or newer) are peer dependencies of `@zaytra/auth/react`; the server
entries do not need them.

## Next.js setup

Register the exact callback URL `https://app.example.com/api/auth/callback` for the confidential web
client. Use the application issuer and keep the client secret and a separate random cookie secret of
at least 32 characters on the server.

```ts
// auth.ts: server only, it holds the client secret.
import { createZaytraAuth } from "@zaytra/auth/nextjs";

export const auth = createZaytraAuth({
  issuer: process.env.ZAYTRA_AUTH_ISSUER!, // https://api.example.com/auth/applications/<id>
  clientId: process.env.ZAYTRA_AUTH_CLIENT_ID!,
  clientSecret: process.env.ZAYTRA_AUTH_CLIENT_SECRET!,
  origin: "https://app.example.com",
  secret: process.env.ZAYTRA_AUTH_COOKIE_SECRET!,
});
```

```ts
// app/api/auth/[...auth]/route.ts
import { auth } from "@/auth";

export const { GET, POST } = auth;
```

```tsx
// app/sign-in/page.tsx
import { SignIn } from "@zaytra/auth/react";

export default function Page() {
  return <SignIn />;
}
```

Wrap the application in `ZaytraAuthProvider` and let Tailwind CSS v4 scan the components:

```css
@import "tailwindcss";
@source "../node_modules/@zaytra/auth/dist/react.js";
```

See the [Next.js example](https://github.com/zaytra-labs/zaytra/tree/main/examples/auth-nextjs) for
the provider, proxy, account pages and API token verification.
