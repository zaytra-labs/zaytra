/**
 * Project context from project service
 */
export interface ContextProject {
  id: string;
  name: string;
  displayName: string;
  organizationId: string;
  timezone: string;
  email: string | null;
  defaultLocale: string;
  /** Active locale codes from the Project bounded context. */
  locales: readonly string[];
}

/**
 * User context from IAM service (for admin APIs)
 */
export interface ContextUser {
  id: string;
  name: string;
  email?: string;
}

/**
 * Broker result types
 */
export interface UserError {
  code: string;
  message: string;
  field?: string[];
}

export interface GetCurrentUserResult {
  user: ContextUser | null;
  userErrors: UserError[];
}

export interface GetCurrentProjectResult {
  project: ContextProject | null;
  userErrors: UserError[];
}
