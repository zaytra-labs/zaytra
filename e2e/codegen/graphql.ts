import type { TypedDocumentNode as DocumentNode } from "@graphql-typed-document-node/core";
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = {
  [_ in K]?: never;
};
export type Incremental<T> =
  T | { [P in keyof T]?: P extends " $fragmentName" | "__typename" ? T[P] : never };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string };
  String: { input: string; output: string };
  Boolean: { input: boolean; output: boolean };
  Int: { input: number; output: number };
  Float: { input: number; output: number };
  /** Stable identifier of a catalog-owned authentication method. */
  ApplicationAuthMethodId: { input: unknown; output: unknown };
  /** An arbitrary-size integer serialized as a decimal string. */
  BigInt: { input: string; output: string };
  /** An ISO 8601 date-time string. */
  DateTime: { input: string; output: string };
  /** An arbitrary-precision signed decimal serialized as a string. */
  Decimal: { input: unknown; output: unknown };
  /** A syntactically valid email address. */
  Email: { input: string; output: string };
  /** A JSON-serializable value with secrets excluded. */
  JSON: { input: unknown; output: unknown };
  TransportOptions: { input: unknown; output: unknown };
  /** An absolute RFC 3986 or RFC 3987 URL string. */
  URL: { input: string; output: string };
  Upload: { input: unknown; output: unknown };
  join__FieldSet: { input: unknown; output: unknown };
  link__Import: { input: unknown; output: unknown };
};

/**
 * Action level for permissions.
 * Hierarchy: read < write < admin
 * - admin includes write and read
 * - write includes read
 */
export enum Action {
  Admin = "admin",
  Read = "read",
  Write = "write",
}

/** Owner of an admin extension. */
export enum AdminExtensionOwnerKind {
  App = "APP",
  Service = "SERVICE",
}

/** How a capability is selected for execution. */
export enum AppCapabilityAssignmentMode {
  Project = "PROJECT",
  Resource = "RESOURCE",
}

/** State of the route assignment used to resolve a capability. */
export enum AppCapabilityAssignmentStatus {
  Active = "ACTIVE",
  Disabled = "DISABLED",
}

/** State of a capability route owned by an installation. */
export enum AppCapabilityBindingStatus {
  Active = "ACTIVE",
  Deprecated = "DEPRECATED",
  Inactive = "INACTIVE",
  Maintenance = "MAINTENANCE",
}

export enum AppCapabilityReadinessStatus {
  Checking = "CHECKING",
  Invalid = "INVALID",
  NotConfigured = "NOT_CONFIGURED",
  Ready = "READY",
  Unavailable = "UNAVAILABLE",
}

/** Root configuration operation for an existing App installation. */
export type AppInstallationConfigurationUpdateInput = {
  configuration: Scalars["JSON"]["input"];
};

/** Input for creating an App installation in the current project. */
export type AppInstallationCreateInput = {
  appCode: Scalars["String"]["input"];
  configuration?: InputMaybe<Scalars["JSON"]["input"]>;
  grantedScopes?: InputMaybe<Array<Scalars["String"]["input"]>>;
  secrets?: InputMaybe<Array<AppSecretInput>>;
};

/** Persisted health state of an App installation. */
export enum AppInstallationHealthStatus {
  Degraded = "DEGRADED",
  Healthy = "HEALTHY",
  Unhealthy = "UNHEALTHY",
  Unknown = "UNKNOWN",
}

/**
 * Lifecycle action applied to an existing App installation.
 *
 * Deletion is intentionally absent: aggregate deletion is exposed only through
 * appInstallationDelete.
 */
export enum AppInstallationLifecycleOperationAction {
  Resume = "RESUME",
  Suspend = "SUSPEND",
  Upgrade = "UPGRADE",
}

export type AppInstallationLifecycleOperationInput = {
  action: AppInstallationLifecycleOperationAction;
};

/** Stable type of an App installation update operation result. */
export enum AppInstallationOperationType {
  ConfigurationUpdate = "CONFIGURATION_UPDATE",
  ReceiverTokenRevoke = "RECEIVER_TOKEN_REVOKE",
  ReceiverTokenRotate = "RECEIVER_TOKEN_ROTATE",
  ScopesReplace = "SCOPES_REPLACE",
  SecretSet = "SECRET_SET",
  StatusResume = "STATUS_RESUME",
  StatusSuspend = "STATUS_SUSPEND",
  VersionUpgrade = "VERSION_UPGRADE",
}

/** Complete replacement of the scope links owned by an App installation. */
export type AppInstallationScopesReplaceInput = {
  grantedScopes: Array<Scalars["String"]["input"]>;
};

export enum AppInstallationSecretOperationAction {
  Set = "SET",
}

/** Operation for setting or rotating one write-only App installation secret. */
export type AppInstallationSecretOperationInput = {
  action: AppInstallationSecretOperationAction;
  name: Scalars["String"]["input"];
  value: Scalars["String"]["input"];
};

/** Lifecycle state of an App installation. */
export enum AppInstallationStatus {
  Active = "ACTIVE",
  Installing = "INSTALLING",
  InstallFailed = "INSTALL_FAILED",
  PendingConsent = "PENDING_CONSENT",
  Resuming = "RESUMING",
  Suspended = "SUSPENDED",
  Suspending = "SUSPENDING",
  Uninstalled = "UNINSTALLED",
  Uninstalling = "UNINSTALLING",
  UninstallFailed = "UNINSTALL_FAILED",
  UpdateFailed = "UPDATE_FAILED",
  Updating = "UPDATING",
}

export type AppInstallationUpdateInput = {
  configuration?: InputMaybe<AppInstallationConfigurationUpdateInput>;
  lifecycle?: InputMaybe<AppInstallationLifecycleOperationInput>;
  receiverToken?: InputMaybe<AppReceiverTokenOperationInput>;
  scopes?: InputMaybe<AppInstallationScopesReplaceInput>;
  secrets?: InputMaybe<Array<AppInstallationSecretOperationInput>>;
};

/** Actor that initiated an App lifecycle operation. */
export enum AppLifecycleActorType {
  Service = "SERVICE",
  System = "SYSTEM",
  User = "USER",
}

/** Execution state of an App lifecycle operation. */
export enum AppLifecycleOperationStatus {
  Failed = "FAILED",
  Pending = "PENDING",
  Running = "RUNNING",
  Succeeded = "SUCCEEDED",
}

/** Type of an App lifecycle operation. */
export enum AppLifecycleOperationType {
  Install = "INSTALL",
  Resume = "RESUME",
  Suspend = "SUSPEND",
  Uninstall = "UNINSTALL",
  Update = "UPDATE",
}

/** Ordering configuration for App */
export type AppOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: AppOrderField;
};

/** Fields available for sorting App */
export enum AppOrderField {
  /** Sort by capabilities */
  Capabilities = "capabilities",
  /** Sort by code */
  Code = "code",
  /** Sort by displayName */
  DisplayName = "displayName",
  /** Sort by installed */
  Installed = "installed",
  /** Sort by status */
  Status = "status",
  /** Sort by updatedAt */
  UpdatedAt = "updatedAt",
  /** Sort by version */
  Version = "version",
}

export enum AppReceiverRotationBlockedReason {
  EndpointNotConfirmed = "ENDPOINT_NOT_CONFIRMED",
  PreviousTokenRetiring = "PREVIOUS_TOKEN_RETIRING",
}

/**
 * All operations that can be applied to an existing App installation.
 *
 * At least one field must be supplied. Empty operation arrays and an input object without a supplied
 * operation are rejected during request validation before the workflow is started.
 *
 * operationResults use the canonical group order declared below: configuration, lifecycle, scopes,
 * then secrets. The order of secrets is preserved within its group.
 */
export enum AppReceiverTokenAction {
  /**
   * Emergency revocation after a compromise: every earlier URL stops working now, callbacks promised
   * to them are lost and the App re-registers its endpoint. Audited separately.
   */
  RevokeCompromised = "REVOKE_COMPROMISED",
  /** Planned rotation: earlier URLs keep working until their leases and the grace period end. */
  Rotate = "ROTATE",
}

export type AppReceiverTokenOperationInput = {
  action: AppReceiverTokenAction;
};

/** Health reported by a ready App runtime. */
export enum AppRuntimeHealthStatus {
  Degraded = "DEGRADED",
  Healthy = "HEALTHY",
  Unhealthy = "UNHEALTHY",
}

/** Runtime state of a bundled App. */
export enum AppRuntimeStatus {
  Failed = "FAILED",
  Ready = "READY",
  Registered = "REGISTERED",
  Starting = "STARTING",
  Stopped = "STOPPED",
}

/** A write-only secret supplied during install or update. */
export type AppSecretInput = {
  name: Scalars["String"]["input"];
  value: Scalars["String"]["input"];
};

/** Filter conditions for App */
export type AppWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<AppWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<AppWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<AppWhereInput>>;
  /** Filter by capabilities */
  capabilities?: InputMaybe<StringFilter>;
  /** Filter by code */
  code?: InputMaybe<StringFilter>;
  /** Filter by displayName */
  displayName?: InputMaybe<StringFilter>;
  /** Filter by installed */
  installed?: InputMaybe<BooleanFilter>;
  /** Filter by status */
  status?: InputMaybe<StringFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by version */
  version?: InputMaybe<StringFilter>;
};

/** Input for archiving an application. */
export type ApplicationArchiveInput = {
  /** Application to archive. */
  applicationId: Scalars["ID"]["input"];
  /** Organization that owns the application. */
  organizationId: Scalars["ID"]["input"];
};

/** Allowed background colors for hosted authentication UI. */
export enum ApplicationAuthBackgroundColor {
  Slate = "SLATE",
  White = "WHITE",
}

/** Branding values for the hosted authentication UI. */
export type ApplicationAuthBrandingInput = {
  backgroundColor?: InputMaybe<ApplicationAuthBackgroundColor>;
  displayName?: InputMaybe<Scalars["String"]["input"]>;
  headline?: InputMaybe<Scalars["String"]["input"]>;
  logoUrl?: InputMaybe<Scalars["String"]["input"]>;
  primaryColor?: InputMaybe<ApplicationAuthPrimaryColor>;
};

/** References to a preconfigured email transport and message templates. */
export type ApplicationAuthEmailDeliveryInput = {
  /** Email sign-in code template. For the `notifications` profile, `iam.auth.login_code`. */
  emailOtpSignInTemplateId: Scalars["String"]["input"];
  /** Email verification template. For the `notifications` profile, `iam.auth.email_verification`. */
  emailVerificationTemplateId: Scalars["String"]["input"];
  /** Password reset template. For the `notifications` profile, `iam.auth.password_reset`. */
  passwordResetTemplateId: Scalars["String"]["input"];
  /**
   * Sender of realm messages. For the `notifications` profile, the ID of the project whose
   * notification settings, templates and providers send email and SMS.
   */
  senderIdentity: Scalars["String"]["input"];
  /** Transport profile. The `notifications` profile sends realm messages through Notifications. */
  transportProfile: Scalars["String"]["input"];
};

/** Capability exposed by an authentication method. */
export enum ApplicationAuthMethodCapability {
  PasswordReset = "PASSWORD_RESET",
  SignIn = "SIGN_IN",
  SignUp = "SIGN_UP",
}

/** Input for updating enabled capabilities of an authentication method. */
export type ApplicationAuthMethodUpdateInput = {
  enabledCapabilities: Array<ApplicationAuthMethodCapability>;
  methodId: Scalars["ApplicationAuthMethodId"]["input"];
};

/** Allowed primary colors for hosted authentication UI. */
export enum ApplicationAuthPrimaryColor {
  Blue = "BLUE",
  Emerald = "EMERALD",
  Indigo = "INDIGO",
  Violet = "VIOLET",
}

/** Input for configuring credentials and scopes of a social provider. */
export type ApplicationAuthProviderConfigureInput = {
  clientId: Scalars["String"]["input"];
  clientSecret: Scalars["String"]["input"];
  provider: ApplicationAuthProviderName;
  scopes: Array<Scalars["String"]["input"]>;
};

/** Input for deleting credentials from a disabled social provider. */
export type ApplicationAuthProviderCredentialsDeleteInput = {
  provider: ApplicationAuthProviderName;
};

/** Input for replacing social provider credentials. */
export type ApplicationAuthProviderCredentialsRotateInput = {
  clientId: Scalars["String"]["input"];
  clientSecret: Scalars["String"]["input"];
  provider: ApplicationAuthProviderName;
};

/** Social authentication providers supported by the code-owned catalog. */
export enum ApplicationAuthProviderName {
  Facebook = "FACEBOOK",
  Google = "GOOGLE",
}

export enum ApplicationAuthProviderOperationAction {
  Configure = "CONFIGURE",
  DeleteCredentials = "DELETE_CREDENTIALS",
  RotateCredentials = "ROTATE_CREDENTIALS",
  Update = "UPDATE",
}

export type ApplicationAuthProviderOperationInput = {
  action: ApplicationAuthProviderOperationAction;
  configure?: InputMaybe<ApplicationAuthProviderConfigureInput>;
  deleteCredentials?: InputMaybe<ApplicationAuthProviderCredentialsDeleteInput>;
  rotateCredentials?: InputMaybe<ApplicationAuthProviderCredentialsRotateInput>;
  update?: InputMaybe<ApplicationAuthProviderUpdateInput>;
};

/** Input for updating non-secret social provider settings. */
export type ApplicationAuthProviderUpdateInput = {
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  provider: ApplicationAuthProviderName;
  scopes?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

/** Input for safely validating a social provider configuration. */
export type ApplicationAuthProviderValidateInput = {
  provider: ApplicationAuthProviderName;
};

/** Result status of a safe provider configuration validation. */
export enum ApplicationAuthProviderValidationStatus {
  Invalid = "INVALID",
  Unavailable = "UNAVAILABLE",
  Valid = "VALID",
}

/** Input for enabling or disabling an application realm. */
export type ApplicationAuthRealmEnabledSetInput = {
  enabled: Scalars["Boolean"]["input"];
};

/** Input for updating application authentication policy and presentation. */
export type ApplicationAuthUpdateInput = {
  accessTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  branding?: InputMaybe<ApplicationAuthBrandingInput>;
  defaultLocale?: InputMaybe<LocaleCode>;
  emailDelivery?: InputMaybe<ApplicationAuthEmailDeliveryInput>;
  emailVerificationRequired?: InputMaybe<Scalars["Boolean"]["input"]>;
  idTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  refreshTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  registrationMode?: InputMaybe<ApplicationRegistrationMode>;
  sessionTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  trustedOrigins?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

/** Consent policy supported by the current protocol version. */
export enum ApplicationConsentMode {
  /** Authorization requires explicit user consent when consent is applicable. */
  Explicit = "EXPLICIT",
}

/** Input for creating an application. */
export type ApplicationCreateInput = {
  /** Optional application description. */
  description?: InputMaybe<Scalars["String"]["input"]>;
  /** Human-readable application name. */
  displayName: Scalars["String"]["input"];
  /** URL-friendly application name. */
  name: Scalars["String"]["input"];
  /** Organization that will own the application. */
  organizationId: Scalars["ID"]["input"];
};

export type ApplicationFieldsInput = {
  /** New application description. */
  description?: InputMaybe<Scalars["String"]["input"]>;
  /** New human-readable application name. */
  displayName?: InputMaybe<Scalars["String"]["input"]>;
  /** New URL-friendly application name. */
  name?: InputMaybe<Scalars["String"]["input"]>;
};

export enum ApplicationLifecycleAction {
  Archive = "ARCHIVE",
}

export type ApplicationLifecycleOperationInput = {
  action: ApplicationLifecycleAction;
};

/** Lifecycle status of an application realm. */
export enum ApplicationLifecycleStatus {
  /** The application is active. */
  Active = "ACTIVE",
  /** The application is archived and cannot be used for new authentication. */
  Archived = "ARCHIVED",
}

/** Input for creating an OAuth client with fixed protocol policy. */
export type ApplicationOAuthClientCreateInput = {
  clientType: ApplicationOAuthClientType;
  enableEndSession?: InputMaybe<Scalars["Boolean"]["input"]>;
  environment: ApplicationOAuthClientEnvironment;
  name: Scalars["String"]["input"];
  postLogoutRedirectUris?: InputMaybe<Array<Scalars["String"]["input"]>>;
  redirectUris: Array<Scalars["String"]["input"]>;
  skipConsent?: InputMaybe<Scalars["Boolean"]["input"]>;
};

/** Input for enabling or disabling an OAuth client. */
export type ApplicationOAuthClientEnabledSetInput = {
  enabled: Scalars["Boolean"]["input"];
};

/** Environment used to enforce redirect URI policy. */
export enum ApplicationOAuthClientEnvironment {
  Development = "DEVELOPMENT",
  Production = "PRODUCTION",
}

export enum ApplicationOAuthClientOperationAction {
  Archive = "ARCHIVE",
  Create = "CREATE",
  RotateSecret = "ROTATE_SECRET",
  SetEnabled = "SET_ENABLED",
  SetSkipConsent = "SET_SKIP_CONSENT",
  Update = "UPDATE",
}

export type ApplicationOAuthClientOperationInput = {
  action: ApplicationOAuthClientOperationAction;
  clientId?: InputMaybe<Scalars["String"]["input"]>;
  create?: InputMaybe<ApplicationOAuthClientCreateInput>;
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  skipConsent?: InputMaybe<Scalars["Boolean"]["input"]>;
  update?: InputMaybe<ApplicationOAuthClientUpdateInput>;
};

/** Ordering configuration for application OAuth clients. */
export type ApplicationOAuthClientOrderByInput = {
  direction: SortDirection;
  field: ApplicationOAuthClientOrderField;
};

/** Fields available for ordering application OAuth clients. */
export enum ApplicationOAuthClientOrderField {
  CreatedAt = "CREATED_AT",
  Name = "NAME",
  UpdatedAt = "UPDATED_AT",
}

/** Input for changing first-party consent bypass policy. */
export type ApplicationOAuthClientSkipConsentSetInput = {
  skipConsent: Scalars["Boolean"]["input"];
};

/** OAuth client confidentiality classification. */
export enum ApplicationOAuthClientType {
  Confidential = "CONFIDENTIAL",
  Public = "PUBLIC",
}

/** Input for updating mutable OAuth client metadata. */
export type ApplicationOAuthClientUpdateInput = {
  enableEndSession?: InputMaybe<Scalars["Boolean"]["input"]>;
  environment?: InputMaybe<ApplicationOAuthClientEnvironment>;
  name?: InputMaybe<Scalars["String"]["input"]>;
  postLogoutRedirectUris?: InputMaybe<Array<Scalars["String"]["input"]>>;
  redirectUris?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

/** Filter conditions for application OAuth clients. */
export type ApplicationOAuthClientWhereInput = {
  archived?: InputMaybe<Scalars["Boolean"]["input"]>;
  clientType?: InputMaybe<Array<ApplicationOAuthClientType>>;
  disabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  environment?: InputMaybe<Array<ApplicationOAuthClientEnvironment>>;
  search?: InputMaybe<Scalars["String"]["input"]>;
};

/** Token endpoint authentication method enforced by IAM. */
export enum ApplicationOAuthTokenEndpointAuthMethod {
  ClientSecretBasic = "CLIENT_SECRET_BASIC",
  None = "NONE",
}

export enum ApplicationOperationType {
  Authentication = "AUTHENTICATION",
  AuthenticationMethod = "AUTHENTICATION_METHOD",
  AuthenticationProvider = "AUTHENTICATION_PROVIDER",
  AuthenticationRealm = "AUTHENTICATION_REALM",
  Fields = "FIELDS",
  Lifecycle = "LIFECYCLE",
  OauthClient = "OAUTH_CLIENT",
  User = "USER",
}

/** Ordering configuration for applications. */
export type ApplicationOrderByInput = {
  /** Sort direction. */
  direction: SortDirection;
  /** Field to order by. */
  field: ApplicationOrderField;
};

/** Fields available for ordering applications. */
export enum ApplicationOrderField {
  CreatedAt = "CREATED_AT",
  DisplayName = "DISPLAY_NAME",
  Name = "NAME",
  UpdatedAt = "UPDATED_AT",
}

/** Registration policy for new application users. */
export enum ApplicationRegistrationMode {
  /** New user registration is disabled. */
  Disabled = "DISABLED",
  /** New users may register through enabled sign-up methods. */
  Open = "OPEN",
}

/** Input for updating application metadata. */
export type ApplicationUpdateInput = {
  authentication?: InputMaybe<ApplicationAuthUpdateInput>;
  authenticationMethods?: InputMaybe<Array<ApplicationAuthMethodUpdateInput>>;
  authenticationProviders?: InputMaybe<Array<ApplicationAuthProviderOperationInput>>;
  authenticationRealmEnabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  fields?: InputMaybe<ApplicationFieldsInput>;
  lifecycle?: InputMaybe<ApplicationLifecycleOperationInput>;
  oauthClients?: InputMaybe<Array<ApplicationOAuthClientOperationInput>>;
  users?: InputMaybe<Array<ApplicationUserOperationInput>>;
};

/** Input for unlinking a login account from an application user. */
export type ApplicationUserAccountUnlinkInput = {
  accountId: Scalars["ID"]["input"];
  userId: Scalars["ID"]["input"];
};

export enum ApplicationUserOperationAction {
  Block = "BLOCK",
  RevokeSessions = "REVOKE_SESSIONS",
  Unblock = "UNBLOCK",
  UnlinkAccount = "UNLINK_ACCOUNT",
}

export type ApplicationUserOperationInput = {
  accountId?: InputMaybe<Scalars["ID"]["input"]>;
  action: ApplicationUserOperationAction;
  userId: Scalars["ID"]["input"];
};

/** Ordering configuration for application users. */
export type ApplicationUserOrderByInput = {
  direction: SortDirection;
  field: ApplicationUserOrderField;
};

/** Fields available for ordering application users. */
export enum ApplicationUserOrderField {
  CreatedAt = "CREATED_AT",
  Email = "EMAIL",
  Name = "NAME",
  UpdatedAt = "UPDATED_AT",
}

/** Input for revoking every session of an application user. */
export type ApplicationUserSessionsRevokeAllInput = {
  userId: Scalars["ID"]["input"];
};

/** Administrative security status of an application user. */
export enum ApplicationUserStatus {
  Active = "ACTIVE",
  Blocked = "BLOCKED",
}

/** Input for blocking or unblocking an application user. */
export type ApplicationUserStatusSetInput = {
  userId: Scalars["ID"]["input"];
};

/** Filter conditions for application users. */
export type ApplicationUserWhereInput = {
  emailVerified?: InputMaybe<Scalars["Boolean"]["input"]>;
  search?: InputMaybe<Scalars["String"]["input"]>;
  status?: InputMaybe<Array<ApplicationUserStatus>>;
};

/** Filter conditions for applications. */
export type ApplicationWhereInput = {
  /** Search by application name or display name. */
  search?: InputMaybe<Scalars["String"]["input"]>;
  /** Limit results to the selected lifecycle statuses. */
  status?: InputMaybe<Array<ApplicationLifecycleStatus>>;
};

export enum AuditAction {
  Create = "CREATE",
  Delete = "DELETE",
  Update = "UPDATE",
}

export enum AuditActorType {
  Service = "SERVICE",
  System = "SYSTEM",
  User = "USER",
}

export enum AuditChangeKind {
  Add = "ADD",
  Move = "MOVE",
  Remove = "REMOVE",
  Set = "SET",
}

export type AuditCommentCreateInput = {
  entityId: Scalars["ID"]["input"];
  message: Scalars["String"]["input"];
};

export type AuditEntryWhereInput = {
  actions?: InputMaybe<Array<AuditAction>>;
  actorId?: InputMaybe<Scalars["ID"]["input"]>;
  aggregateId?: InputMaybe<Scalars["ID"]["input"]>;
  commands?: InputMaybe<Array<Scalars["String"]["input"]>>;
  occurredFrom?: InputMaybe<Scalars["DateTime"]["input"]>;
  occurredTo?: InputMaybe<Scalars["DateTime"]["input"]>;
  targetId?: InputMaybe<Scalars["ID"]["input"]>;
};

export enum AuditOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Link = "LINK",
  Move = "MOVE",
  Unlink = "UNLINK",
  Update = "UPDATE",
}

export enum AuditValueState {
  Masked = "MASKED",
  Omitted = "OMITTED",
  Visible = "VISIBLE",
}

/** Input for authorize check. */
export type AuthorizeInput = {
  /** Action to check. */
  action: Scalars["String"]["input"];
  /** Domain ("org" for organization, or "project:{uuid}"). */
  domain: Scalars["String"]["input"];
  /** Organization ID. */
  organizationId: Scalars["ID"]["input"];
  /** Resource to check. */
  resource: Scalars["String"]["input"];
};

/** Filter operators for Boolean fields */
export type BooleanFilter = {
  /** Equals */
  _eq?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["Boolean"]["input"]>;
};

/** Input for creating a bucket. */
export type BucketCreateInput = {
  /** S3 bucket name (must be unique). */
  bucketName: Scalars["String"]["input"];
  /** Custom endpoint URL (for S3-compatible storage). */
  endpointUrl?: InputMaybe<Scalars["String"]["input"]>;
  /** Priority for bucket selection (default: 0). */
  priority?: InputMaybe<Scalars["Int"]["input"]>;
  /** AWS region (default: us-east-1). */
  region?: InputMaybe<Scalars["String"]["input"]>;
  /** Bucket status (default: active). */
  status?: InputMaybe<Scalars["String"]["input"]>;
};

export type CdnConfigurationCreateInput = {
  baseUrl: Scalars["String"]["input"];
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  name: Scalars["String"]["input"];
  pathPrefix?: InputMaybe<Scalars["String"]["input"]>;
  provider: Scalars["String"]["input"];
  providerConfig?: InputMaybe<Scalars["JSON"]["input"]>;
  secretRef?: InputMaybe<Scalars["String"]["input"]>;
  signingMode?: InputMaybe<Scalars["String"]["input"]>;
  transformConfig?: InputMaybe<Scalars["JSON"]["input"]>;
  transformStrategy?: InputMaybe<Scalars["String"]["input"]>;
  urlTemplate?: InputMaybe<Scalars["String"]["input"]>;
};

export type CdnConfigurationFieldsInput = {
  baseUrl?: InputMaybe<Scalars["String"]["input"]>;
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  isDefault?: InputMaybe<Scalars["Boolean"]["input"]>;
  name?: InputMaybe<Scalars["String"]["input"]>;
  pathPrefix?: InputMaybe<Scalars["String"]["input"]>;
  provider?: InputMaybe<Scalars["String"]["input"]>;
  providerConfig?: InputMaybe<Scalars["JSON"]["input"]>;
  secretRef?: InputMaybe<Scalars["String"]["input"]>;
  signingMode?: InputMaybe<Scalars["String"]["input"]>;
  transformConfig?: InputMaybe<Scalars["JSON"]["input"]>;
  transformStrategy?: InputMaybe<Scalars["String"]["input"]>;
  urlTemplate?: InputMaybe<Scalars["String"]["input"]>;
};

export enum CdnConfigurationLifecycleAction {
  SetDefault = "SET_DEFAULT",
}

export type CdnConfigurationLifecycleOperationInput = {
  action: CdnConfigurationLifecycleAction;
};

export enum CdnConfigurationOperationType {
  Fields = "FIELDS",
  Lifecycle = "LIFECYCLE",
  RoutingRule = "ROUTING_RULE",
}

export type CdnConfigurationTestInput = {
  configuration: CdnConfigurationCreateInput;
  objectPath: Scalars["String"]["input"];
  transform?: InputMaybe<ImageTransformInput>;
};

export type CdnConfigurationUpdateInput = {
  fields?: InputMaybe<CdnConfigurationFieldsInput>;
  lifecycle?: InputMaybe<CdnConfigurationLifecycleOperationInput>;
  routingRules?: InputMaybe<Array<CdnRoutingRuleOperationInput>>;
};

export type CdnRoutingRuleCreateInput = {
  conditions?: InputMaybe<Scalars["JSON"]["input"]>;
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  name: Scalars["String"]["input"];
  priority?: InputMaybe<Scalars["Int"]["input"]>;
  transformOverrides?: InputMaybe<Scalars["JSON"]["input"]>;
};

export enum CdnRoutingRuleOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Update = "UPDATE",
}

export type CdnRoutingRuleOperationInput = {
  action: CdnRoutingRuleOperationAction;
  create?: InputMaybe<CdnRoutingRuleCreateInput>;
  routingRuleId?: InputMaybe<Scalars["ID"]["input"]>;
  update?: InputMaybe<CdnRoutingRuleUpdateInput>;
};

export type CdnRoutingRuleUpdateInput = {
  conditions?: InputMaybe<Scalars["JSON"]["input"]>;
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  name?: InputMaybe<Scalars["String"]["input"]>;
  priority?: InputMaybe<Scalars["Int"]["input"]>;
  transformOverrides?: InputMaybe<Scalars["JSON"]["input"]>;
};

/** Filter operators for DateTime fields */
export type DateTimeFilter = {
  /** Equals */
  _eq?: InputMaybe<Scalars["DateTime"]["input"]>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars["DateTime"]["input"]>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars["DateTime"]["input"]>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars["DateTime"]["input"]>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars["DateTime"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["DateTime"]["input"]>;
};

/** Ordering configuration for DbosApplication */
export type DbosApplicationOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosApplicationOrderField;
};

/** Fields available for sorting DbosApplication */
export enum DbosApplicationOrderField {
  /** Sort by createdAt */
  CreatedAt = "createdAt",
  /** Sort by enabled */
  Enabled = "enabled",
  /** Sort by environment */
  Environment = "environment",
  /** Sort by executorTimeoutSeconds */
  ExecutorTimeoutSeconds = "executorTimeoutSeconds",
  /** Sort by name */
  Name = "name",
  /** Sort by systemSchema */
  SystemSchema = "systemSchema",
  /** Sort by updatedAt */
  UpdatedAt = "updatedAt",
}

/** Filter conditions for DbosApplication */
export type DbosApplicationWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosApplicationWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosApplicationWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosApplicationWhereInput>>;
  /** Filter by createdAt */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by enabled */
  enabled?: InputMaybe<BooleanFilter>;
  /** Filter by environment */
  environment?: InputMaybe<StringFilter>;
  /** Filter by executorTimeoutSeconds */
  executorTimeoutSeconds?: InputMaybe<IntFilter>;
  /** Filter by name */
  name?: InputMaybe<StringFilter>;
  /** Filter by systemSchema */
  systemSchema?: InputMaybe<StringFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<DateTimeFilter>;
};

/** Ordering configuration for DbosExecutor */
export type DbosExecutorOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosExecutorOrderField;
};

/** Fields available for sorting DbosExecutor */
export enum DbosExecutorOrderField {
  /** Sort by applicationVersion */
  ApplicationVersion = "applicationVersion",
  /** Sort by disconnectedAt */
  DisconnectedAt = "disconnectedAt",
  /** Sort by executorId */
  ExecutorId = "executorId",
  /** Sort by instance */
  Instance = "instance",
  /** Sort by lastHeartbeatAt */
  LastHeartbeatAt = "lastHeartbeatAt",
  /** Sort by registeredAt */
  RegisteredAt = "registeredAt",
  /** Sort by retiredAt */
  RetiredAt = "retiredAt",
  /** Sort by runtime */
  Runtime = "runtime",
  /** Sort by state */
  State = "state",
}

export type DbosExecutorRecoverInput = {
  /**
   * Global ID of the exact executor incarnation to recover.
   *
   * The stable DBOS executor ID is resolved from that incarnation and is not accepted from input.
   */
  executorIncarnationId: Scalars["ID"]["input"];
  reason?: InputMaybe<Scalars["String"]["input"]>;
};

export enum DbosExecutorState {
  Connected = "CONNECTED",
  Dead = "DEAD",
  Disconnected = "DISCONNECTED",
  Retired = "RETIRED",
}

/** Filter conditions for DbosExecutor */
export type DbosExecutorWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosExecutorWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosExecutorWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosExecutorWhereInput>>;
  /** Filter by applicationVersion */
  applicationVersion?: InputMaybe<StringFilter>;
  /** Filter by disconnectedAt */
  disconnectedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by executorId */
  executorId?: InputMaybe<StringFilter>;
  /** Filter by instance */
  instance?: InputMaybe<StringFilter>;
  /** Filter by lastHeartbeatAt */
  lastHeartbeatAt?: InputMaybe<DateTimeFilter>;
  /** Filter by registeredAt */
  registeredAt?: InputMaybe<DateTimeFilter>;
  /** Filter by retiredAt */
  retiredAt?: InputMaybe<DateTimeFilter>;
  /** Filter by runtime */
  runtime?: InputMaybe<StringFilter>;
  /** Filter by state */
  state?: InputMaybe<StringFilter>;
};

export type DbosMetricsInput = {
  from: Scalars["DateTime"]["input"];
  metricClass: Scalars["String"]["input"];
  to: Scalars["DateTime"]["input"];
};

export type DbosScheduleWhereInput = {
  includeContext?: InputMaybe<Scalars["Boolean"]["input"]>;
  namePrefixes?: InputMaybe<Array<Scalars["String"]["input"]>>;
  statuses?: InputMaybe<Array<Scalars["String"]["input"]>>;
  workflowNames?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

export type DbosStepAggregateInput = {
  completedFrom?: InputMaybe<Scalars["DateTime"]["input"]>;
  completedTo?: InputMaybe<Scalars["DateTime"]["input"]>;
  functionNames?: InputMaybe<Array<Scalars["String"]["input"]>>;
  groupByFunctionName?: InputMaybe<Scalars["Boolean"]["input"]>;
  groupByStatus?: InputMaybe<Scalars["Boolean"]["input"]>;
  includeCount?: InputMaybe<Scalars["Boolean"]["input"]>;
  includeMaximumDurationMilliseconds?: InputMaybe<Scalars["Boolean"]["input"]>;
  statuses?: InputMaybe<Array<Scalars["String"]["input"]>>;
  timeBucketMilliseconds?: InputMaybe<Scalars["BigInt"]["input"]>;
  workflowIdPrefixes?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

export type DbosWorkflowAggregateInput = {
  groupByApplicationVersion?: InputMaybe<Scalars["Boolean"]["input"]>;
  groupByExecutorId?: InputMaybe<Scalars["Boolean"]["input"]>;
  groupByQueueName?: InputMaybe<Scalars["Boolean"]["input"]>;
  groupByStatus?: InputMaybe<Scalars["Boolean"]["input"]>;
  groupByWorkflowName?: InputMaybe<Scalars["Boolean"]["input"]>;
  includeCount?: InputMaybe<Scalars["Boolean"]["input"]>;
  includeEarliestCreatedAt?: InputMaybe<Scalars["Boolean"]["input"]>;
  includeMaximumQueueWaitMilliseconds?: InputMaybe<Scalars["Boolean"]["input"]>;
  includeMaximumTotalLatencyMilliseconds?: InputMaybe<Scalars["Boolean"]["input"]>;
  timeBucketMilliseconds?: InputMaybe<Scalars["BigInt"]["input"]>;
  where?: InputMaybe<DbosWorkflowWhereInput>;
};

export type DbosWorkflowCancelInput = {
  cancelChildren?: InputMaybe<Scalars["Boolean"]["input"]>;
  reason?: InputMaybe<Scalars["String"]["input"]>;
  workflowId: Scalars["ID"]["input"];
};

/** Ordering configuration for DbosWorkflowDefinition */
export type DbosWorkflowDefinitionOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosWorkflowDefinitionOrderField;
};

/** Fields available for sorting DbosWorkflowDefinition */
export enum DbosWorkflowDefinitionOrderField {
  /** Sort by applicationVersion */
  ApplicationVersion = "applicationVersion",
  /** Sort by queueName */
  QueueName = "queueName",
  /** Sort by service */
  Service = "service",
  /** Sort by workerGroup */
  WorkerGroup = "workerGroup",
  /** Sort by workflowClassName */
  WorkflowClassName = "workflowClassName",
  /** Sort by workflowName */
  WorkflowName = "workflowName",
}

/** Filter conditions for DbosWorkflowDefinition */
export type DbosWorkflowDefinitionWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosWorkflowDefinitionWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosWorkflowDefinitionWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosWorkflowDefinitionWhereInput>>;
  /** Filter by applicationVersion */
  applicationVersion?: InputMaybe<StringFilter>;
  /** Filter by queueName */
  queueName?: InputMaybe<StringFilter>;
  /** Filter by service */
  service?: InputMaybe<StringFilter>;
  /** Filter by workerGroup */
  workerGroup?: InputMaybe<StringFilter>;
  /** Filter by workflowClassName */
  workflowClassName?: InputMaybe<StringFilter>;
  /** Filter by workflowName */
  workflowName?: InputMaybe<StringFilter>;
};

export type DbosWorkflowForkInput = {
  applicationVersion?: InputMaybe<Scalars["String"]["input"]>;
  newWorkflowId?: InputMaybe<Scalars["String"]["input"]>;
  queueName?: InputMaybe<Scalars["String"]["input"]>;
  queuePartitionKey?: InputMaybe<Scalars["String"]["input"]>;
  reason?: InputMaybe<Scalars["String"]["input"]>;
  startStep: Scalars["Int"]["input"];
  workflowId: Scalars["ID"]["input"];
};

/** Ordering configuration for DbosWorkflow */
export type DbosWorkflowOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosWorkflowOrderField;
};

/** Fields available for sorting DbosWorkflow */
export enum DbosWorkflowOrderField {
  /** Sort by applicationVersion */
  ApplicationVersion = "applicationVersion",
  /** Sort by completedAt */
  CompletedAt = "completedAt",
  /** Sort by createdAt */
  CreatedAt = "createdAt",
  /** Sort by executorId */
  ExecutorId = "executorId",
  /** Sort by forkedFromWorkflowId */
  ForkedFromWorkflowId = "forkedFromWorkflowId",
  /** Sort by parentWorkflowId */
  ParentWorkflowId = "parentWorkflowId",
  /** Sort by queueName */
  QueueName = "queueName",
  /** Sort by recoveryAttempts */
  RecoveryAttempts = "recoveryAttempts",
  /** Sort by service */
  Service = "service",
  /** Sort by sourceUpdatedAt */
  SourceUpdatedAt = "sourceUpdatedAt",
  /** Sort by status */
  Status = "status",
  /** Sort by workflowClassName */
  WorkflowClassName = "workflowClassName",
  /** Sort by workflowId */
  WorkflowId = "workflowId",
  /** Sort by workflowName */
  WorkflowName = "workflowName",
}

export type DbosWorkflowResumeInput = {
  queueName?: InputMaybe<Scalars["String"]["input"]>;
  reason?: InputMaybe<Scalars["String"]["input"]>;
  workflowId: Scalars["ID"]["input"];
};

/** Filter conditions for DbosWorkflow */
export type DbosWorkflowWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosWorkflowWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosWorkflowWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosWorkflowWhereInput>>;
  /** Filter by applicationVersion */
  applicationVersion?: InputMaybe<StringFilter>;
  /** Filter by completedAt */
  completedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by createdAt */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by executorId */
  executorId?: InputMaybe<StringFilter>;
  /** Filter by forkedFromWorkflowId */
  forkedFromWorkflowId?: InputMaybe<StringFilter>;
  /** Filter by parentWorkflowId */
  parentWorkflowId?: InputMaybe<StringFilter>;
  /** Filter by queueName */
  queueName?: InputMaybe<StringFilter>;
  /** Filter by recoveryAttempts */
  recoveryAttempts?: InputMaybe<IntFilter>;
  /** Filter by service */
  service?: InputMaybe<StringFilter>;
  /** Filter by sourceUpdatedAt */
  sourceUpdatedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by status */
  status?: InputMaybe<StringFilter>;
  /** Filter by workflowClassName */
  workflowClassName?: InputMaybe<StringFilter>;
  /** Filter by workflowId */
  workflowId?: InputMaybe<StringFilter>;
  /** Filter by workflowName */
  workflowName?: InputMaybe<StringFilter>;
};

/**
 * Input for creating an external media file (YouTube, Vimeo, etc).
 * Project context is determined from x-project-name header.
 */
export type FileCreateExternalInput = {
  /** Alt text for accessibility. */
  altText?: InputMaybe<Scalars["String"]["input"]>;
  /** Duration in milliseconds. */
  durationMs?: InputMaybe<Scalars["Int"]["input"]>;
  /** External ID (YouTube video ID, Vimeo ID, etc). */
  externalId: Scalars["String"]["input"];
  /** Image height in pixels. */
  height?: InputMaybe<Scalars["Int"]["input"]>;
  /** Title/name of the media. */
  originalName?: InputMaybe<Scalars["String"]["input"]>;
  /** Provider type. */
  provider: FileProvider;
  /** Provider-specific metadata. */
  providerMeta?: InputMaybe<Scalars["JSON"]["input"]>;
  /** Thumbnail URL. */
  thumbnailUrl?: InputMaybe<Scalars["String"]["input"]>;
  /** Public URL to access the media. */
  url: Scalars["String"]["input"];
  /** Image width in pixels. */
  width?: InputMaybe<Scalars["Int"]["input"]>;
};

export type FileFieldsUpdateInput = {
  /** Alt text for accessibility. */
  altText?: InputMaybe<Scalars["String"]["input"]>;
  mediaType?: InputMaybe<MediaType>;
  /** Additional metadata. */
  meta?: InputMaybe<Scalars["JSON"]["input"]>;
  /** Original name. */
  originalName?: InputMaybe<Scalars["String"]["input"]>;
  previewFileId?: InputMaybe<Scalars["ID"]["input"]>;
  processingError?: InputMaybe<Scalars["String"]["input"]>;
  processingStatus?: InputMaybe<MediaProcessingStatus>;
  thumbhash?: InputMaybe<Scalars["String"]["input"]>;
};

export enum FileLifecycleAction {
  ClearError = "CLEAR_ERROR",
  Restore = "RESTORE",
}

export type FileLifecycleOperationInput = {
  action: FileLifecycleAction;
};

export enum FileOperationType {
  Fields = "FIELDS",
  Lifecycle = "LIFECYCLE",
  Source = "SOURCE",
}

/** Ordering configuration for File */
export type FileOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: FileOrderField;
};

/** Fields available for sorting File */
export enum FileOrderField {
  /** Sort by altText */
  AltText = "altText",
  /** Sort by assetGroupId */
  AssetGroupId = "assetGroupId",
  /** Sort by contentHash */
  ContentHash = "contentHash",
  /** Sort by createdAt */
  CreatedAt = "createdAt",
  /** Sort by durationMs */
  DurationMs = "durationMs",
  /** Sort by ext */
  Ext = "ext",
  /** Sort by height */
  Height = "height",
  /** Sort by id */
  Id = "id",
  /** Sort by idempotencyKey */
  IdempotencyKey = "idempotencyKey",
  /** Sort by isProcessed */
  IsProcessed = "isProcessed",
  /** Sort by mediaType */
  MediaType = "mediaType",
  /** Sort by meta */
  Meta = "meta",
  /** Sort by mimeType */
  MimeType = "mimeType",
  /** Sort by originalName */
  OriginalName = "originalName",
  /** Sort by previewFileId */
  PreviewFileId = "previewFileId",
  /** Sort by processedAt */
  ProcessedAt = "processedAt",
  /** Sort by processingError */
  ProcessingError = "processingError",
  /** Sort by processingStatus */
  ProcessingStatus = "processingStatus",
  /** Sort by provider */
  Provider = "provider",
  /** Sort by sizeBytes */
  SizeBytes = "sizeBytes",
  /** Sort by sourceUrl */
  SourceUrl = "sourceUrl",
  /** Sort by thumbhash */
  Thumbhash = "thumbhash",
  /** Sort by updatedAt */
  UpdatedAt = "updatedAt",
  /** Sort by url */
  Url = "url",
  /** Sort by width */
  Width = "width",
}

/** Provider type for files. */
export enum FileProvider {
  /** Local file storage */
  Local = "LOCAL",
  /** File stored in S3 */
  S3 = "S3",
  /** External URL */
  Url = "URL",
  /** Vimeo video */
  Vimeo = "VIMEO",
  /** YouTube video */
  Youtube = "YOUTUBE",
}

export enum FileStateScope {
  Active = "ACTIVE",
  All = "ALL",
  Deleted = "DELETED",
}

/** Input for updating a file. */
export type FileUpdateInput = {
  fields?: InputMaybe<FileFieldsUpdateInput>;
  lifecycle?: InputMaybe<FileLifecycleOperationInput>;
  sources?: InputMaybe<Array<MediaSourceOperationInput>>;
};

export type FileUploadFromUrlInput = {
  /** Request key for safe retries after a network failure. */
  requestKey: Scalars["String"]["input"];
  /** From 1 to 20 HTTP(S) image URLs. */
  urls: Array<Scalars["String"]["input"]>;
};

export enum FileUploadFromUrlItemStatus {
  Failed = "FAILED",
  Processing = "PROCESSING",
  Queued = "QUEUED",
  Succeeded = "SUCCEEDED",
}

export enum FileUploadFromUrlJobStatus {
  Completed = "COMPLETED",
  Queued = "QUEUED",
  Running = "RUNNING",
}

/** Binary file upload input. */
export type FileUploadInput = {
  /** Optional accessible alternative text. */
  altText?: InputMaybe<Scalars["String"]["input"]>;
  /** The binary file to upload. */
  file: Scalars["Upload"]["input"];
};

/** Ordering configuration for FileUsage */
export type FileUsageOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: FileUsageOrderField;
};

/** Fields available for sorting FileUsage */
export enum FileUsageOrderField {
  /** Sort by count */
  Count = "count",
}

/** Filter conditions for FileUsage */
export type FileUsageWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<FileUsageWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<FileUsageWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<FileUsageWhereInput>>;
  /** Filter by count */
  count?: InputMaybe<IntFilter>;
};

/** Filter conditions for File */
export type FileWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<FileWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<FileWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<FileWhereInput>>;
  /** Filter by altText */
  altText?: InputMaybe<StringFilter>;
  /** Filter by assetGroupId */
  assetGroupId?: InputMaybe<IdFilter>;
  /** Filter by contentHash */
  contentHash?: InputMaybe<StringFilter>;
  /** Filter by createdAt */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by durationMs */
  durationMs?: InputMaybe<IntFilter>;
  /** Filter by ext */
  ext?: InputMaybe<StringFilter>;
  /** Filter by height */
  height?: InputMaybe<IntFilter>;
  /** Filter by id */
  id?: InputMaybe<IdFilter>;
  /** Filter by idempotencyKey */
  idempotencyKey?: InputMaybe<StringFilter>;
  /** Filter by isProcessed */
  isProcessed?: InputMaybe<BooleanFilter>;
  /** Filter by mediaType */
  mediaType?: InputMaybe<StringFilter>;
  /** Filter by meta */
  meta?: InputMaybe<StringFilter>;
  /** Filter by mimeType */
  mimeType?: InputMaybe<StringFilter>;
  /** Filter by originalName */
  originalName?: InputMaybe<StringFilter>;
  /** Filter by previewFileId */
  previewFileId?: InputMaybe<IdFilter>;
  /** Filter by processedAt */
  processedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by processingError */
  processingError?: InputMaybe<StringFilter>;
  /** Filter by processingStatus */
  processingStatus?: InputMaybe<StringFilter>;
  /** Filter by provider */
  provider?: InputMaybe<StringFilter>;
  /** Filter by sizeBytes */
  sizeBytes?: InputMaybe<IntFilter>;
  /** Filter by sourceUrl */
  sourceUrl?: InputMaybe<StringFilter>;
  /** Filter by thumbhash */
  thumbhash?: InputMaybe<StringFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by url */
  url?: InputMaybe<StringFilter>;
  /** Filter by related usage */
  usage?: InputMaybe<FileUsageWhereInput>;
  /** Filter by width */
  width?: InputMaybe<IntFilter>;
};

/** Filter operators for Float fields */
export type FloatFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars["Float"]["input"]>>;
  /** Equals */
  _eq?: InputMaybe<Scalars["Float"]["input"]>;
  /** Greater than */
  _gt?: InputMaybe<Scalars["Float"]["input"]>;
  /** Greater than or equal */
  _gte?: InputMaybe<Scalars["Float"]["input"]>;
  /** In array */
  _in?: InputMaybe<Array<Scalars["Float"]["input"]>>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Less than */
  _lt?: InputMaybe<Scalars["Float"]["input"]>;
  /** Less than or equal */
  _lte?: InputMaybe<Scalars["Float"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["Float"]["input"]>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars["Float"]["input"]>>;
};

/** Filter operators for ID fields */
export type IdFilter = {
  /** Equals */
  _eq?: InputMaybe<Scalars["ID"]["input"]>;
  /** In array */
  _in?: InputMaybe<Array<Scalars["ID"]["input"]>>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["ID"]["input"]>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars["ID"]["input"]>>;
};

export enum ImageContentType {
  Avif = "AVIF",
  Jpg = "JPG",
  Png = "PNG",
  Webp = "WEBP",
}

/** How the image is resized to fit the requested box. */
export enum ImageFitMode {
  Contain = "CONTAIN",
  Cover = "COVER",
  Fill = "FILL",
  Inside = "INSIDE",
  Outside = "OUTSIDE",
}

/** Anchor used when the selected fit mode crops or pads the image. */
export enum ImageGravity {
  Auto = "AUTO",
  Bottom = "BOTTOM",
  BottomLeft = "BOTTOM_LEFT",
  BottomRight = "BOTTOM_RIGHT",
  Center = "CENTER",
  Left = "LEFT",
  Right = "RIGHT",
  Top = "TOP",
  TopLeft = "TOP_LEFT",
  TopRight = "TOP_RIGHT",
}

export type ImageTransformInput = {
  fit?: InputMaybe<ImageFitMode>;
  gravity?: InputMaybe<ImageGravity>;
  maxHeight?: InputMaybe<Scalars["Int"]["input"]>;
  maxWidth?: InputMaybe<Scalars["Int"]["input"]>;
  preferredContentType?: InputMaybe<ImageContentType>;
  /** Output quality, 1-100. Bounded by the selected CdnConfiguration's minQuality/maxQuality when configured. */
  quality?: InputMaybe<Scalars["Int"]["input"]>;
  scale?: InputMaybe<Scalars["Int"]["input"]>;
};

/** Filter operators for Int fields */
export type IntFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars["Int"]["input"]>>;
  /** Equals */
  _eq?: InputMaybe<Scalars["Int"]["input"]>;
  /** Greater than */
  _gt?: InputMaybe<Scalars["Int"]["input"]>;
  /** Greater than or equal */
  _gte?: InputMaybe<Scalars["Int"]["input"]>;
  /** In array */
  _in?: InputMaybe<Array<Scalars["Int"]["input"]>>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Less than */
  _lt?: InputMaybe<Scalars["Int"]["input"]>;
  /** Less than or equal */
  _lte?: InputMaybe<Scalars["Int"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["Int"]["input"]>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars["Int"]["input"]>>;
};

/** Language/Locale codes based on ISO 639-1 and BCP 47 */
export enum LocaleCode {
  /** Akan */
  Ak = "ak",
  /** Amharic */
  Am = "am",
  /** Arabic */
  Ar = "ar",
  /** Assamese */
  As = "as",
  /** Azerbaijani */
  Az = "az",
  /** Belarusian */
  Be = "be",
  /** Bulgarian */
  Bg = "bg",
  /** Bambara */
  Bm = "bm",
  /** Bangla */
  Bn = "bn",
  /** Tibetan */
  Bo = "bo",
  /** Breton */
  Br = "br",
  /** Bosnian */
  Bs = "bs",
  /** Catalan */
  Ca = "ca",
  /** Chechen */
  Ce = "ce",
  /** Central Kurdish */
  Ckb = "ckb",
  /** Czech */
  Cs = "cs",
  /** Welsh */
  Cy = "cy",
  /** Danish */
  Da = "da",
  /** German */
  De = "de",
  /** Dzongkha */
  Dz = "dz",
  /** Ewe */
  Ee = "ee",
  /** Greek */
  El = "el",
  /** English */
  En = "en",
  /** Esperanto */
  Eo = "eo",
  /** Spanish */
  Es = "es",
  /** Estonian */
  Et = "et",
  /** Basque */
  Eu = "eu",
  /** Persian */
  Fa = "fa",
  /** Fulah */
  Ff = "ff",
  /** Finnish */
  Fi = "fi",
  /** Filipino */
  Fil = "fil",
  /** Faroese */
  Fo = "fo",
  /** French */
  Fr = "fr",
  /** Western Frisian */
  Fy = "fy",
  /** Irish */
  Ga = "ga",
  /** Scottish Gaelic */
  Gd = "gd",
  /** Galician */
  Gl = "gl",
  /** Gujarati */
  Gu = "gu",
  /** Manx */
  Gv = "gv",
  /** Hausa */
  Ha = "ha",
  /** Hebrew */
  He = "he",
  /** Hindi */
  Hi = "hi",
  /** Croatian */
  Hr = "hr",
  /** Hungarian */
  Hu = "hu",
  /** Armenian */
  Hy = "hy",
  /** Interlingua */
  Ia = "ia",
  /** Indonesian */
  Id = "id",
  /** Igbo */
  Ig = "ig",
  /** Sichuan Yi */
  Ii = "ii",
  /** Icelandic */
  Is = "is",
  /** Italian */
  It = "it",
  /** Japanese */
  Ja = "ja",
  /** Javanese */
  Jv = "jv",
  /** Georgian */
  Ka = "ka",
  /** Kikuyu */
  Ki = "ki",
  /** Kazakh */
  Kk = "kk",
  /** Kalaallisut */
  Kl = "kl",
  /** Khmer */
  Km = "km",
  /** Kannada */
  Kn = "kn",
  /** Korean */
  Ko = "ko",
  /** Kashmiri */
  Ks = "ks",
  /** Kurdish */
  Ku = "ku",
  /** Cornish */
  Kw = "kw",
  /** Kyrgyz */
  Ky = "ky",
  /** Luxembourgish */
  Lb = "lb",
  /** Ganda */
  Lg = "lg",
  /** Lingala */
  Ln = "ln",
  /** Lao */
  Lo = "lo",
  /** Lithuanian */
  Lt = "lt",
  /** Luba-Katanga */
  Lu = "lu",
  /** Latvian */
  Lv = "lv",
  /** Malagasy */
  Mg = "mg",
  /** Māori */
  Mi = "mi",
  /** Macedonian */
  Mk = "mk",
  /** Malayalam */
  Ml = "ml",
  /** Mongolian */
  Mn = "mn",
  /** Marathi */
  Mr = "mr",
  /** Malay */
  Ms = "ms",
  /** Maltese */
  Mt = "mt",
  /** Burmese */
  My = "my",
  /** Norwegian Bokmål */
  Nb = "nb",
  /** North Ndebele */
  Nd = "nd",
  /** Nepali */
  Ne = "ne",
  /** Dutch */
  Nl = "nl",
  /** Norwegian Nynorsk */
  Nn = "nn",
  /** Norwegian */
  No = "no",
  /** Oromo */
  Om = "om",
  /** Odia */
  Or = "or",
  /** Ossetic */
  Os = "os",
  /** Punjabi */
  Pa = "pa",
  /** Polish */
  Pl = "pl",
  /** Pashto */
  Ps = "ps",
  /** Portuguese (Brazil) */
  PtBr = "pt_BR",
  /** Portuguese (Portugal) */
  PtPt = "pt_PT",
  /** Quechua */
  Qu = "qu",
  /** Romansh */
  Rm = "rm",
  /** Rundi */
  Rn = "rn",
  /** Romanian */
  Ro = "ro",
  /** Russian */
  Ru = "ru",
  /** Kinyarwanda */
  Rw = "rw",
  /** Sanskrit */
  Sa = "sa",
  /** Sardinian */
  Sc = "sc",
  /** Sindhi */
  Sd = "sd",
  /** Northern Sami */
  Se = "se",
  /** Sango */
  Sg = "sg",
  /** Sinhala */
  Si = "si",
  /** Slovak */
  Sk = "sk",
  /** Slovenian */
  Sl = "sl",
  /** Shona */
  Sn = "sn",
  /** Somali */
  So = "so",
  /** Albanian */
  Sq = "sq",
  /** Serbian */
  Sr = "sr",
  /** Sundanese */
  Su = "su",
  /** Swedish */
  Sv = "sv",
  /** Swahili */
  Sw = "sw",
  /** Tamil */
  Ta = "ta",
  /** Telugu */
  Te = "te",
  /** Tajik */
  Tg = "tg",
  /** Thai */
  Th = "th",
  /** Tigrinya */
  Ti = "ti",
  /** Turkmen */
  Tk = "tk",
  /** Tongan */
  To = "to",
  /** Turkish */
  Tr = "tr",
  /** Tatar */
  Tt = "tt",
  /** Uyghur */
  Ug = "ug",
  /** Ukrainian */
  Uk = "uk",
  /** Urdu */
  Ur = "ur",
  /** Uzbek */
  Uz = "uz",
  /** Vietnamese */
  Vi = "vi",
  /** Wolof */
  Wo = "wo",
  /** Xhosa */
  Xh = "xh",
  /** Yiddish */
  Yi = "yi",
  /** Yoruba */
  Yo = "yo",
  /** Chinese (Simplified) */
  ZhCn = "zh_CN",
  /** Chinese (Traditional) */
  ZhTw = "zh_TW",
  /** Zulu */
  Zu = "zu",
}

export enum MediaProcessingStatus {
  Failed = "FAILED",
  Pending = "PENDING",
  Processing = "PROCESSING",
  Ready = "READY",
}

export enum MediaSourceOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Update = "UPDATE",
}

export type MediaSourceOperationInput = {
  action: MediaSourceOperationAction;
  sourceFileId: Scalars["ID"]["input"];
  values?: InputMaybe<MediaSourceValuesInput>;
};

export type MediaSourceValuesInput = {
  format?: InputMaybe<Scalars["String"]["input"]>;
  kind?: InputMaybe<Scalars["String"]["input"]>;
  sortOrder?: InputMaybe<Scalars["Int"]["input"]>;
};

export enum MediaType {
  ExternalVideo = "EXTERNAL_VIDEO",
  GenericFile = "GENERIC_FILE",
  Image = "IMAGE",
  Model_3D = "MODEL_3D",
  Video = "VIDEO",
}

/** Input for removing member's access. */
export type MemberAccessRemoveInput = {
  /** Domain to remove access from. */
  domain: Scalars["String"]["input"];
  /** User ID. */
  userId: Scalars["ID"]["input"];
};

/** Input for inviting a member to organization. */
export type MemberInviteInput = {
  /** Email address of the user to invite. */
  email: Scalars["Email"]["input"];
  /** Role assignments (at least one required). */
  roles: Array<RoleAssignment>;
};

/** Input for removing a member from organization. */
export type MemberRemoveInput = {
  /** User ID of the member to remove. */
  userId: Scalars["ID"]["input"];
};

/** Input for changing member's role. */
export type MemberRoleChangeInput = {
  /** Domain ("org" for organization, or "project:{uuid}"). */
  domain: Scalars["String"]["input"];
  /** New role name. */
  role: Scalars["String"]["input"];
  /** User ID. */
  userId: Scalars["ID"]["input"];
};

export enum NotificationAudience {
  Staff = "STAFF",
  User = "USER",
}

export enum NotificationChannel {
  Email = "EMAIL",
  Sms = "SMS",
}

export type NotificationChannelOperationInput = {
  values: NotificationChannelSettingInput;
};

export type NotificationChannelSettingInput = {
  channel: NotificationChannel;
  enabled: Scalars["Boolean"]["input"];
  key: Scalars["String"]["input"];
  replyTo?: InputMaybe<Scalars["String"]["input"]>;
  senderEmail?: InputMaybe<Scalars["String"]["input"]>;
  senderName?: InputMaybe<Scalars["String"]["input"]>;
};

export enum NotificationConfigurationOperationType {
  Channel = "CHANNEL",
  Definition = "DEFINITION",
  StaffRecipient = "STAFF_RECIPIENT",
  Template = "TEMPLATE",
}

export type NotificationConfigurationUpdateInput = {
  channels?: InputMaybe<Array<NotificationChannelOperationInput>>;
  definitions?: InputMaybe<Array<NotificationDefinitionOperationInput>>;
  staffRecipients?: InputMaybe<Array<StaffNotificationRecipientOperationInput>>;
  templates?: InputMaybe<Array<NotificationTemplateOperationInput>>;
};

export type NotificationDefinitionOperationInput = {
  enabled: Scalars["Boolean"]["input"];
  key: Scalars["String"]["input"];
};

export type NotificationDefinitionSetEnabledInput = {
  enabled: Scalars["Boolean"]["input"];
  key: Scalars["String"]["input"];
};

export type NotificationPreviewInput = {
  bodyTemplate?: InputMaybe<Scalars["String"]["input"]>;
  channel: NotificationChannel;
  key: Scalars["String"]["input"];
  locale?: InputMaybe<LocaleCode>;
  plainTextTemplate?: InputMaybe<Scalars["String"]["input"]>;
  subjectTemplate?: InputMaybe<Scalars["String"]["input"]>;
};

export type NotificationTemplateOperationInput = {
  values: NotificationTemplateUpdateInput;
};

export type NotificationTemplateUpdateInput = {
  bodyTemplate: Scalars["String"]["input"];
  channel: NotificationChannel;
  key: Scalars["String"]["input"];
  locale: LocaleCode;
  plainTextTemplate?: InputMaybe<Scalars["String"]["input"]>;
  subjectTemplate?: InputMaybe<Scalars["String"]["input"]>;
};

export type NotificationTestMessageInput = {
  channel: NotificationChannel;
  email?: InputMaybe<Scalars["String"]["input"]>;
  key: Scalars["String"]["input"];
  locale?: InputMaybe<LocaleCode>;
  name?: InputMaybe<Scalars["String"]["input"]>;
  phone?: InputMaybe<Scalars["String"]["input"]>;
  recipientId?: InputMaybe<Scalars["ID"]["input"]>;
  userId?: InputMaybe<Scalars["ID"]["input"]>;
};

/** Input for creating an organization. */
export type OrganizationCreateInput = {
  /** Display name. */
  displayName: Scalars["String"]["input"];
  /** URL-friendly unique identifier. */
  name: Scalars["String"]["input"];
};

export type OrganizationFieldsInput = {
  /** New display name. */
  displayName?: InputMaybe<Scalars["String"]["input"]>;
  /** Media file ID for the logo. Pass null to remove logo. */
  logoId?: InputMaybe<Scalars["ID"]["input"]>;
  /** New name (URL-friendly identifier). */
  name?: InputMaybe<Scalars["String"]["input"]>;
};

export enum OrganizationMemberOperationAction {
  ChangeRole = "CHANGE_ROLE",
  Invite = "INVITE",
  Remove = "REMOVE",
  RemoveAccess = "REMOVE_ACCESS",
}

export type OrganizationMemberOperationInput = {
  action: OrganizationMemberOperationAction;
  changeRole?: InputMaybe<MemberRoleChangeInput>;
  invite?: InputMaybe<MemberInviteInput>;
  remove?: InputMaybe<MemberRemoveInput>;
  removeAccess?: InputMaybe<MemberAccessRemoveInput>;
};

export enum OrganizationOperationType {
  Fields = "FIELDS",
  Member = "MEMBER",
  Ownership = "OWNERSHIP",
}

/** Ordering configuration for Organization. */
export type OrganizationOrderByInput = {
  /** Sort direction. */
  direction: SortDirection;
  /** Field to order by. */
  field: OrganizationOrderField;
};

/** Fields available for sorting Organization. */
export enum OrganizationOrderField {
  /** Sort by createdAt */
  CreatedAt = "createdAt",
  /** Sort by displayName */
  DisplayName = "displayName",
  /** Sort by name */
  Name = "name",
  /** Sort by updatedAt */
  UpdatedAt = "updatedAt",
}

export type OrganizationOwnershipOperationInput = {
  newOwnerId: Scalars["ID"]["input"];
};

/** Input for updating organization. */
export type OrganizationUpdateInput = {
  fields?: InputMaybe<OrganizationFieldsInput>;
  members?: InputMaybe<Array<OrganizationMemberOperationInput>>;
  ownership?: InputMaybe<OrganizationOwnershipOperationInput>;
};

/** Filter conditions for Organization. */
export type OrganizationWhereInput = {
  /** Matches resources that satisfy every supplied condition. */
  _and?: InputMaybe<Array<OrganizationWhereInput>>;
  /** Matches resources that do not satisfy the supplied condition. */
  _not?: InputMaybe<OrganizationWhereInput>;
  /** Matches resources that satisfy at least one supplied condition. */
  _or?: InputMaybe<Array<OrganizationWhereInput>>;
  /** Filter by createdAt. */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by displayName. */
  displayName?: InputMaybe<StringFilter>;
  /** Filter by id. */
  id?: InputMaybe<IdFilter>;
  /** Filter by name. */
  name?: InputMaybe<StringFilter>;
  /** Filter by updatedAt. */
  updatedAt?: InputMaybe<DateTimeFilter>;
};

/** Input for transferring organization ownership. */
export type OwnershipTransferInput = {
  /** User ID of the new owner. Must be an admin of the organization. */
  newOwnerId: Scalars["ID"]["input"];
};

export type ProjectAddressUpdateInput = {
  addressLine1?: InputMaybe<Scalars["String"]["input"]>;
  addressLine2?: InputMaybe<Scalars["String"]["input"]>;
  administrativeArea?: InputMaybe<Scalars["String"]["input"]>;
  city?: InputMaybe<Scalars["String"]["input"]>;
  companyName?: InputMaybe<Scalars["String"]["input"]>;
  countryCode: Scalars["String"]["input"];
  postalCode?: InputMaybe<Scalars["String"]["input"]>;
};

export type ProjectBrandUpdateInput = {
  coverImageId?: InputMaybe<Scalars["ID"]["input"]>;
  defaultLogoId?: InputMaybe<Scalars["ID"]["input"]>;
  primaryColor: Scalars["String"]["input"];
  secondaryColor: Scalars["String"]["input"];
  shortDescription?: InputMaybe<Scalars["String"]["input"]>;
  slogan?: InputMaybe<Scalars["String"]["input"]>;
  socialLinks: Array<ProjectSocialLinkInput>;
  squareLogoId?: InputMaybe<Scalars["ID"]["input"]>;
};

export type ProjectContactDetailsUpdateInput = {
  email?: InputMaybe<Scalars["Email"]["input"]>;
  name: Scalars["String"]["input"];
  phoneNumbers: Array<Scalars["String"]["input"]>;
  slug: Scalars["String"]["input"];
};

/** Input for creating a new project. */
export type ProjectCreateInput = {
  /** Display name of the project. */
  displayName: Scalars["String"]["input"];
  /** Contact email address. */
  email?: InputMaybe<Scalars["Email"]["input"]>;
  /** Initial list of locale codes to enable. */
  locales: Array<LocaleCode>;
  /** URL-friendly unique identifier. */
  name: Scalars["String"]["input"];
  /** ID of the organization where the project will be created. */
  organizationId: Scalars["ID"]["input"];
  /** Initial status of the project. */
  status?: InputMaybe<ProjectStatus>;
  /** IANA timezone identifier. */
  timezone?: InputMaybe<Scalars["String"]["input"]>;
};

export type ProjectDefaultsUpdateInput = {
  timezone: Scalars["String"]["input"];
};

export enum ProjectLocaleOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  SetActive = "SET_ACTIVE",
  SetDefault = "SET_DEFAULT",
}

/**
 * Operation on a locale owned by the project. The order of items in this list is
 * preserved by projectUpdate.
 */
export type ProjectLocaleOperationInput = {
  action: ProjectLocaleOperationAction;
  code: LocaleCode;
  /** Required for CREATE and SET_ACTIVE; ignored by DELETE and SET_DEFAULT. */
  isActive?: InputMaybe<Scalars["Boolean"]["input"]>;
};

export type ProjectSocialLinkInput = {
  platform: Scalars["String"]["input"];
  url: Scalars["String"]["input"];
};

/** Status of a project. */
export enum ProjectStatus {
  /** Project is active and operational */
  Active = "ACTIVE",
  /** Project is inactive and not processing requests */
  Inactive = "INACTIVE",
}

/** Independent sections accepted by the unified project update mutation. */
export type ProjectUpdateInput = {
  address?: InputMaybe<ProjectAddressUpdateInput>;
  brand?: InputMaybe<ProjectBrandUpdateInput>;
  contactDetails?: InputMaybe<ProjectContactDetailsUpdateInput>;
  defaults?: InputMaybe<ProjectDefaultsUpdateInput>;
  locales?: InputMaybe<Array<ProjectLocaleOperationInput>>;
};

export enum ProjectUpdateOperationType {
  AddressUpdate = "ADDRESS_UPDATE",
  BrandUpdate = "BRAND_UPDATE",
  ContactDetailsUpdate = "CONTACT_DETAILS_UPDATE",
  DefaultsUpdate = "DEFAULTS_UPDATE",
  Locale = "LOCALE",
}

/** How an IAM resource lifecycle is managed. */
export enum ResourceManagementMode {
  /** The resource is managed by the organization. */
  Organization = "ORGANIZATION",
  /** The resource is managed by a linked service owner. */
  Service = "SERVICE",
}

/** Role assignment - assigns role to user in specific domain. */
export type RoleAssignment = {
  /** Domain ID ("org" for organization, or "project:{uuid}"). */
  domain: Scalars["String"]["input"];
  /** Role name. */
  role: Scalars["String"]["input"];
};

/** Input for creating a role. */
export type RoleCreateInput = {
  /** Description. */
  description?: InputMaybe<Scalars["String"]["input"]>;
  /** Display name. */
  displayName: Scalars["String"]["input"];
  /**
   * Domain scope for role.
   * - "org" = organization-level role
   * - "project:{uuid}" = project-specific role
   */
  domain: Scalars["String"]["input"];
  /** Unique role name (slug). */
  name: Scalars["String"]["input"];
  /** Organization ID where the role will be created. */
  organizationId: Scalars["ID"]["input"];
  /** Role permissions. */
  permissions: Array<RolePermissionInput>;
};

export enum RoleOperationType {
  Fields = "FIELDS",
  Permissions = "PERMISSIONS",
}

/** Input for role permission. */
export type RolePermissionInput = {
  /** Action level (read, write, admin). Higher levels include lower ones. */
  action: Action;
  /** Resource (e.g.: org.profile, project.members). */
  resource: Scalars["String"]["input"];
};

/** Input for updating a role. */
export type RoleUpdateInput = {
  /** New description. */
  description?: InputMaybe<Scalars["String"]["input"]>;
  /** New display name. */
  displayName?: InputMaybe<Scalars["String"]["input"]>;
  /** New permissions (completely replaces existing). */
  permissions?: InputMaybe<Array<RolePermissionInput>>;
};

/** Input for revoking a specific session. */
export type SessionRevokeInput = {
  /** The ID of the session to revoke. */
  sessionId: Scalars["ID"]["input"];
};

export type SmtpConfigurationCreateInput = {
  displayName: Scalars["String"]["input"];
  host: Scalars["String"]["input"];
  password?: InputMaybe<Scalars["String"]["input"]>;
  port: Scalars["Int"]["input"];
  provider: SmtpConfigurationProvider;
  security: SmtpConfigurationSecurity;
  username?: InputMaybe<Scalars["String"]["input"]>;
};

export type SmtpConfigurationFieldsInput = {
  displayName?: InputMaybe<Scalars["String"]["input"]>;
  host?: InputMaybe<Scalars["String"]["input"]>;
  /**
   * Omit to retain the current password or provide a value to replace it.
   * Clear the username to remove credentials from the connection.
   */
  password?: InputMaybe<Scalars["String"]["input"]>;
  port?: InputMaybe<Scalars["Int"]["input"]>;
  provider?: InputMaybe<SmtpConfigurationProvider>;
  security?: InputMaybe<SmtpConfigurationSecurity>;
  username?: InputMaybe<Scalars["String"]["input"]>;
};

export enum SmtpConfigurationLifecycleAction {
  Activate = "ACTIVATE",
}

export type SmtpConfigurationLifecycleOperationInput = {
  action: SmtpConfigurationLifecycleAction;
};

export enum SmtpConfigurationOperationType {
  Fields = "FIELDS",
  Lifecycle = "LIFECYCLE",
}

export enum SmtpConfigurationProvider {
  Custom = "CUSTOM",
  GoogleWorkspace = "GOOGLE_WORKSPACE",
  MailchimpTransactional = "MAILCHIMP_TRANSACTIONAL",
  Sendgrid = "SENDGRID",
}

export enum SmtpConfigurationSecurity {
  None = "NONE",
  Starttls = "STARTTLS",
  Tls = "TLS",
}

export enum SmtpConfigurationStatus {
  Active = "ACTIVE",
  Disconnected = "DISCONNECTED",
  Inactive = "INACTIVE",
}

export type SmtpConfigurationUpdateInput = {
  fields?: InputMaybe<SmtpConfigurationFieldsInput>;
  lifecycle?: InputMaybe<SmtpConfigurationLifecycleOperationInput>;
};

/** Sort direction */
export enum SortDirection {
  Asc = "asc",
  Desc = "desc",
}

export type StaffNotificationRecipientInput = {
  email: Scalars["String"]["input"];
  enabled: Scalars["Boolean"]["input"];
  eventKeys: Array<Scalars["String"]["input"]>;
  locale: LocaleCode;
  name: Scalars["String"]["input"];
  timezone: Scalars["String"]["input"];
  userId?: InputMaybe<Scalars["ID"]["input"]>;
};

export enum StaffNotificationRecipientOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Update = "UPDATE",
}

export type StaffNotificationRecipientOperationInput = {
  action: StaffNotificationRecipientOperationAction;
  recipientId?: InputMaybe<Scalars["ID"]["input"]>;
  values?: InputMaybe<StaffNotificationRecipientInput>;
};

export type StaffRecipientDeleteInput = {
  id: Scalars["ID"]["input"];
};

/** Filter operators for String fields */
export type StringFilter = {
  /** Contains substring (case-sensitive) */
  _contains?: InputMaybe<Scalars["String"]["input"]>;
  /** Contains substring (case-insensitive) */
  _containsi?: InputMaybe<Scalars["String"]["input"]>;
  /** Equals */
  _eq?: InputMaybe<Scalars["String"]["input"]>;
  /** In array */
  _in?: InputMaybe<Array<Scalars["String"]["input"]>>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["String"]["input"]>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars["String"]["input"]>>;
  /** Starts with (case-sensitive) */
  _startsWith?: InputMaybe<Scalars["String"]["input"]>;
  /** Starts with (case-insensitive) */
  _startsWithi?: InputMaybe<Scalars["String"]["input"]>;
};

export enum UserOperationType {
  Email = "EMAIL",
  Password = "PASSWORD",
  Profile = "PROFILE",
  Session = "SESSION",
}

export enum UserSessionOperationAction {
  Revoke = "REVOKE",
  RevokeAll = "REVOKE_ALL",
}

export type UserSessionOperationInput = {
  action: UserSessionOperationAction;
  sessionId?: InputMaybe<Scalars["ID"]["input"]>;
};

/** Input for admin user authentication. */
export type UserSignInInput = {
  /** Email address. */
  email: Scalars["Email"]["input"];
  /** Password. */
  password: Scalars["String"]["input"];
};

/** Input for admin user sign out. */
export type UserSignOutInput = {
  /** Sign out from all sessions. */
  allSessions?: InputMaybe<Scalars["Boolean"]["input"]>;
};

/** Input for admin user sign up. */
export type UserSignUpInput = {
  /** Email address. */
  email: Scalars["Email"]["input"];
  /** Password. */
  password: Scalars["String"]["input"];
};

/** Input for refreshing admin user access token. */
export type UserTokenRefreshInput = {
  /** Refresh token to use for obtaining new access token. */
  refreshToken: Scalars["String"]["input"];
};

/** Input for updating user email. */
export type UserUpdateEmailInput = {
  /** Current password, required to change the platform login email. */
  currentPassword: Scalars["String"]["input"];
  /** New email address. */
  newEmail: Scalars["Email"]["input"];
};

export type UserUpdateInput = {
  email?: InputMaybe<UserUpdateEmailInput>;
  password?: InputMaybe<UserUpdatePasswordInput>;
  profile?: InputMaybe<UserUpdateProfileInput>;
  sessions?: InputMaybe<Array<UserSessionOperationInput>>;
};

/** Input for updating user password. */
export type UserUpdatePasswordInput = {
  /** Current password. */
  currentPassword: Scalars["String"]["input"];
  /** New password. */
  newPassword: Scalars["String"]["input"];
};

/** Input for updating user profile. */
export type UserUpdateProfileInput = {
  /** Media file ID for the avatar. Pass null to remove avatar. */
  avatarId?: InputMaybe<Scalars["ID"]["input"]>;
  /** User's first name. */
  firstName?: InputMaybe<Scalars["String"]["input"]>;
  /** User's last name. */
  lastName?: InputMaybe<Scalars["String"]["input"]>;
  /** User's locale/language preference. */
  locale?: InputMaybe<LocaleCode>;
};

export enum Join__Graph {
  AppsAdmin = "APPS_ADMIN",
  AppsZaytraSmtpAdmin = "APPS_ZAYTRA_SMTP_ADMIN",
  AuditAdmin = "AUDIT_ADMIN",
  IamAdmin = "IAM_ADMIN",
  MediaAdmin = "MEDIA_ADMIN",
  NotificationsAdmin = "NOTIFICATIONS_ADMIN",
  ProjectAdmin = "PROJECT_ADMIN",
  WorkflowControlAdmin = "WORKFLOW_CONTROL_ADMIN",
}

export enum Link__Purpose {
  /** `EXECUTION` features provide metadata necessary for operation execution. */
  Execution = "EXECUTION",
  /** `SECURITY` features provide metadata necessary to securely resolve fields. */
  Security = "SECURITY",
}

export type MigrationInstallMutationVariables = Exact<{
  input: AppInstallationCreateInput;
}>;

export type MigrationInstallMutation = {
  __typename?: "Mutation";
  appsMutation: {
    __typename?: "AppsMutation";
    appInstallationCreate: {
      __typename?: "AppInstallationCreatePayload";
      appInstallation?: {
        __typename?: "AppInstallation";
        id: string;
        status: AppInstallationStatus;
      } | null;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export type MigrationInstallationQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type MigrationInstallationQuery = {
  __typename?: "Query";
  appsQuery: {
    __typename?: "AppsQuery";
    appInstallation?: {
      __typename?: "AppInstallation";
      id: string;
      status: AppInstallationStatus;
    } | null;
  };
};

export type MigrationSmtpPresetsQueryVariables = Exact<{ [key: string]: never }>;

export type MigrationSmtpPresetsQuery = {
  __typename?: "Query";
  smtpAppQuery: {
    __typename?: "SmtpAppQuery";
    smtpProviderPresets: Array<{
      __typename?: "SmtpProviderPreset";
      provider: SmtpConfigurationProvider;
      label: string;
      port: number;
      security: SmtpConfigurationSecurity;
    }>;
  };
};

export type TimelineQueryVariables = Exact<{
  targetId: Scalars["ID"]["input"];
}>;

export type TimelineQuery = {
  __typename?: "Query";
  auditQuery: {
    __typename?: "AuditQuery";
    timeline: {
      __typename?: "AuditEntryConnection";
      totalCount: number;
      edges: Array<{
        __typename?: "AuditEntryEdge";
        node: {
          __typename?: "AuditEntry";
          id: string;
          action: AuditAction;
          source: { __typename?: "AuditSource"; service: string };
          aggregate: { __typename?: "AuditTarget"; id: string; type: string };
        };
      }>;
    };
  };
};

export type ApplicationCreateMutationVariables = Exact<{
  input: ApplicationCreateInput;
}>;

export type ApplicationCreateMutation = {
  __typename?: "Mutation";
  applicationMutation: {
    __typename?: "ApplicationMutation";
    applicationCreate: {
      __typename?: "ApplicationCreatePayload";
      application?: {
        __typename?: "Application";
        id: string;
        name: string;
        auth: {
          __typename?: "ApplicationAuthConfiguration";
          realmEnabled: boolean;
          protocolUrls: { __typename?: "ApplicationAuthProtocolUrls"; issuer: string };
        };
      } | null;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export type ApplicationUpdateMutationVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
  applicationId: Scalars["ID"]["input"];
  operations: ApplicationUpdateInput;
}>;

export type ApplicationUpdateMutation = {
  __typename?: "Mutation";
  applicationMutation: {
    __typename?: "ApplicationMutation";
    applicationUpdate: {
      __typename?: "ApplicationUpdatePayload";
      application?: { __typename?: "Application"; id: string } | null;
      operationResults: Array<{
        __typename?: "ApplicationOperationResult";
        applied: boolean;
        errors: Array<{
          __typename?: "GenericUserError";
          code?: string | null;
          message: string;
          field?: Array<string> | null;
        }>;
        oauthClient?: { __typename?: "ApplicationOAuthClient"; clientId: string } | null;
      }>;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export type CurrentQueryVariables = Exact<{ [key: string]: never }>;

export type CurrentQuery = {
  __typename?: "Query";
  userQuery: {
    __typename?: "UserQuery";
    current?: { __typename?: "User"; id: string; email: string } | null;
  };
};

export type OrganizationCreateMutationVariables = Exact<{
  input: OrganizationCreateInput;
}>;

export type OrganizationCreateMutation = {
  __typename?: "Mutation";
  organizationMutation: {
    __typename?: "OrganizationMutation";
    organizationCreate: {
      __typename?: "OrganizationCreatePayload";
      organization?: { __typename?: "Organization"; id: string; name: string } | null;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export type SessionsQueryVariables = Exact<{ [key: string]: never }>;

export type SessionsQuery = {
  __typename?: "Query";
  userQuery: {
    __typename?: "UserQuery";
    mySessions: Array<{ __typename?: "Session"; id: string }>;
  };
};

export type SignUpMutationVariables = Exact<{
  input: UserSignUpInput;
}>;

export type SignUpMutation = {
  __typename?: "Mutation";
  authMutation: {
    __typename?: "AuthMutation";
    signUp: {
      __typename?: "UserSignUpPayload";
      user?: { __typename?: "User"; id: string; email: string } | null;
      token?: { __typename?: "AuthTokenPayload"; accessToken: string } | null;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export type MigrationFileQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type MigrationFileQuery = {
  __typename?: "Query";
  mediaQuery: {
    __typename?: "MediaQuery";
    file?: {
      __typename?: "File";
      id: string;
      mimeType?: string | null;
      sizeBytes: string;
      originalName?: string | null;
      originUrl: string;
    } | null;
  };
};

export type MigrationUploadMutationVariables = Exact<{
  input: FileUploadInput;
}>;

export type MigrationUploadMutation = {
  __typename?: "Mutation";
  mediaMutation: {
    __typename?: "MediaMutation";
    fileUpload: {
      __typename?: "FileUploadPayload";
      file?: {
        __typename?: "File";
        id: string;
        mimeType?: string | null;
        sizeBytes: string;
        originalName?: string | null;
        originUrl: string;
      } | null;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export type ProjectCreateMutationVariables = Exact<{
  input: ProjectCreateInput;
}>;

export type ProjectCreateMutation = {
  __typename?: "Mutation";
  projectMutation: {
    __typename?: "ProjectMutation";
    projectCreate: {
      __typename?: "ProjectCreatePayload";
      project?: { __typename?: "Project"; id: string; name: string; displayName: string } | null;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export type ProjectsQueryVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
}>;

export type ProjectsQuery = {
  __typename?: "Query";
  projectQuery: {
    __typename?: "ProjectQuery";
    projects: {
      __typename?: "ProjectConnection";
      totalCount: number;
      edges: Array<{
        __typename?: "ProjectEdge";
        node: { __typename?: "Project"; id: string; name: string; displayName: string };
      }>;
    };
  };
};

export type ProjectUpdateMutationVariables = Exact<{
  projectId: Scalars["ID"]["input"];
  operations: ProjectUpdateInput;
}>;

export type ProjectUpdateMutation = {
  __typename?: "Mutation";
  projectMutation: {
    __typename?: "ProjectMutation";
    projectUpdate: {
      __typename?: "ProjectUpdatePayload";
      project?: { __typename?: "Project"; id: string; name: string; timezone: string } | null;
      userErrors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    };
  };
};

export const MigrationInstallDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "MigrationInstall" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: {
              kind: "NamedType",
              name: { kind: "Name", value: "AppInstallationCreateInput" },
            },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "appsMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "appInstallationCreate" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "input" },
                      value: { kind: "Variable", name: { kind: "Name", value: "input" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "appInstallation" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "status" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<MigrationInstallMutation, MigrationInstallMutationVariables>;
export const MigrationInstallationDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "MigrationInstallation" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "appsQuery" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "appInstallation" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "status" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<MigrationInstallationQuery, MigrationInstallationQueryVariables>;
export const MigrationSmtpPresetsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "MigrationSmtpPresets" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "smtpAppQuery" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "smtpProviderPresets" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "provider" } },
                      { kind: "Field", name: { kind: "Name", value: "label" } },
                      { kind: "Field", name: { kind: "Name", value: "port" } },
                      { kind: "Field", name: { kind: "Name", value: "security" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<MigrationSmtpPresetsQuery, MigrationSmtpPresetsQueryVariables>;
export const TimelineDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "Timeline" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "targetId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "auditQuery" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "timeline" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "targetId" },
                      value: { kind: "Variable", name: { kind: "Name", value: "targetId" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "first" },
                      value: { kind: "IntValue", value: "100" },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "edges" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "node" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                  { kind: "Field", name: { kind: "Name", value: "action" } },
                                  {
                                    kind: "Field",
                                    name: { kind: "Name", value: "source" },
                                    selectionSet: {
                                      kind: "SelectionSet",
                                      selections: [
                                        { kind: "Field", name: { kind: "Name", value: "service" } },
                                      ],
                                    },
                                  },
                                  {
                                    kind: "Field",
                                    name: { kind: "Name", value: "aggregate" },
                                    selectionSet: {
                                      kind: "SelectionSet",
                                      selections: [
                                        { kind: "Field", name: { kind: "Name", value: "id" } },
                                        { kind: "Field", name: { kind: "Name", value: "type" } },
                                      ],
                                    },
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<TimelineQuery, TimelineQueryVariables>;
export const ApplicationCreateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ApplicationCreate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ApplicationCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "applicationMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "applicationCreate" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "input" },
                      value: { kind: "Variable", name: { kind: "Name", value: "input" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "application" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "name" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "auth" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "realmEnabled" } },
                                  {
                                    kind: "Field",
                                    name: { kind: "Name", value: "protocolUrls" },
                                    selectionSet: {
                                      kind: "SelectionSet",
                                      selections: [
                                        { kind: "Field", name: { kind: "Name", value: "issuer" } },
                                      ],
                                    },
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ApplicationCreateMutation, ApplicationCreateMutationVariables>;
export const ApplicationUpdateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ApplicationUpdate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "organizationId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "applicationId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "operations" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ApplicationUpdateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "applicationMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "applicationUpdate" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "organizationId" },
                      value: { kind: "Variable", name: { kind: "Name", value: "organizationId" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "applicationId" },
                      value: { kind: "Variable", name: { kind: "Name", value: "applicationId" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "operations" },
                      value: { kind: "Variable", name: { kind: "Name", value: "operations" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "application" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "operationResults" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "applied" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "errors" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "code" } },
                                  { kind: "Field", name: { kind: "Name", value: "message" } },
                                  { kind: "Field", name: { kind: "Name", value: "field" } },
                                ],
                              },
                            },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "oauthClient" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "clientId" } },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ApplicationUpdateMutation, ApplicationUpdateMutationVariables>;
export const CurrentDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "Current" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "userQuery" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "current" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "email" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<CurrentQuery, CurrentQueryVariables>;
export const OrganizationCreateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "OrganizationCreate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizationMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "organizationCreate" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "input" },
                      value: { kind: "Variable", name: { kind: "Name", value: "input" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "organization" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "name" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<OrganizationCreateMutation, OrganizationCreateMutationVariables>;
export const SessionsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "Sessions" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "userQuery" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "mySessions" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<SessionsQuery, SessionsQueryVariables>;
export const SignUpDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "SignUp" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "UserSignUpInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "authMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "signUp" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "input" },
                      value: { kind: "Variable", name: { kind: "Name", value: "input" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "user" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "email" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "token" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "accessToken" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<SignUpMutation, SignUpMutationVariables>;
export const MigrationFileDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "MigrationFile" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "mediaQuery" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "file" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "mimeType" } },
                      { kind: "Field", name: { kind: "Name", value: "sizeBytes" } },
                      { kind: "Field", name: { kind: "Name", value: "originalName" } },
                      { kind: "Field", name: { kind: "Name", value: "originUrl" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<MigrationFileQuery, MigrationFileQueryVariables>;
export const MigrationUploadDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "MigrationUpload" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "FileUploadInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "mediaMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "fileUpload" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "input" },
                      value: { kind: "Variable", name: { kind: "Name", value: "input" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "file" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "mimeType" } },
                            { kind: "Field", name: { kind: "Name", value: "sizeBytes" } },
                            { kind: "Field", name: { kind: "Name", value: "originalName" } },
                            { kind: "Field", name: { kind: "Name", value: "originUrl" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<MigrationUploadMutation, MigrationUploadMutationVariables>;
export const ProjectCreateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ProjectCreate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ProjectCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "projectMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "projectCreate" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "input" },
                      value: { kind: "Variable", name: { kind: "Name", value: "input" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "project" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "name" } },
                            { kind: "Field", name: { kind: "Name", value: "displayName" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ProjectCreateMutation, ProjectCreateMutationVariables>;
export const ProjectsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "Projects" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "organizationId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "projectQuery" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "projects" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "organizationId" },
                      value: { kind: "Variable", name: { kind: "Name", value: "organizationId" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "first" },
                      value: { kind: "IntValue", value: "100" },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "edges" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "node" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                  { kind: "Field", name: { kind: "Name", value: "name" } },
                                  { kind: "Field", name: { kind: "Name", value: "displayName" } },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ProjectsQuery, ProjectsQueryVariables>;
export const ProjectUpdateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ProjectUpdate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "projectId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "operations" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ProjectUpdateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "projectMutation" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "projectUpdate" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "projectId" },
                      value: { kind: "Variable", name: { kind: "Name", value: "projectId" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "operations" },
                      value: { kind: "Variable", name: { kind: "Name", value: "operations" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "project" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "name" } },
                            { kind: "Field", name: { kind: "Name", value: "timezone" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "userErrors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ProjectUpdateMutation, ProjectUpdateMutationVariables>;
