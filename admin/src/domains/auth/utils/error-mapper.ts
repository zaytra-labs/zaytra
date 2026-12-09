import type { ApiGenericUserError } from "@/graphql/types";
import type { IntlShape } from "react-intl";
import { mapServerErrors } from "@/layouts/modals/forms/server-errors";

/**
 * Error mapping configuration.
 * Maps GraphQL error codes to user-friendly messages and form fields.
 */
interface ErrorMapping {
  [code: string]: {
    field?: string;
    message: string;
  };
}

/**
 * Maps GraphQL error codes from IAM service to user-friendly messages.
 *
 * Actual error codes from the API:
 * - INVALID_CREDENTIALS: Sign in failed (wrong email/password)
 * - EMAIL_ALREADY_EXISTS: Sign up failed (email taken) - includes field: ["email"]
 * - SIGNUP_FAILED: Sign up internal error
 * - INVALID_REFRESH_TOKEN: Token refresh failed
 * - UNAUTHORIZED: Invalid or expired session
 * - INTERNAL_ERROR: Unexpected server error
 * - NETWORK_ERROR: Client-side network failure (added by hooks)
 */
const AUTH_ERROR_MAP: ErrorMapping = {
  // Sign In Errors
  INVALID_CREDENTIALS: {
    field: "password",
    message: "admin.core.auth.errors.invalidCredentials",
  },

  // Sign Up Errors
  EMAIL_ALREADY_EXISTS: {
    field: "email",
    message: "admin.core.auth.errors.emailAlreadyExists",
  },
  SIGNUP_FAILED: {
    message: "admin.core.auth.errors.signupFailed",
  },

  // Token/Session Errors
  INVALID_REFRESH_TOKEN: {
    message: "admin.core.auth.errors.sessionExpired",
  },
  UNAUTHORIZED: {
    message: "admin.core.auth.errors.sessionInvalid",
  },

  // General Errors
  INTERNAL_ERROR: {
    message: "admin.core.auth.errors.unexpected",
  },
  NETWORK_ERROR: {
    message: "admin.core.auth.errors.network",
  },
};

/**
 * Result from mapping GraphQL errors to form errors.
 */
export interface MapErrorsResult {
  /** Whether any field-level errors were set */
  hasFieldErrors: boolean;
  /** Errors that couldn't be mapped to specific fields */
  generalErrors: string[];
}

/**
 * Maps GraphQL userErrors to react-hook-form field errors.
 *
 * The IAM API returns errors in format:
 * { code: string, message: string, field?: string[] }
 *
 * The error code yields a localized message and a default field (`AUTH_ERROR_MAP`); parsing
 * field paths is done by the shared `mapServerErrors`. Errors without a known field go to
 * `generalErrors`.
 *
 * @param errors - Array of GraphQL user errors
 * @param setError - react-hook-form setError function
 * @param intl - intl for localizing messages by error code
 * @param knownFields - form fields that errors may be written to
 * @returns Object with hasFieldErrors flag and generalErrors array
 */
export function mapGraphQLErrorsToForm<T extends Record<string, unknown>>(
  errors: ApiGenericUserError[],
  setError: (name: keyof T, error: { message: string }) => void,
  intl: IntlShape,
  knownFields: readonly (keyof T & string)[],
): MapErrorsResult {
  const localized = errors.map((error) => {
    const mapping = error.code ? AUTH_ERROR_MAP[error.code] : undefined;
    return {
      field: error.field?.length ? error.field : mapping?.field ? [mapping.field] : null,
      message: mapping ? intl.formatMessage({ id: mapping.message }) : error.message,
    };
  });
  const { fieldErrors, formErrors } = mapServerErrors(localized, { knownFields });

  for (const { field, message } of fieldErrors) {
    setError(field as keyof T, { message });
  }

  return { hasFieldErrors: fieldErrors.length > 0, generalErrors: formErrors };
}

/**
 * Gets a user-friendly message for an error code.
 * Falls back to default message if code is not mapped.
 *
 * @param code - Error code from API
 * @param defaultMessage - Fallback message
 * @returns User-friendly error message
 */
export function getErrorMessage(
  code: string | null | undefined,
  defaultMessage: string = "admin.core.auth.errors.unexpectedShort",
): string {
  if (!code) {
    return defaultMessage;
  }
  return AUTH_ERROR_MAP[code]?.message ?? defaultMessage;
}

/**
 * Creates a network error object for use when API calls fail.
 */
export function createNetworkError(): ApiGenericUserError {
  return {
    code: "NETWORK_ERROR",
    message: AUTH_ERROR_MAP.NETWORK_ERROR.message,
    field: null,
  };
}
