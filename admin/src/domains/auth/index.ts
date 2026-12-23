/**
 * Auth domain public API.
 * Exports all components, hooks, utilities, and types for authentication.
 */

// Components
export { AuthGuard, ProfileCompletionGuard, SessionProvider } from "./components";

// Context
export { AuthContext } from "./context";

// Hooks
export { useAuth, useSignOut, useCurrentUser, useSession } from "./hooks";

// Schemas
export {
  emailSchema,
  credentialPasswordSchema,
  passwordSchema,
  confirmPasswordSchema,
  passwordWithConfirmSchema,
} from "./schemas";

export { USER_FRAGMENT, USER_ERROR_FRAGMENT, CURRENT_USER_QUERY } from "./graphql";
