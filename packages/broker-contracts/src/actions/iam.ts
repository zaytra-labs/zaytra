/**
 * IAM service broker action types
 */

// ============================================================================
// Roles Actions
// ============================================================================

export interface Permission {
  resource: string;
  action: "read" | "write" | "admin";
}

/** Project identity for internal lookups. */
export interface ProjectIdentity {
  id: string;
  organizationId: string;
  name: string;
  displayName: string;
}
export interface GetProjectByNameParams {
  name: string;
}
export interface GetProjectByIdParams {
  id: string;
  organizationId: string;
  /** Notification templates require an active project. */
  activeOnly?: boolean;
}
export interface ProjectLookupResult {
  project: ProjectIdentity | null;
}

// ============================================================================
// Application Actions
// ============================================================================

export interface AllocateApplicationIdParams {}

export interface AllocateApplicationIdResult {
  success: boolean;
  applicationId?: string;
  error?: string;
}

export interface ServiceLinkedOwnerInput {
  linkedOwnerType: string;
  linkedOwnerId: string;
}

export type ResourceManagementInput =
  | { managementMode: "organization" }
  | {
      managementMode: "service";
      linkedOwner: ServiceLinkedOwnerInput;
    };

export type CreateApplicationParams = {
  applicationId: string;
  userId: string;
  organizationId: string;
  name: string;
  displayName: string;
  description?: string;
  /**
   * Generic application-auth bootstrap for trusted service-linked callers.
   * IAM owns protocol validation; the owning service supplies its web client
   * URLs, presentation defaults, and explicit email-verification policy.
   */
  applicationAuth?: {
    origin: string;
    redirectUri: string;
    /** Explicit grants for the service-managed confidential client. Omission grants none. */
    accountScopes?: readonly (
      | "account.sessions.read"
      | "account.sessions.revoke"
      | "account.credentials.write"
      | "account.connections.read"
      | "account.connections.write"
      | "account.profile.write"
    )[];
    defaultLocale: "en";
    emailVerificationRequired: boolean;
  };
} & ResourceManagementInput;

export interface CreateApplicationResult {
  success: boolean;
  applicationId?: string;
  error?: string;
}

export interface DeleteServiceLinkedApplicationParams {
  applicationId: string;
  organizationId: string;
  linkedOwner: ServiceLinkedOwnerInput;
}

export interface DeleteServiceLinkedApplicationResult {
  success: boolean;
  error?: string;
}

export type ApplicationAuthMethod = "password" | "email_otp" | "phone_otp";
export type ApplicationAuthProvider = "google" | "facebook";

export interface ServiceLinkedApplicationAuthSettings {
  realmEnabled: boolean;
  registrationMode: "open" | "disabled";
  revision: number;
  methods: Array<{
    method: ApplicationAuthMethod;
    enabled: boolean;
    configured: boolean;
  }>;
  providers: Array<{
    provider: ApplicationAuthProvider;
    enabled: boolean;
    configured: boolean;
  }>;
}

export interface GetServiceLinkedApplicationAuthSettingsParams {
  applicationId: string;
  organizationId: string;
  linkedOwner: ServiceLinkedOwnerInput;
}

export interface UpdateServiceLinkedApplicationAuthSettingsParams extends GetServiceLinkedApplicationAuthSettingsParams {
  userId: string;
  enabledMethods: ApplicationAuthMethod[];
}

/** Credential-bearing synchronous command; never persist it in a workflow. */
export type ApplicationAuthProviderOperation =
  | {
      action: "configure";
      provider: ApplicationAuthProvider;
      clientId: string;
      clientSecret: string;
      scopes: string[];
    }
  | { action: "update"; provider: ApplicationAuthProvider; enabled?: boolean; scopes?: string[] }
  | {
      action: "rotate_credentials";
      provider: ApplicationAuthProvider;
      clientId: string;
      clientSecret: string;
    }
  | { action: "delete_credentials"; provider: ApplicationAuthProvider };

export interface UpdateServiceLinkedApplicationAuthProviderParams extends GetServiceLinkedApplicationAuthSettingsParams {
  userId: string;
  operation: ApplicationAuthProviderOperation;
}

export interface ServiceLinkedApplicationAuthSettingsResult {
  success: boolean;
  settings?: ServiceLinkedApplicationAuthSettings;
  error?: string;
  errorCode?: string;
}

export interface GetServiceLinkedApplicationWebClientParams {
  applicationId: string;
  organizationId: string;
  linkedOwner: ServiceLinkedOwnerInput;
}

/** Secret-free projection of the confidential web client of a service-linked application. */
export interface ServiceLinkedApplicationWebClient {
  clientId: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: "client_secret_basic";
}

export interface GetServiceLinkedApplicationWebClientResult {
  success: boolean;
  client?: ServiceLinkedApplicationWebClient;
  error?: string;
  errorCode?: string;
}

export interface RotateServiceLinkedApplicationClientSecretParams {
  applicationId: string;
  organizationId: string;
  linkedOwner: ServiceLinkedOwnerInput;
  userId: string;
  /** Invalidate the replaced secret at once instead of after the 24-hour overlap. */
  revokePrevious?: boolean;
}

export interface RotateServiceLinkedApplicationClientSecretResult {
  success: boolean;
  clientId?: string;
  /** Plaintext secret returned exactly once; IAM stores only its hash. */
  clientSecret?: string;
  error?: string;
  errorCode?: string;
}

export interface ValidateServiceLinkedApplicationTokenParams {
  applicationId: string;
  organizationId: string;
  linkedOwner: ServiceLinkedOwnerInput;
  token: string;
}

export type ValidateServiceLinkedApplicationTokenResult =
  | { status: "active"; userId: string; sessionId: string }
  | { status: "invalid"; reasonCategory: string }
  | { status: "unavailable" };

export interface GetServiceLinkedApplicationUserParams {
  applicationId: string;
  organizationId: string;
  linkedOwner: ServiceLinkedOwnerInput;
  userId: string;
}

export type GetServiceLinkedApplicationUserResult =
  | {
      found: true;
      user: {
        id: string;
        status: "active" | "blocked";
        email: string | null;
        emailVerified: boolean;
        phoneNumber: string | null;
        phoneNumberVerified: boolean;
        firstName: string | null;
        lastName: string | null;
      };
    }
  | {
      found: false;
    };

export interface DeleteServiceLinkedApplicationUserParams extends GetServiceLinkedApplicationUserParams {
  requestId: string;
}

export interface DeleteServiceLinkedApplicationUserResult {
  success: boolean;
  deleted: boolean;
  error?: string;
  errorCode?: string;
}

// ============================================================================
// Authorization Actions
// ============================================================================

export interface ProtectedResourceRef {
  organizationId: string;
  resourceKind: string;
  resourceId: string;
  ownerType?: string;
  ownerId?: string;
}

export interface LinkedOwnerRef extends ProtectedResourceRef {
  linkedService: string;
  linkedOwnerType: string;
  linkedOwnerId: string;
}

export interface ServiceLinkedAuthorizationDetails extends LinkedOwnerRef {}

export interface BrokerAuthorizeParams {
  subject?: string;
  organizationId?: string;
  organizationName?: string;
  domain?: string;
  resource: string;
  action: string;
}

export type AuthorizeParams = BrokerAuthorizeParams;

export type AuthorizeDeniedCode = "RESOURCE_SERVICE_LINKED";

export interface AuthorizeResult {
  allowed: boolean;
  deniedReason?: string;
}

export interface BatchAuthorizeRequest {
  userId: string;
  domain?: string;
  resource: string;
  action: string;
}

export interface ProtectedResourceAuthorizeParams {
  protectedResource: ProtectedResourceRef;
}

export interface ProtectedResourceAuthorizeResult {
  allowed: boolean;
  deniedReason?: string;
  deniedCode?: AuthorizeDeniedCode;
  serviceLinkedDetails?: ServiceLinkedAuthorizationDetails;
}

export interface BatchAuthorizeParams {
  organizationId: string;
  requests: BatchAuthorizeRequest[];
}

export interface BatchAuthorizeResult {
  results: boolean[];
}

// ============================================================================
// User Actions
// ============================================================================

export interface GetCurrentUserParams {
  accessToken: string;
}

export interface GetCurrentUserResult {
  user: {
    id: string;
    name: string;
    email?: string;
  } | null;
  userErrors: Array<{ code: string; message: string }>;
}

/** The verified integration binding selects the layer. The request cannot name one. */
export interface ClearHoldParams {
  commandKey: string;
  organizationId: string;
  reason: string;
}
export interface SetHoldParams extends ClearHoldParams {
  externalRef?: string;
}
export type HoldResult =
  | {
      source: "BILLING" | "OPERATOR";
      active: boolean;
      generation: number;
      effectiveSuspended: boolean;
      changed: boolean;
    }
  | { state: "PURGED" }
  | { error: string };
export interface ListOrganizationStatesParams {
  organizationId?: string;
  cursor?: string;
  limit?: number;
}
export interface OrganizationState {
  organizationId: string;
  handle: string;
  ownerUserId: string | null;
  lifecycle:
    | "PROVISIONING"
    | "CANCELLING"
    | "CANCELLED"
    | "ACTIVE"
    | "PENDING_DELETION"
    | "PURGING"
    | "PURGED";
  lifecycleGeneration: number;
  effectiveState: string;
  effectiveSuspended: boolean;
  holds: Array<{
    source: "BILLING" | "OPERATOR";
    active: boolean;
    generation: number;
    changedAt: string;
    reason: string;
  }>;
  deletionRequest: {
    requestId: string;
    cutoffAt: string;
    purgeDeadlineAt: string;
    withinRecovery: boolean;
  } | null;
}
export interface ListOrganizationStatesResult {
  items: OrganizationState[];
  nextCursor: string | null;
}

export interface GetOrganizationOwnerContactParams {
  organizationId: string;
  ownerUserId: string;
}
export interface GetOrganizationOwnerContactResult {
  email: string;
}

/** Short-lived IAM proof for a single payment operation. Never a tenant grant. */
export interface RecoveryRequest {
  operation: "balance" | "payment";
  proof: string;
}

export interface RecoveryAuthorization {
  organizationId: string;
  ownerUserId: string;
  commandKey?: string;
}

export interface OutstandingBalance {
  amountMinor: number;
  currency: string;
}

export interface PaymentSession {
  purpose: "payment";
  url: string;
}
