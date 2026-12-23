/**
 * `@zaytra/auth`: the framework-agnostic core, the equivalent of Clerk's `clerk-js`. `AuthClient`
 * runs the browser session against the route handler of `@zaytra/auth/server`; the protocol types
 * are shared by every layer. React components live in `@zaytra/auth/react`.
 */
export {
  AuthClient,
  asAuthError,
  type AuthClientApi,
  type AuthClientOptions,
  type AuthNotice,
  type AuthSnapshot,
  type AuthStatus,
} from "./core/client.js";
export * from "./core/protocol.js";
