import { safeReturnUrl as localReturnUrl } from "@zaytra/auth";

/** The browser contract of the auth route handler, owned by `@zaytra/auth`. */
export {
  AUTH_ERROR_CODES as authCodes,
  AuthError,
  type AccountActions,
  type AccountSessions,
  type AuthErrorCode as AuthCode,
  type Authorization,
  type DeviceSession,
} from "@zaytra/auth";

/** Admin pages open the workspace when there is no valid return URL. */
export const ADMIN_HOME = "/workspace";

/** A local page to return to, including invitation query parameters; otherwise the workspace. */
export function safeReturnUrl(value?: string | null): string {
  return localReturnUrl(value, ADMIN_HOME);
}
