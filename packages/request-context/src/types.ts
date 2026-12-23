/**
 * Project identity resolved by IAM
 */
export interface ContextProject {
  id: string;
  name: string;
  displayName: string;
  organizationId: string;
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
