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
  /** A Gregorian calendar date (YYYY-MM-DD) without a time zone. */
  CalendarDate: { input: string; output: string };
  /** An instant with an explicit UTC offset. Results are UTC strings with six fractional digits. */
  DateTime: { input: string; output: string };
  /** An arbitrary-precision signed decimal serialized as a string. */
  Decimal: { input: unknown; output: unknown };
  /** A syntactically valid email address. */
  Email: { input: string; output: string };
  /** A JSON-serializable value with secrets excluded. */
  JSON: { input: unknown; output: unknown };
  /** A civil date and time with no offset. Results have six fractional digits. */
  LocalDateTime: { input: string; output: string };
  /** An absolute RFC 3986 or RFC 3987 URL string. */
  URL: { input: string; output: string };
  Upload: { input: unknown; output: unknown };
  join__DirectiveArguments: { input: unknown; output: unknown };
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

/** Input for enabling or disabling an application realm. */
export type ApplicationAuthRealmEnabledSetInput = {
  enabled: Scalars["Boolean"]["input"];
};

/** Input for updating application authentication policy and presentation. */
export type ApplicationAuthUpdateInput = {
  accessTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  defaultLocale?: InputMaybe<LocaleCode>;
  emailDelivery?: InputMaybe<ApplicationAuthEmailDeliveryInput>;
  emailVerificationRequired?: InputMaybe<Scalars["Boolean"]["input"]>;
  idTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  /** Initial callback URLs for provisioning the confidential web client. */
  redirectUris?: InputMaybe<Array<Scalars["String"]["input"]>>;
  refreshTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  registrationMode?: InputMaybe<ApplicationRegistrationMode>;
  sessionTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  trustedOrigins?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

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
  RotateSecret = "ROTATE_SECRET",
  SetEnabled = "SET_ENABLED",
  Update = "UPDATE",
}

export type ApplicationOAuthClientOperationInput = {
  action: ApplicationOAuthClientOperationAction;
  clientId?: InputMaybe<Scalars["String"]["input"]>;
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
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

/** OAuth client confidentiality classification. */
export enum ApplicationOAuthClientType {
  Confidential = "CONFIDENTIAL",
}

/** Input for updating mutable OAuth client metadata. */
export type ApplicationOAuthClientUpdateInput = {
  environment?: InputMaybe<ApplicationOAuthClientEnvironment>;
  name?: InputMaybe<Scalars["String"]["input"]>;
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
  clientMutationId: Scalars["ID"]["input"];
  entityId: Scalars["ID"]["input"];
  message: Scalars["String"]["input"];
};

export type AuditEntryWhereInput = {
  actions?: InputMaybe<Array<AuditAction>>;
  actorId?: InputMaybe<Scalars["ID"]["input"]>;
  aggregateId?: InputMaybe<Scalars["ID"]["input"]>;
  aggregateType?: InputMaybe<Scalars["String"]["input"]>;
  commands?: InputMaybe<Array<Scalars["String"]["input"]>>;
  correlationId?: InputMaybe<Scalars["String"]["input"]>;
  eventType?: InputMaybe<Scalars["String"]["input"]>;
  historyBefore?: InputMaybe<Scalars["DateTime"]["input"]>;
  historyFrom?: InputMaybe<Scalars["DateTime"]["input"]>;
  occurredFrom?: InputMaybe<Scalars["DateTime"]["input"]>;
  occurredTo?: InputMaybe<Scalars["DateTime"]["input"]>;
  sourceService?: InputMaybe<Scalars["String"]["input"]>;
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

export enum BillingCheckoutStatus {
  Canceled = "CANCELED",
  Failed = "FAILED",
  Pending = "PENDING",
  Success = "SUCCESS",
}

export enum BillingPlanChangeStatus {
  /** The plan is current now and its difference is paid. */
  Applied = "APPLIED",
  /** The payment was declined and the current plan stays. */
  Failed = "FAILED",
  /** The current plan stays until the invoice at url is paid. */
  Pending = "PENDING",
  /** The new plan starts at effectiveAt. */
  Scheduled = "SCHEDULED",
}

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

/** Filter operators for CalendarDate fields */
export type CalendarDateFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars["CalendarDate"]["input"]>>;
  /** Equals */
  _eq?: InputMaybe<Scalars["CalendarDate"]["input"]>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars["CalendarDate"]["input"]>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars["CalendarDate"]["input"]>;
  /** In array */
  _in?: InputMaybe<Array<Scalars["CalendarDate"]["input"]>>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars["CalendarDate"]["input"]>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars["CalendarDate"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["CalendarDate"]["input"]>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars["CalendarDate"]["input"]>>;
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

/** Choose a multipart upload or an external reference. An external reference is never downloaded. */
export type FileCreateInput = {
  external?: InputMaybe<FileCreateExternalInput>;
  upload?: InputMaybe<FileUploadInput>;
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
  /** Sort by isProcessed */
  IsProcessed = "isProcessed",
  /** Sort by mediaType */
  MediaType = "mediaType",
  /** Sort by mimeType */
  MimeType = "mimeType",
  /** Sort by originalName */
  OriginalName = "originalName",
  /** Sort by processingStatus */
  ProcessingStatus = "processingStatus",
  /** Sort by provider */
  Provider = "provider",
  /** Sort by sizeBytes */
  SizeBytes = "sizeBytes",
  /** Sort by updatedAt */
  UpdatedAt = "updatedAt",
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
  /** Filter by isProcessed */
  isProcessed?: InputMaybe<BooleanFilter>;
  /** Filter by mediaType */
  mediaType?: InputMaybe<StringFilter>;
  /** Filter by mimeType */
  mimeType?: InputMaybe<StringFilter>;
  /** Filter by originalName */
  originalName?: InputMaybe<StringFilter>;
  /** Filter by processingStatus */
  processingStatus?: InputMaybe<StringFilter>;
  /** Filter by provider */
  provider?: InputMaybe<StringFilter>;
  /** Filter by sizeBytes */
  sizeBytes?: InputMaybe<IntFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<DateTimeFilter>;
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

/** Filter operators for LocalDateTime fields */
export type LocalDateTimeFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars["LocalDateTime"]["input"]>>;
  /** Equals */
  _eq?: InputMaybe<Scalars["LocalDateTime"]["input"]>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars["LocalDateTime"]["input"]>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars["LocalDateTime"]["input"]>;
  /** In array */
  _in?: InputMaybe<Array<Scalars["LocalDateTime"]["input"]>>;
  /** Is null */
  _is?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars["Boolean"]["input"]>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars["LocalDateTime"]["input"]>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars["LocalDateTime"]["input"]>;
  /** Not equals */
  _neq?: InputMaybe<Scalars["LocalDateTime"]["input"]>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars["LocalDateTime"]["input"]>>;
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

/** Grant the first role in this domain to an existing organization member. */
export type MemberAccessGrantInput = {
  domain: Scalars["String"]["input"];
  role: Scalars["String"]["input"];
  userId: Scalars["ID"]["input"];
};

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
  /** Optional retry key of 1 to 200 characters after trimming. */
  commandKey?: InputMaybe<Scalars["String"]["input"]>;
  /** Display name. */
  displayName: Scalars["String"]["input"];
  /** Invitation accepted by the verified recipient. */
  invitationId?: InputMaybe<Scalars["ID"]["input"]>;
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

/** Supply exactly one non-empty organization key. */
export type OrganizationLookupInput = {
  id?: InputMaybe<Scalars["ID"]["input"]>;
  name?: InputMaybe<Scalars["String"]["input"]>;
};

export enum OrganizationMemberOperationAction {
  ChangeRole = "CHANGE_ROLE",
  GrantAccess = "GRANT_ACCESS",
  Invite = "INVITE",
  Remove = "REMOVE",
  RemoveAccess = "REMOVE_ACCESS",
}

export type OrganizationMemberOperationInput = {
  action: OrganizationMemberOperationAction;
  changeRole?: InputMaybe<MemberRoleChangeInput>;
  grantAccess?: InputMaybe<MemberAccessGrantInput>;
  invite?: InputMaybe<MemberInviteInput>;
  remove?: InputMaybe<MemberRemoveInput>;
  removeAccess?: InputMaybe<MemberAccessRemoveInput>;
};

export enum OrganizationOperationType {
  Fields = "FIELDS",
  Member = "MEMBER",
  Ownership = "OWNERSHIP",
  Role = "ROLE",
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
  /** Stable retry key for the entire atomic update. */
  commandKey: Scalars["String"]["input"];
  /** Open proposal addressed to the authenticated recipient. */
  proposalId: Scalars["ID"]["input"];
};

export type OrganizationRoleDeleteInput = {
  roleId: Scalars["ID"]["input"];
};

export enum OrganizationRoleOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Update = "UPDATE",
}

/** Supply exactly the branch matching action. Role IDs must already exist. */
export type OrganizationRoleOperationInput = {
  action: OrganizationRoleOperationAction;
  create?: InputMaybe<RoleCreateInput>;
  delete?: InputMaybe<OrganizationRoleDeleteInput>;
  update?: InputMaybe<OrganizationRoleUpdateInput>;
};

export type OrganizationRoleUpdateInput = {
  operations: RoleUpdateInput;
  roleId: Scalars["ID"]["input"];
};

/** Input for updating organization. */
export type OrganizationUpdateInput = {
  fields?: InputMaybe<OrganizationFieldsInput>;
  members?: InputMaybe<Array<OrganizationMemberOperationInput>>;
  ownership?: InputMaybe<OrganizationOwnershipOperationInput>;
  roles?: InputMaybe<Array<OrganizationRoleOperationInput>>;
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

export type ProjectCreateInput = {
  displayName: Scalars["String"]["input"];
  name: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  status?: InputMaybe<ProjectStatus>;
};

export type ProjectIdentityInput = {
  displayName: Scalars["String"]["input"];
  name: Scalars["String"]["input"];
};

export enum ProjectStatus {
  Active = "ACTIVE",
  Inactive = "INACTIVE",
}

export type ProjectUpdateInput = {
  identity: ProjectIdentityInput;
};

export enum ProjectUpdateOperationType {
  IdentityUpdate = "IDENTITY_UPDATE",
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
  /** Role permissions. */
  permissions: Array<RolePermissionInput>;
};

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
  /** Ends with (case-sensitive) */
  _endsWith?: InputMaybe<Scalars["String"]["input"]>;
  /** Ends with (case-insensitive) */
  _endsWithi?: InputMaybe<Scalars["String"]["input"]>;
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
  /** Does not contain substring (case-sensitive) */
  _notContains?: InputMaybe<Scalars["String"]["input"]>;
  /** Does not contain substring (case-insensitive) */
  _notContainsi?: InputMaybe<Scalars["String"]["input"]>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars["String"]["input"]>>;
  /** Starts with (case-sensitive) */
  _startsWith?: InputMaybe<Scalars["String"]["input"]>;
  /** Starts with (case-insensitive) */
  _startsWithi?: InputMaybe<Scalars["String"]["input"]>;
};

export enum UserOperationType {
  Profile = "PROFILE",
}

export type UserUpdateInput = {
  profile: UserUpdateProfileInput;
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
  BillingAdmin = "BILLING_ADMIN",
  IamAdmin = "IAM_ADMIN",
  MediaAdmin = "MEDIA_ADMIN",
  NotificationsAdmin = "NOTIFICATIONS_ADMIN",
  OperationsAdmin = "OPERATIONS_ADMIN",
}

export enum Link__Purpose {
  /** `EXECUTION` features provide metadata necessary for operation execution. */
  Execution = "EXECUTION",
  /** `SECURITY` features provide metadata necessary to securely resolve fields. */
  Security = "SECURITY",
}

export type AppInstallationAdministrationQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type AppInstallationAdministrationQuery = {
  __typename?: "Query";
  appInstallation?: {
    __typename?: "AppInstallation";
    id: string;
    status: AppInstallationStatus;
    configuration: unknown;
    configuredSecretNames: Array<string>;
    capabilities: Array<{ __typename?: "AppCapabilityBinding"; capability: string }>;
    readiness: Array<{
      __typename?: "AppCapabilityReadiness";
      capability?: string | null;
      status: AppCapabilityReadinessStatus;
      reasonCode?: string | null;
    }>;
  } | null;
};

export type AppReadinessCheckMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type AppReadinessCheckMutation = {
  __typename?: "Mutation";
  appInstallationCheckReadiness: {
    __typename?: "AppInstallationCheckReadinessPayload";
    readiness?: {
      __typename?: "AppCapabilityReadiness";
      capability?: string | null;
      status: AppCapabilityReadinessStatus;
    } | null;
    userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
  };
};

export type AppInstallationChangeMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
  operations: AppInstallationUpdateInput;
}>;

export type AppInstallationChangeMutation = {
  __typename?: "Mutation";
  appInstallationUpdate: {
    __typename?: "AppInstallationUpdatePayload";
    appInstallation?: { __typename?: "AppInstallation"; id: string } | null;
    operationResults: Array<{
      __typename?: "AppInstallationOperationResult";
      applied: boolean;
      errors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type AppByCodeQueryVariables = Exact<{
  code: Scalars["String"]["input"];
}>;

export type AppByCodeQuery = {
  __typename?: "Query";
  apps: {
    __typename?: "AppConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "AppEdge";
      cursor: string;
      node: {
        __typename?: "AppDefinition";
        code: string;
        installation?: {
          __typename?: "AppInstallation";
          id: string;
          status: AppInstallationStatus;
        } | null;
      };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type MigrationInstallMutationVariables = Exact<{
  input: AppInstallationCreateInput;
}>;

export type MigrationInstallMutation = {
  __typename?: "Mutation";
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

export type MigrationInstallationQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type MigrationInstallationQuery = {
  __typename?: "Query";
  appInstallation?: {
    __typename?: "AppInstallation";
    id: string;
    status: AppInstallationStatus;
  } | null;
};

export type MigrationSmtpConfigurationMutationVariables = Exact<{
  input: SmtpConfigurationCreateInput;
}>;

export type MigrationSmtpConfigurationMutation = {
  __typename?: "Mutation";
  smtpConfigurationCreate: {
    __typename?: "SmtpConfigurationCreatePayload";
    smtpConfiguration?: {
      __typename?: "SmtpConfiguration";
      status: SmtpConfigurationStatus;
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type SmtpCreateMutationVariables = Exact<{
  name: Scalars["String"]["input"];
}>;

export type SmtpCreateMutation = {
  __typename?: "Mutation";
  smtpConfigurationCreate: {
    __typename?: "SmtpConfigurationCreatePayload";
    smtpConfiguration?: {
      __typename?: "SmtpConfiguration";
      id: string;
      displayName: string;
      status: SmtpConfigurationStatus;
      hasPassword: boolean;
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type SmtpDetailsQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type SmtpDetailsQuery = {
  __typename?: "Query";
  smtpConfiguration?: {
    __typename?: "SmtpConfiguration";
    id: string;
    displayName: string;
    status: SmtpConfigurationStatus;
  } | null;
  smtpConfigurations: {
    __typename?: "SmtpConfigurationConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "SmtpConfigurationEdge";
      cursor: string;
      node: { __typename?: "SmtpConfiguration"; id: string; status: SmtpConfigurationStatus };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type SmtpDisconnectMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type SmtpDisconnectMutation = {
  __typename?: "Mutation";
  smtpConfigurationDelete: {
    __typename?: "SmtpConfigurationDeletePayload";
    deletedSmtpConfigurationId?: string | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type SmtpEditAndActivateMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type SmtpEditAndActivateMutation = {
  __typename?: "Mutation";
  smtpConfigurationUpdate: {
    __typename?: "SmtpConfigurationUpdatePayload";
    smtpConfiguration?: {
      __typename?: "SmtpConfiguration";
      id: string;
      displayName: string;
      status: SmtpConfigurationStatus;
    } | null;
    operationResults: Array<{
      __typename?: "SmtpConfigurationOperationResult";
      type: SmtpConfigurationOperationType;
      applied: boolean;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type MigrationSmtpPresetsQueryVariables = Exact<{ [key: string]: never }>;

export type MigrationSmtpPresetsQuery = {
  __typename?: "Query";
  smtpProviderPresets: Array<{
    __typename?: "SmtpProviderPreset";
    provider: SmtpConfigurationProvider;
    label: string;
    port: number;
    security: SmtpConfigurationSecurity;
  }>;
};

export type ActivityQueryVariables = Exact<{
  entityId: Scalars["ID"]["input"];
}>;

export type ActivityQuery = {
  __typename?: "Query";
  auditActivityLog: {
    __typename?: "AuditActivityConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "AuditActivityEdge";
      cursor: string;
      node:
        | { __typename: "AuditComment"; id: string; message: string }
        | { __typename: "AuditEntry"; id: string; command: string };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type ActivityPageQueryVariables = Exact<{
  entityId: Scalars["ID"]["input"];
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type ActivityPageQuery = {
  __typename?: "Query";
  auditActivityLog: {
    __typename?: "AuditActivityConnection";
    canComment: boolean;
    totalCount: number;
    edges: Array<{
      __typename?: "AuditActivityEdge";
      cursor: string;
      node:
        | {
            __typename: "AuditComment";
            id: string;
            message: string;
            createdAt: string;
            entity: { __typename?: "AuditTarget"; type: string; id: string };
            author: { __typename?: "AuditActor"; type: AuditActorType; id?: string | null };
          }
        | { __typename: "AuditEntry"; id: string; eventId: string };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type ActorNameMutationVariables = Exact<{
  profile: UserUpdateProfileInput;
}>;

export type ActorNameMutation = {
  __typename?: "Mutation";
  userUpdate: {
    __typename?: "UserUpdatePayload";
    user?: {
      __typename?: "User";
      id: string;
      firstName?: string | null;
      lastName?: string | null;
    } | null;
    userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
  };
};

export type AuditPageQueryVariables = Exact<{
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  where: AuditEntryWhereInput;
}>;

export type AuditPageQuery = {
  __typename?: "Query";
  auditEntries: {
    __typename?: "AuditEntryConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "AuditEntryEdge";
      cursor: string;
      node: {
        __typename?: "AuditEntry";
        id: string;
        action: AuditAction;
        command: string;
        occurredAt: string;
      };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type CommentMutationVariables = Exact<{
  input: AuditCommentCreateInput;
}>;

export type CommentMutation = {
  __typename?: "Mutation";
  auditCommentCreate: {
    __typename?: "AuditCommentCreatePayload";
    comment?: { __typename?: "AuditComment"; id: string; message: string } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type CommentDetailsMutationVariables = Exact<{
  input: AuditCommentCreateInput;
}>;

export type CommentDetailsMutation = {
  __typename?: "Mutation";
  auditCommentCreate: {
    __typename?: "AuditCommentCreatePayload";
    comment?: {
      __typename?: "AuditComment";
      id: string;
      message: string;
      createdAt: string;
      entity: { __typename?: "AuditTarget"; type: string; id: string };
      author: {
        __typename?: "AuditActor";
        type: AuditActorType;
        id?: string | null;
        user?: { __typename?: "User"; id: string } | null;
      };
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type HistoryEntryFragment = {
  __typename?: "AuditEntry";
  id: string;
  eventId: string;
  sequence: number;
  eventType: string;
  occurredAt: string;
  recordedAt: string;
  action: AuditAction;
  command: string;
  scope: string;
  commandId: string;
  groupId: string;
  aggregate: { __typename?: "AuditTarget"; type: string; id: string };
  actor: {
    __typename?: "AuditActor";
    type: AuditActorType;
    id?: string | null;
    user?: {
      __typename?: "User";
      id: string;
      firstName?: string | null;
      lastName?: string | null;
      avatar?: { __typename?: "File"; id: string } | null;
    } | null;
  };
  applications: Array<{
    __typename?: "AuditCommandApplication";
    groupId: string;
    positions: Array<number>;
    appliedAt: string;
    applicationSequence: string;
    subject: { __typename?: "AuditTarget"; type: string; id: string };
  }>;
  operations: Array<{
    __typename?: "AuditOperation";
    position: number;
    type: string;
    action: AuditOperationAction;
    target?: { __typename?: "AuditTarget"; type: string; id: string } | null;
    changes: Array<{
      __typename?: "AuditChange";
      path: string;
      kind: AuditChangeKind;
      before?: { __typename?: "AuditValue"; state: AuditValueState; value?: unknown | null } | null;
      after?: { __typename?: "AuditValue"; state: AuditValueState; value?: unknown | null } | null;
    }>;
  }>;
  source: {
    __typename?: "AuditSource";
    service: string;
    workflowId?: string | null;
    correlationId: string;
  };
};

export type HistoryQueryVariables = Exact<{
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  where?: InputMaybe<AuditEntryWhereInput>;
}>;

export type HistoryQuery = {
  __typename?: "Query";
  auditEntries: {
    __typename?: "AuditEntryConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "AuditEntryEdge";
      cursor: string;
      node: {
        __typename?: "AuditEntry";
        id: string;
        eventId: string;
        sequence: number;
        eventType: string;
        occurredAt: string;
        recordedAt: string;
        action: AuditAction;
        command: string;
        scope: string;
        commandId: string;
        groupId: string;
        aggregate: { __typename?: "AuditTarget"; type: string; id: string };
        actor: {
          __typename?: "AuditActor";
          type: AuditActorType;
          id?: string | null;
          user?: {
            __typename?: "User";
            id: string;
            firstName?: string | null;
            lastName?: string | null;
            avatar?: { __typename?: "File"; id: string } | null;
          } | null;
        };
        applications: Array<{
          __typename?: "AuditCommandApplication";
          groupId: string;
          positions: Array<number>;
          appliedAt: string;
          applicationSequence: string;
          subject: { __typename?: "AuditTarget"; type: string; id: string };
        }>;
        operations: Array<{
          __typename?: "AuditOperation";
          position: number;
          type: string;
          action: AuditOperationAction;
          target?: { __typename?: "AuditTarget"; type: string; id: string } | null;
          changes: Array<{
            __typename?: "AuditChange";
            path: string;
            kind: AuditChangeKind;
            before?: {
              __typename?: "AuditValue";
              state: AuditValueState;
              value?: unknown | null;
            } | null;
            after?: {
              __typename?: "AuditValue";
              state: AuditValueState;
              value?: unknown | null;
            } | null;
          }>;
        }>;
        source: {
          __typename?: "AuditSource";
          service: string;
          workflowId?: string | null;
          correlationId: string;
        };
      };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type OrganizationHistoryQueryVariables = Exact<{
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  where?: InputMaybe<AuditEntryWhereInput>;
  details: Scalars["Boolean"]["input"];
}>;

export type OrganizationHistoryQuery = {
  __typename?: "Query";
  organizationAuditEntries: {
    __typename?: "AuditEntryConnection";
    totalCount?: number;
    edges: Array<{
      __typename?: "AuditEntryEdge";
      cursor: string;
      node: {
        __typename?: "AuditEntry";
        id: string;
        eventId: string;
        eventType: string;
        scope: string;
        command: string;
        aggregate: { __typename?: "AuditTarget"; type: string; id: string };
        actor: { __typename?: "AuditActor"; type: AuditActorType; id?: string | null };
        operations?: Array<{
          __typename?: "AuditOperation";
          position: number;
          type: string;
          target?: { __typename?: "AuditTarget"; type: string; id: string } | null;
        }>;
      };
    }>;
  };
};

export type TimelineQueryVariables = Exact<{
  targetId: Scalars["ID"]["input"];
}>;

export type TimelineQuery = {
  __typename?: "Query";
  auditEntries: {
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

export type AccessRolesQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type AccessRolesQuery = {
  __typename?: "Query";
  organization?: {
    __typename?: "Organization";
    membership: {
      __typename?: "Membership";
      roles: Array<{
        __typename?: "Role";
        id: string;
        domain: string;
        name: string;
        displayName: string;
        description?: string | null;
        isSystem: boolean;
        permissions: Array<{
          __typename?: "RolePermission";
          resource: string;
          actions: Array<string>;
        }>;
      }>;
    };
  } | null;
  currentProject?: {
    __typename?: "Project";
    membership: {
      __typename?: "Membership";
      roles: Array<{
        __typename?: "Role";
        id: string;
        domain: string;
        name: string;
        displayName: string;
        description?: string | null;
        isSystem: boolean;
        permissions: Array<{
          __typename?: "RolePermission";
          resource: string;
          actions: Array<string>;
        }>;
      }>;
    };
  } | null;
};

export type AccessRoleFragment = {
  __typename?: "Role";
  id: string;
  domain: string;
  name: string;
  displayName: string;
  description?: string | null;
  isSystem: boolean;
  permissions: Array<{ __typename?: "RolePermission"; resource: string; actions: Array<string> }>;
};

export type ApplicationCreateMutationVariables = Exact<{
  input: ApplicationCreateInput;
}>;

export type ApplicationCreateMutation = {
  __typename?: "Mutation";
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

export type ApplicationEnableMutationVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
  applicationId: Scalars["ID"]["input"];
}>;

export type ApplicationEnableMutation = {
  __typename?: "Mutation";
  applicationUpdate: {
    __typename?: "ApplicationUpdatePayload";
    operationResults: Array<{
      __typename?: "ApplicationOperationResult";
      applied: boolean;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type ApplicationProfileFragment = {
  __typename?: "Application";
  id: string;
  organizationId: string;
  name: string;
  displayName: string;
  description?: string | null;
  status: ApplicationLifecycleStatus;
  revision: number;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
};

export type ApplicationPageQueryVariables = Exact<{
  by: OrganizationLookupInput;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  where?: InputMaybe<ApplicationWhereInput>;
  orderBy?: InputMaybe<Array<ApplicationOrderByInput> | ApplicationOrderByInput>;
}>;

export type ApplicationPageQuery = {
  __typename?: "Query";
  apps?: {
    __typename?: "Organization";
    list: {
      __typename?: "ApplicationConnection";
      totalCount: number;
      edges: Array<{
        __typename?: "ApplicationEdge";
        cursor: string;
        node: {
          __typename?: "Application";
          id: string;
          organizationId: string;
          name: string;
          displayName: string;
          description?: string | null;
          status: ApplicationLifecycleStatus;
          revision: number;
          createdAt: string;
          updatedAt: string;
          archivedAt?: string | null;
        };
      }>;
      pageInfo: {
        __typename?: "PageInfo";
        hasNextPage: boolean;
        hasPreviousPage: boolean;
        startCursor?: string | null;
        endCursor?: string | null;
      };
    };
  } | null;
};

export type ApplicationByAliasQueryVariables = Exact<{
  by: OrganizationLookupInput;
  id: Scalars["ID"]["input"];
}>;

export type ApplicationByAliasQuery = {
  __typename?: "Query";
  apps?: {
    __typename?: "Organization";
    realm?: {
      __typename?: "Application";
      id: string;
      organizationId: string;
      name: string;
      displayName: string;
      description?: string | null;
      status: ApplicationLifecycleStatus;
      revision: number;
      createdAt: string;
      updatedAt: string;
      archivedAt?: string | null;
    } | null;
  } | null;
};

export type ApplicationPageMemberCursorQueryVariables = Exact<{
  by: OrganizationLookupInput;
}>;

export type ApplicationPageMemberCursorQuery = {
  __typename?: "Query";
  organization?: {
    __typename?: "Organization";
    members: {
      __typename?: "OrganizationMemberConnection";
      pageInfo: { __typename?: "PageInfo"; endCursor?: string | null };
    };
  } | null;
};

export type ApplicationRealmUsersQueryVariables = Exact<{
  by: OrganizationLookupInput;
  id: Scalars["ID"]["input"];
}>;

export type ApplicationRealmUsersQuery = {
  __typename?: "Query";
  organization?: {
    __typename?: "Organization";
    application?: {
      __typename?: "Application";
      users: {
        __typename?: "ApplicationUserConnection";
        edges: Array<{
          __typename?: "ApplicationUserEdge";
          node: {
            __typename?: "ApplicationUser";
            id: string;
            email?: string | null;
            emailVerified: boolean;
            status: ApplicationUserStatus;
          };
        }>;
      };
    } | null;
  } | null;
};

export type ApplicationUpdateMutationVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
  applicationId: Scalars["ID"]["input"];
  operations: ApplicationUpdateInput;
}>;

export type ApplicationUpdateMutation = {
  __typename?: "Mutation";
  applicationUpdate: {
    __typename?: "ApplicationUpdatePayload";
    application?: { __typename?: "Application"; id: string } | null;
    operationResults: Array<{
      __typename?: "ApplicationOperationResult";
      applied: boolean;
      clientSecret?: string | null;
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

export type ChangeOrganizationRolesMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
  operations: OrganizationUpdateInput;
}>;

export type ChangeOrganizationRolesMutation = {
  __typename?: "Mutation";
  organizationUpdate: {
    __typename?: "OrganizationUpdatePayload";
    operationResults: Array<{
      __typename?: "OrganizationOperationResult";
      position: number;
      type: OrganizationOperationType;
      applied: boolean;
      entityId?: string | null;
      role?: { __typename?: "Role"; id: string; name: string; displayName: string } | null;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type CheckAccessQueryVariables = Exact<{
  input: AuthorizeInput;
}>;

export type CheckAccessQuery = {
  __typename?: "Query";
  check: { __typename?: "AuthorizePayload"; allowed: boolean; deniedReason?: string | null };
};

export type CreateAccessRoleMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
  input: RoleCreateInput;
}>;

export type CreateAccessRoleMutation = {
  __typename?: "Mutation";
  organizationUpdate: {
    __typename?: "OrganizationUpdatePayload";
    operationResults: Array<{
      __typename?: "OrganizationOperationResult";
      position: number;
      type: OrganizationOperationType;
      applied: boolean;
      entityId?: string | null;
      role?: { __typename?: "Role"; id: string; name: string } | null;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type CurrentQueryVariables = Exact<{ [key: string]: never }>;

export type CurrentQuery = {
  __typename?: "Query";
  currentUser?: { __typename?: "User"; id: string; email: string } | null;
};

export type DeleteAccessRoleMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
  roleId: Scalars["ID"]["input"];
}>;

export type DeleteAccessRoleMutation = {
  __typename?: "Mutation";
  organizationUpdate: {
    __typename?: "OrganizationUpdatePayload";
    operationResults: Array<{
      __typename?: "OrganizationOperationResult";
      position: number;
      type: OrganizationOperationType;
      applied: boolean;
      entityId?: string | null;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type LookupOrganizationQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
  name: Scalars["String"]["input"];
}>;

export type LookupOrganizationQuery = {
  __typename?: "Query";
  selected?: { __typename?: "Organization"; id: string; name: string } | null;
  named?: { __typename?: "Organization"; id: string; name: string } | null;
};

export type OrganizationApplicationsQueryVariables = Exact<{
  by: OrganizationLookupInput;
  id: Scalars["ID"]["input"];
  where?: InputMaybe<ApplicationWhereInput>;
}>;

export type OrganizationApplicationsQuery = {
  __typename?: "Query";
  organization?: {
    __typename?: "Organization";
    id: string;
    selected?: { __typename?: "Application"; id: string; name: string } | null;
    applications: {
      __typename?: "ApplicationConnection";
      totalCount: number;
      edges: Array<{
        __typename?: "ApplicationEdge";
        cursor: string;
        node: { __typename?: "Application"; id: string; name: string };
      }>;
      pageInfo: {
        __typename?: "PageInfo";
        hasNextPage: boolean;
        hasPreviousPage: boolean;
        startCursor?: string | null;
        endCursor?: string | null;
      };
    };
  } | null;
};

export type OrganizationCreateMutationVariables = Exact<{
  input: OrganizationCreateInput;
}>;

export type OrganizationCreateMutation = {
  __typename?: "Mutation";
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

export type UpdateAccessRoleMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
  roleId: Scalars["ID"]["input"];
  operations: RoleUpdateInput;
}>;

export type UpdateAccessRoleMutation = {
  __typename?: "Mutation";
  organizationUpdate: {
    __typename?: "OrganizationUpdatePayload";
    operationResults: Array<{
      __typename?: "OrganizationOperationResult";
      position: number;
      type: OrganizationOperationType;
      applied: boolean;
      entityId?: string | null;
      role?: { __typename?: "Role"; id: string; name: string; displayName: string } | null;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type UserProfileFragment = {
  __typename?: "User";
  id: string;
  email: string;
  emailVerified?: boolean | null;
  firstName?: string | null;
  lastName?: string | null;
  locale?: LocaleCode | null;
  isForbidden?: boolean | null;
  isDeleted?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  isProfileComplete: boolean;
  avatar?: { __typename?: "File"; id: string } | null;
};

export type UserProfileCurrentQueryVariables = Exact<{ [key: string]: never }>;

export type UserProfileCurrentQuery = {
  __typename?: "Query";
  currentUser?: {
    __typename?: "User";
    id: string;
    email: string;
    emailVerified?: boolean | null;
    firstName?: string | null;
    lastName?: string | null;
    locale?: LocaleCode | null;
    isForbidden?: boolean | null;
    isDeleted?: boolean | null;
    createdAt?: string | null;
    updatedAt?: string | null;
    isProfileComplete: boolean;
    avatar?: { __typename?: "File"; id: string } | null;
  } | null;
};

export type UserProfileUpdateMutationVariables = Exact<{
  profile: UserUpdateProfileInput;
}>;

export type UserProfileUpdateMutation = {
  __typename?: "Mutation";
  userUpdate: {
    __typename?: "UserUpdatePayload";
    user?: {
      __typename?: "User";
      id: string;
      email: string;
      emailVerified?: boolean | null;
      firstName?: string | null;
      lastName?: string | null;
      locale?: LocaleCode | null;
      isForbidden?: boolean | null;
      isDeleted?: boolean | null;
      createdAt?: string | null;
      updatedAt?: string | null;
      isProfileComplete: boolean;
      avatar?: { __typename?: "File"; id: string } | null;
    } | null;
    operationResults: Array<{
      __typename?: "UserOperationResult";
      type: UserOperationType;
      applied: boolean;
      entityId?: string | null;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type UserAvatarUploadMutationVariables = Exact<{
  input: FileUploadInput;
}>;

export type UserAvatarUploadMutation = {
  __typename?: "Mutation";
  profileAvatarUpload: {
    __typename?: "FileUploadPayload";
    file?: { __typename?: "File"; id: string } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type ExternalFileMutationVariables = Exact<{
  externalId: Scalars["String"]["input"];
  name: Scalars["String"]["input"];
  url: Scalars["String"]["input"];
}>;

export type ExternalFileMutation = {
  __typename?: "Mutation";
  fileCreate: {
    __typename?: "FileCreatePayload";
    file?: {
      __typename?: "File";
      id: string;
      provider: FileProvider;
      originalName?: string | null;
      originUrl: string;
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      field?: Array<string> | null;
      code?: string | null;
    }>;
  };
};

export type MigrationFileQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type MigrationFileQuery = {
  __typename?: "Query";
  file?: {
    __typename?: "File";
    id: string;
    mimeType?: string | null;
    sizeBytes: string;
    originalName?: string | null;
    originUrl: string;
  } | null;
};

export type MigrationFileSourcesQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type MigrationFileSourcesQuery = {
  __typename?: "Query";
  file?: {
    __typename?: "File";
    sources: Array<{
      __typename?: "MediaSource";
      sourceFile: { __typename?: "File"; id: string; originUrl: string };
    }>;
  } | null;
};

export type MigrationDeleteAttachedMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type MigrationDeleteAttachedMutation = {
  __typename?: "Mutation";
  fileDelete: {
    __typename?: "FileDeletePayload";
    deletedFileId?: string | null;
    usage?: {
      __typename?: "FileUsageSummary";
      totalCount: number;
      fileActive: boolean;
      byEntity: Array<{ __typename?: "FileUsageCount"; entityType: string; count: number }>;
    } | null;
    userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
  };
};

export type FilePageQueryVariables = Exact<{
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  where?: InputMaybe<FileWhereInput>;
}>;

export type FilePageQuery = {
  __typename?: "Query";
  files: {
    __typename?: "FileConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "FileEdge";
      cursor: string;
      node: { __typename?: "File"; id: string; originalName?: string | null };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type LibraryFileFragment = {
  __typename?: "File";
  id: string;
  provider: FileProvider;
  url: string;
  originUrl: string;
  mimeType?: string | null;
  ext?: string | null;
  sizeBytes: string;
  originalName?: string | null;
  durationMs?: number | null;
  altText?: string | null;
  mediaType: MediaType;
  thumbhash?: string | null;
  processingStatus: MediaProcessingStatus;
  processingError?: string | null;
  processedAt?: string | null;
  isProcessed: boolean;
  sourceUrl?: string | null;
  meta?: unknown | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  deletionState: string;
  deletionErrorCode?: string | null;
  lastDeletionError?: string | null;
  failedAt?: string | null;
  dimensions?: { __typename?: "MediaDimensions"; width: number; height: number } | null;
  previewFile?: { __typename?: "File"; id: string } | null;
  sources: Array<{
    __typename?: "MediaSource";
    kind: string;
    format: string;
    sortOrder: number;
    sourceFile: { __typename?: "File"; id: string };
  }>;
  s3Data?: {
    __typename?: "S3ObjectData";
    bucketId: string;
    objectKey: string;
    etag?: string | null;
    storageClass: string;
  } | null;
  externalData?: {
    __typename?: "ExternalMediaData";
    externalId: string;
    providerMeta?: unknown | null;
  } | null;
  usage: {
    __typename?: "FileUsageSummary";
    totalCount: number;
    fileActive: boolean;
    byEntity: Array<{ __typename?: "FileUsageCount"; entityType: string; count: number }>;
  };
};

export type LibraryFileReadQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type LibraryFileReadQuery = {
  __typename?: "Query";
  file?: {
    __typename?: "File";
    id: string;
    provider: FileProvider;
    url: string;
    originUrl: string;
    mimeType?: string | null;
    ext?: string | null;
    sizeBytes: string;
    originalName?: string | null;
    durationMs?: number | null;
    altText?: string | null;
    mediaType: MediaType;
    thumbhash?: string | null;
    processingStatus: MediaProcessingStatus;
    processingError?: string | null;
    processedAt?: string | null;
    isProcessed: boolean;
    sourceUrl?: string | null;
    meta?: unknown | null;
    createdAt: string;
    updatedAt: string;
    deletedAt?: string | null;
    deletionState: string;
    deletionErrorCode?: string | null;
    lastDeletionError?: string | null;
    failedAt?: string | null;
    dimensions?: { __typename?: "MediaDimensions"; width: number; height: number } | null;
    previewFile?: { __typename?: "File"; id: string } | null;
    sources: Array<{
      __typename?: "MediaSource";
      kind: string;
      format: string;
      sortOrder: number;
      sourceFile: { __typename?: "File"; id: string };
    }>;
    s3Data?: {
      __typename?: "S3ObjectData";
      bucketId: string;
      objectKey: string;
      etag?: string | null;
      storageClass: string;
    } | null;
    externalData?: {
      __typename?: "ExternalMediaData";
      externalId: string;
      providerMeta?: unknown | null;
    } | null;
    usage: {
      __typename?: "FileUsageSummary";
      totalCount: number;
      fileActive: boolean;
      byEntity: Array<{ __typename?: "FileUsageCount"; entityType: string; count: number }>;
    };
  } | null;
};

export type LibraryFileDeliveryQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
  transform?: InputMaybe<ImageTransformInput>;
  country?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type LibraryFileDeliveryQuery = {
  __typename?: "Query";
  file?: { __typename?: "File"; url: string; originUrl: string } | null;
};

export type LibraryFilesQueryVariables = Exact<{
  state?: InputMaybe<FileStateScope>;
  where?: InputMaybe<FileWhereInput>;
}>;

export type LibraryFilesQuery = {
  __typename?: "Query";
  files: {
    __typename?: "FileConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "FileEdge";
      node: {
        __typename?: "File";
        id: string;
        provider: FileProvider;
        url: string;
        originUrl: string;
        mimeType?: string | null;
        ext?: string | null;
        sizeBytes: string;
        originalName?: string | null;
        durationMs?: number | null;
        altText?: string | null;
        mediaType: MediaType;
        thumbhash?: string | null;
        processingStatus: MediaProcessingStatus;
        processingError?: string | null;
        processedAt?: string | null;
        isProcessed: boolean;
        sourceUrl?: string | null;
        meta?: unknown | null;
        createdAt: string;
        updatedAt: string;
        deletedAt?: string | null;
        deletionState: string;
        deletionErrorCode?: string | null;
        lastDeletionError?: string | null;
        failedAt?: string | null;
        dimensions?: { __typename?: "MediaDimensions"; width: number; height: number } | null;
        previewFile?: { __typename?: "File"; id: string } | null;
        sources: Array<{
          __typename?: "MediaSource";
          kind: string;
          format: string;
          sortOrder: number;
          sourceFile: { __typename?: "File"; id: string };
        }>;
        s3Data?: {
          __typename?: "S3ObjectData";
          bucketId: string;
          objectKey: string;
          etag?: string | null;
          storageClass: string;
        } | null;
        externalData?: {
          __typename?: "ExternalMediaData";
          externalId: string;
          providerMeta?: unknown | null;
        } | null;
        usage: {
          __typename?: "FileUsageSummary";
          totalCount: number;
          fileActive: boolean;
          byEntity: Array<{ __typename?: "FileUsageCount"; entityType: string; count: number }>;
        };
      };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type LibraryFileCreateMutationVariables = Exact<{
  input: FileCreateInput;
}>;

export type LibraryFileCreateMutation = {
  __typename?: "Mutation";
  fileCreate: {
    __typename?: "FileCreatePayload";
    file?: {
      __typename?: "File";
      id: string;
      provider: FileProvider;
      url: string;
      originUrl: string;
      mimeType?: string | null;
      ext?: string | null;
      sizeBytes: string;
      originalName?: string | null;
      durationMs?: number | null;
      altText?: string | null;
      mediaType: MediaType;
      thumbhash?: string | null;
      processingStatus: MediaProcessingStatus;
      processingError?: string | null;
      processedAt?: string | null;
      isProcessed: boolean;
      sourceUrl?: string | null;
      meta?: unknown | null;
      createdAt: string;
      updatedAt: string;
      deletedAt?: string | null;
      deletionState: string;
      deletionErrorCode?: string | null;
      lastDeletionError?: string | null;
      failedAt?: string | null;
      dimensions?: { __typename?: "MediaDimensions"; width: number; height: number } | null;
      previewFile?: { __typename?: "File"; id: string } | null;
      sources: Array<{
        __typename?: "MediaSource";
        kind: string;
        format: string;
        sortOrder: number;
        sourceFile: { __typename?: "File"; id: string };
      }>;
      s3Data?: {
        __typename?: "S3ObjectData";
        bucketId: string;
        objectKey: string;
        etag?: string | null;
        storageClass: string;
      } | null;
      externalData?: {
        __typename?: "ExternalMediaData";
        externalId: string;
        providerMeta?: unknown | null;
      } | null;
      usage: {
        __typename?: "FileUsageSummary";
        totalCount: number;
        fileActive: boolean;
        byEntity: Array<{ __typename?: "FileUsageCount"; entityType: string; count: number }>;
      };
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type LibraryFileUpdateMutationVariables = Exact<{
  fileId: Scalars["ID"]["input"];
  operations: FileUpdateInput;
}>;

export type LibraryFileUpdateMutation = {
  __typename?: "Mutation";
  fileUpdate: {
    __typename?: "FileUpdatePayload";
    file?: {
      __typename?: "File";
      id: string;
      provider: FileProvider;
      url: string;
      originUrl: string;
      mimeType?: string | null;
      ext?: string | null;
      sizeBytes: string;
      originalName?: string | null;
      durationMs?: number | null;
      altText?: string | null;
      mediaType: MediaType;
      thumbhash?: string | null;
      processingStatus: MediaProcessingStatus;
      processingError?: string | null;
      processedAt?: string | null;
      isProcessed: boolean;
      sourceUrl?: string | null;
      meta?: unknown | null;
      createdAt: string;
      updatedAt: string;
      deletedAt?: string | null;
      deletionState: string;
      deletionErrorCode?: string | null;
      lastDeletionError?: string | null;
      failedAt?: string | null;
      dimensions?: { __typename?: "MediaDimensions"; width: number; height: number } | null;
      previewFile?: { __typename?: "File"; id: string } | null;
      sources: Array<{
        __typename?: "MediaSource";
        kind: string;
        format: string;
        sortOrder: number;
        sourceFile: { __typename?: "File"; id: string };
      }>;
      s3Data?: {
        __typename?: "S3ObjectData";
        bucketId: string;
        objectKey: string;
        etag?: string | null;
        storageClass: string;
      } | null;
      externalData?: {
        __typename?: "ExternalMediaData";
        externalId: string;
        providerMeta?: unknown | null;
      } | null;
      usage: {
        __typename?: "FileUsageSummary";
        totalCount: number;
        fileActive: boolean;
        byEntity: Array<{ __typename?: "FileUsageCount"; entityType: string; count: number }>;
      };
    } | null;
    operationResults: Array<{
      __typename?: "FileOperationResult";
      type: FileOperationType;
      applied: boolean;
      entityId?: string | null;
      source?: {
        __typename?: "MediaSource";
        kind: string;
        format: string;
        sortOrder: number;
        sourceFile: { __typename?: "File"; id: string };
      } | null;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type LibraryFileDeleteMutationVariables = Exact<{
  fileId: Scalars["ID"]["input"];
  permanent?: InputMaybe<Scalars["Boolean"]["input"]>;
}>;

export type LibraryFileDeleteMutation = {
  __typename?: "Mutation";
  fileDelete: {
    __typename?: "FileDeletePayload";
    deletedFileId?: string | null;
    usage?: {
      __typename?: "FileUsageSummary";
      totalCount: number;
      fileActive: boolean;
      byEntity: Array<{ __typename?: "FileUsageCount"; entityType: string; count: number }>;
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type ProfileAvatarUploadMutationVariables = Exact<{
  input: FileUploadInput;
}>;

export type ProfileAvatarUploadMutation = {
  __typename?: "Mutation";
  profileAvatarUpload: {
    __typename?: "FileUploadPayload";
    file?: { __typename?: "File"; id: string; originUrl: string; mimeType?: string | null } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type OrganizationLogoUploadMutationVariables = Exact<{
  input: FileUploadInput;
}>;

export type OrganizationLogoUploadMutation = {
  __typename?: "Mutation";
  organizationLogoUpload: {
    __typename?: "FileUploadPayload";
    file?: { __typename?: "File"; id: string; originUrl: string; mimeType?: string | null } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type UploadFromUrlMutationVariables = Exact<{
  input: FileUploadFromUrlInput;
}>;

export type UploadFromUrlMutation = {
  __typename?: "Mutation";
  fileUploadFromUrl: {
    __typename?: "FileUploadFromUrlPayload";
    job?: {
      __typename?: "FileUploadFromUrlJob";
      id: string;
      status: FileUploadFromUrlJobStatus;
      finishedAt?: string | null;
      totalCount: number;
      completedCount: number;
      succeededCount: number;
      failedCount: number;
      items: Array<{
        __typename?: "FileUploadFromUrlItem";
        position: number;
        sourceUrl: string;
        status: FileUploadFromUrlItemStatus;
        file?: { __typename?: "File"; id: string } | null;
        userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
      }>;
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type UploadFromUrlJobQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type UploadFromUrlJobQuery = {
  __typename?: "Query";
  fileUploadFromUrlJob?: {
    __typename?: "FileUploadFromUrlJob";
    id: string;
    status: FileUploadFromUrlJobStatus;
    finishedAt?: string | null;
    totalCount: number;
    completedCount: number;
    succeededCount: number;
    failedCount: number;
    items: Array<{
      __typename?: "FileUploadFromUrlItem";
      position: number;
      sourceUrl: string;
      status: FileUploadFromUrlItemStatus;
      file?: { __typename?: "File"; id: string } | null;
      userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
    }>;
  } | null;
};

export type UploadJobFragment = {
  __typename?: "FileUploadFromUrlJob";
  id: string;
  status: FileUploadFromUrlJobStatus;
  finishedAt?: string | null;
  totalCount: number;
  completedCount: number;
  succeededCount: number;
  failedCount: number;
  items: Array<{
    __typename?: "FileUploadFromUrlItem";
    position: number;
    sourceUrl: string;
    status: FileUploadFromUrlItemStatus;
    file?: { __typename?: "File"; id: string } | null;
    userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
  }>;
};

export type OrganizationLogoQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type OrganizationLogoQuery = {
  __typename?: "Query";
  organization?: {
    __typename?: "Organization";
    logo?: { __typename?: "File"; id: string; originUrl: string } | null;
  } | null;
};

export type MigrationUploadMutationVariables = Exact<{
  input: FileCreateInput;
}>;

export type MigrationUploadMutation = {
  __typename?: "Mutation";
  fileCreate: {
    __typename?: "FileCreatePayload";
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

export type MigrationNotificationChannelMutationVariables = Exact<{
  operations: NotificationConfigurationUpdateInput;
}>;

export type MigrationNotificationChannelMutation = {
  __typename?: "Mutation";
  notificationConfigurationUpdate: {
    __typename?: "NotificationConfigurationUpdatePayload";
    operationResults: Array<{
      __typename?: "NotificationConfigurationOperationResult";
      applied: boolean;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type NotificationDefinitionChildrenQueryVariables = Exact<{
  first: LocaleCode;
  second: LocaleCode;
}>;

export type NotificationDefinitionChildrenQuery = {
  __typename?: "Query";
  notificationDefinitions: Array<{
    __typename?: "NotificationDefinition";
    key: string;
    defaultChannels: Array<NotificationChannel>;
    channelSettings: Array<{
      __typename?: "NotificationChannelSetting";
      definitionKey: string;
      channel: NotificationChannel;
      enabled: boolean;
    }>;
    first: {
      __typename?: "NotificationEffectiveTemplate";
      key: string;
      channel: NotificationChannel;
      locale: LocaleCode;
      source: string;
      bodyTemplate: string;
    };
    second: {
      __typename?: "NotificationEffectiveTemplate";
      key: string;
      channel: NotificationChannel;
      locale: LocaleCode;
      source: string;
      bodyTemplate: string;
    };
  }>;
};

export type InactiveProjectNotificationsMutationVariables = Exact<{ [key: string]: never }>;

export type InactiveProjectNotificationsMutation = {
  __typename?: "Mutation";
  notificationSendTest: {
    __typename?: "NotificationSendTestPayload";
    workflow?: { __typename?: "NotificationWorkflowPayload"; accepted: boolean } | null;
    userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null; message: string }>;
  };
};

export type InactiveProjectPreviewQueryVariables = Exact<{ [key: string]: never }>;

export type InactiveProjectPreviewQuery = {
  __typename?: "Query";
  notificationPreview: {
    __typename?: "NotificationPreviewPayload";
    preview?: { __typename?: "NotificationPreview"; text: string } | null;
    userErrors: Array<{ __typename?: "GenericUserError"; code?: string | null; message: string }>;
  };
};

export type NotificationDraftQueryVariables = Exact<{
  key: Scalars["String"]["input"];
  body: Scalars["String"]["input"];
}>;

export type NotificationDraftQuery = {
  __typename?: "Query";
  notificationPreview: {
    __typename?: "NotificationPreviewPayload";
    preview?: {
      __typename?: "NotificationPreview";
      html?: string | null;
      subject?: string | null;
    } | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
    }>;
  };
};

export type NotificationSettingsQueryVariables = Exact<{
  key: Scalars["String"]["input"];
}>;

export type NotificationSettingsQuery = {
  __typename?: "Query";
  notificationDefinitions: Array<{
    __typename?: "NotificationDefinition";
    key: string;
    channelSettings: Array<{
      __typename?: "NotificationChannelSetting";
      definitionKey: string;
      channel: NotificationChannel;
      enabled: boolean;
    }>;
    email: {
      __typename?: "NotificationEffectiveTemplate";
      key: string;
      channel: NotificationChannel;
      locale: LocaleCode;
      revisionId?: string | null;
      bodyTemplate: string;
    };
    sms: {
      __typename?: "NotificationEffectiveTemplate";
      key: string;
      channel: NotificationChannel;
      locale: LocaleCode;
      revisionId?: string | null;
      bodyTemplate: string;
    };
  }>;
};

export type CountMembersQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
  after?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type CountMembersQuery = {
  __typename?: "Query";
  organization?: {
    __typename?: "Organization";
    roster: { __typename?: "OrganizationMemberConnection"; totalCount: number };
  } | null;
};

export type OrganizationDeleteMutationVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
  handle: Scalars["String"]["input"];
  commandKey: Scalars["String"]["input"];
}>;

export type OrganizationDeleteMutation = {
  __typename?: "Mutation";
  organizationDelete: {
    __typename?: "OrganizationDeletePayload";
    organizationId?: string | null;
    state?: string | null;
    requestId?: string | null;
    cutoffAt?: string | null;
    purgeDeadlineAt?: string | null;
    lifecycleGeneration?: number | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type OrganizationVisibilityQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
}>;

export type OrganizationVisibilityQuery = {
  __typename?: "Query";
  organization?: { __typename?: "Organization"; id: string; name: string } | null;
  organizations: {
    __typename?: "OrganizationConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "OrganizationEdge";
      node: { __typename?: "Organization"; id: string };
    }>;
  };
};

export type OrganizationsPageQueryVariables = Exact<{
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  where?: InputMaybe<OrganizationWhereInput>;
  orderBy?: InputMaybe<Array<OrganizationOrderByInput> | OrganizationOrderByInput>;
}>;

export type OrganizationsPageQuery = {
  __typename?: "Query";
  organizations: {
    __typename?: "OrganizationConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "OrganizationEdge";
      cursor: string;
      node: { __typename?: "Organization"; id: string; name: string; displayName: string };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type RosterQueryVariables = Exact<{
  id: Scalars["ID"]["input"];
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type RosterQuery = {
  __typename?: "Query";
  organization?: {
    __typename?: "Organization";
    id: string;
    displayName: string;
    members: {
      __typename?: "OrganizationMemberConnection";
      totalCount: number;
      edges: Array<{
        __typename?: "OrganizationMemberEdge";
        cursor: string;
        node: {
          __typename?: "OrganizationMember";
          id: string;
          isOwner: boolean;
          user: { __typename?: "User"; id: string };
        };
      }>;
      pageInfo: {
        __typename?: "PageInfo";
        startCursor?: string | null;
        endCursor?: string | null;
        hasNextPage: boolean;
        hasPreviousPage: boolean;
      };
    };
    membership: {
      __typename?: "Membership";
      domain: string;
      members: Array<{
        __typename?: "Member";
        id: string;
        role: string;
        user: { __typename?: "User"; id: string };
      }>;
      roles: Array<{ __typename?: "Role"; name: string }>;
    };
  } | null;
};

export type UpdateMembersMutationVariables = Exact<{
  id: Scalars["ID"]["input"];
  operations: OrganizationUpdateInput;
}>;

export type UpdateMembersMutation = {
  __typename?: "Mutation";
  organizationUpdate: {
    __typename?: "OrganizationUpdatePayload";
    organization?: { __typename?: "Organization"; id: string; displayName: string } | null;
    operationResults: Array<{
      __typename?: "OrganizationOperationResult";
      type: OrganizationOperationType;
      applied: boolean;
      entityId?: string | null;
      member?: {
        __typename?: "Member";
        id: string;
        role: string;
        grantedAt: string;
        user: { __typename?: "User"; id: string };
        grantedBy?: { __typename?: "User"; id: string } | null;
      } | null;
      errors: Array<{
        __typename?: "GenericUserError";
        code?: string | null;
        field?: Array<string> | null;
        message: string;
      }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type AliasedProjectPageQueryVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
  first?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type AliasedProjectPageQuery = {
  __typename?: "Query";
  list: { __typename?: "ProjectConnection"; totalCount: number };
};

export type ProjectCreateMutationVariables = Exact<{
  input: ProjectCreateInput;
}>;

export type ProjectCreateMutation = {
  __typename?: "Mutation";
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

export type CurrentProjectQueryVariables = Exact<{ [key: string]: never }>;

export type CurrentProjectQuery = {
  __typename?: "Query";
  currentProject?: {
    __typename?: "Project";
    id: string;
    name: string;
    displayName: string;
    status: ProjectStatus;
    organization?: { __typename?: "Organization"; id: string } | null;
    membership: { __typename?: "Membership"; domain: string };
  } | null;
};

export type ProjectDeleteMutationVariables = Exact<{
  projectId: Scalars["ID"]["input"];
  commandKey: Scalars["String"]["input"];
}>;

export type ProjectDeleteMutation = {
  __typename?: "Mutation";
  projectDelete: {
    __typename?: "ProjectDeletePayload";
    projectId?: string | null;
    state?: string | null;
    requestId?: string | null;
    cutoffAt?: string | null;
    purgeDeadlineAt?: string | null;
    lifecycleGeneration?: number | null;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export type ProjectAssignmentsQueryVariables = Exact<{ [key: string]: never }>;

export type ProjectAssignmentsQuery = {
  __typename?: "Query";
  currentProject?: {
    __typename?: "Project";
    membership: {
      __typename?: "Membership";
      domain: string;
      roles: Array<{ __typename?: "Role"; name: string }>;
      members: Array<{
        __typename?: "Member";
        id: string;
        role: string;
        user: { __typename?: "User"; id: string };
      }>;
    };
  } | null;
};

export type ProjectPageQueryVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type ProjectPageQuery = {
  __typename?: "Query";
  projects: {
    __typename?: "ProjectConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "ProjectEdge";
      cursor: string;
      node: { __typename?: "Project"; id: string };
    }>;
    pageInfo: {
      __typename?: "PageInfo";
      hasNextPage: boolean;
      hasPreviousPage: boolean;
      startCursor?: string | null;
      endCursor?: string | null;
    };
  };
};

export type ProjectProfileQueryVariables = Exact<{ [key: string]: never }>;

export type ProjectProfileQuery = {
  __typename?: "Query";
  currentProject?: {
    __typename?: "Project";
    id: string;
    name: string;
    displayName: string;
    status: ProjectStatus;
    createdAt: string;
    updatedAt: string;
    organization?: { __typename?: "Organization"; id: string; name: string } | null;
    membership: { __typename?: "Membership"; domain: string };
  } | null;
};

export type ProjectsQueryVariables = Exact<{
  organizationId: Scalars["ID"]["input"];
}>;

export type ProjectsQuery = {
  __typename?: "Query";
  projects: {
    __typename?: "ProjectConnection";
    totalCount: number;
    edges: Array<{
      __typename?: "ProjectEdge";
      node: { __typename?: "Project"; id: string; name: string; displayName: string };
    }>;
  };
};

export type ProjectUpdateMutationVariables = Exact<{
  projectId: Scalars["ID"]["input"];
  operations: ProjectUpdateInput;
}>;

export type ProjectUpdateMutation = {
  __typename?: "Mutation";
  projectUpdate: {
    __typename?: "ProjectUpdatePayload";
    project?: { __typename?: "Project"; id: string; name: string; displayName: string } | null;
    operationResults: Array<{
      __typename?: "ProjectUpdateOperationResult";
      applied: boolean;
      type: ProjectUpdateOperationType;
      entityId?: string | null;
      errors: Array<{ __typename?: "GenericUserError"; code?: string | null }>;
    }>;
    userErrors: Array<{
      __typename?: "GenericUserError";
      code?: string | null;
      field?: Array<string> | null;
      message: string;
    }>;
  };
};

export const HistoryEntryFragmentDoc = {
  kind: "Document",
  definitions: [
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "HistoryEntry" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "AuditEntry" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "eventId" } },
          { kind: "Field", name: { kind: "Name", value: "sequence" } },
          { kind: "Field", name: { kind: "Name", value: "eventType" } },
          { kind: "Field", name: { kind: "Name", value: "occurredAt" } },
          { kind: "Field", name: { kind: "Name", value: "recordedAt" } },
          { kind: "Field", name: { kind: "Name", value: "action" } },
          { kind: "Field", name: { kind: "Name", value: "command" } },
          { kind: "Field", name: { kind: "Name", value: "scope" } },
          { kind: "Field", name: { kind: "Name", value: "commandId" } },
          { kind: "Field", name: { kind: "Name", value: "groupId" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "aggregate" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "type" } },
                { kind: "Field", name: { kind: "Name", value: "id" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "actor" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "type" } },
                { kind: "Field", name: { kind: "Name", value: "id" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "user" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "firstName" } },
                      { kind: "Field", name: { kind: "Name", value: "lastName" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "avatar" },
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
          {
            kind: "Field",
            name: { kind: "Name", value: "applications" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "groupId" } },
                { kind: "Field", name: { kind: "Name", value: "positions" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "subject" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                    ],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "appliedAt" } },
                { kind: "Field", name: { kind: "Name", value: "applicationSequence" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "operations" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "position" } },
                { kind: "Field", name: { kind: "Name", value: "type" } },
                { kind: "Field", name: { kind: "Name", value: "action" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "target" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "changes" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "path" } },
                      { kind: "Field", name: { kind: "Name", value: "kind" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "before" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "state" } },
                            { kind: "Field", name: { kind: "Name", value: "value" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "after" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "state" } },
                            { kind: "Field", name: { kind: "Name", value: "value" } },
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
            name: { kind: "Name", value: "source" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "service" } },
                { kind: "Field", name: { kind: "Name", value: "workflowId" } },
                { kind: "Field", name: { kind: "Name", value: "correlationId" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<HistoryEntryFragment, unknown>;
export const AccessRoleFragmentDoc = {
  kind: "Document",
  definitions: [
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "AccessRole" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "Role" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "domain" } },
          { kind: "Field", name: { kind: "Name", value: "name" } },
          { kind: "Field", name: { kind: "Name", value: "displayName" } },
          { kind: "Field", name: { kind: "Name", value: "description" } },
          { kind: "Field", name: { kind: "Name", value: "isSystem" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "permissions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "resource" } },
                { kind: "Field", name: { kind: "Name", value: "actions" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<AccessRoleFragment, unknown>;
export const ApplicationProfileFragmentDoc = {
  kind: "Document",
  definitions: [
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "ApplicationProfile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "Application" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "organizationId" } },
          { kind: "Field", name: { kind: "Name", value: "name" } },
          { kind: "Field", name: { kind: "Name", value: "displayName" } },
          { kind: "Field", name: { kind: "Name", value: "description" } },
          { kind: "Field", name: { kind: "Name", value: "status" } },
          { kind: "Field", name: { kind: "Name", value: "revision" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "archivedAt" } },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ApplicationProfileFragment, unknown>;
export const UserProfileFragmentDoc = {
  kind: "Document",
  definitions: [
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "UserProfile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "User" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "email" } },
          { kind: "Field", name: { kind: "Name", value: "emailVerified" } },
          { kind: "Field", name: { kind: "Name", value: "firstName" } },
          { kind: "Field", name: { kind: "Name", value: "lastName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "avatar" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "locale" } },
          { kind: "Field", name: { kind: "Name", value: "isForbidden" } },
          { kind: "Field", name: { kind: "Name", value: "isDeleted" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProfileComplete" } },
        ],
      },
    },
  ],
} as unknown as DocumentNode<UserProfileFragment, unknown>;
export const LibraryFileFragmentDoc = {
  kind: "Document",
  definitions: [
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "LibraryFile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "File" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "provider" } },
          { kind: "Field", name: { kind: "Name", value: "url" } },
          { kind: "Field", name: { kind: "Name", value: "originUrl" } },
          { kind: "Field", name: { kind: "Name", value: "mimeType" } },
          { kind: "Field", name: { kind: "Name", value: "ext" } },
          { kind: "Field", name: { kind: "Name", value: "sizeBytes" } },
          { kind: "Field", name: { kind: "Name", value: "originalName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "dimensions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "width" } },
                { kind: "Field", name: { kind: "Name", value: "height" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "durationMs" } },
          { kind: "Field", name: { kind: "Name", value: "altText" } },
          { kind: "Field", name: { kind: "Name", value: "mediaType" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "previewFile" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "thumbhash" } },
          { kind: "Field", name: { kind: "Name", value: "processingStatus" } },
          { kind: "Field", name: { kind: "Name", value: "processingError" } },
          { kind: "Field", name: { kind: "Name", value: "processedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProcessed" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "sources" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "sourceFile" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "kind" } },
                { kind: "Field", name: { kind: "Name", value: "format" } },
                { kind: "Field", name: { kind: "Name", value: "sortOrder" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
          { kind: "Field", name: { kind: "Name", value: "meta" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletionState" } },
          { kind: "Field", name: { kind: "Name", value: "deletionErrorCode" } },
          { kind: "Field", name: { kind: "Name", value: "lastDeletionError" } },
          { kind: "Field", name: { kind: "Name", value: "failedAt" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "s3Data" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "bucketId" } },
                { kind: "Field", name: { kind: "Name", value: "objectKey" } },
                { kind: "Field", name: { kind: "Name", value: "etag" } },
                { kind: "Field", name: { kind: "Name", value: "storageClass" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "externalData" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "externalId" } },
                { kind: "Field", name: { kind: "Name", value: "providerMeta" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "usage" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                { kind: "Field", name: { kind: "Name", value: "fileActive" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "byEntity" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "entityType" } },
                      { kind: "Field", name: { kind: "Name", value: "count" } },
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
} as unknown as DocumentNode<LibraryFileFragment, unknown>;
export const UploadJobFragmentDoc = {
  kind: "Document",
  definitions: [
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "UploadJob" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "FileUploadFromUrlJob" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "status" } },
          { kind: "Field", name: { kind: "Name", value: "finishedAt" } },
          { kind: "Field", name: { kind: "Name", value: "totalCount" } },
          { kind: "Field", name: { kind: "Name", value: "completedCount" } },
          { kind: "Field", name: { kind: "Name", value: "succeededCount" } },
          { kind: "Field", name: { kind: "Name", value: "failedCount" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "items" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "position" } },
                { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
                { kind: "Field", name: { kind: "Name", value: "status" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "file" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<UploadJobFragment, unknown>;
export const AppInstallationAdministrationDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "AppInstallationAdministration" },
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
                { kind: "Field", name: { kind: "Name", value: "configuration" } },
                { kind: "Field", name: { kind: "Name", value: "configuredSecretNames" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "capabilities" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "capability" } }],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "readiness" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "capability" } },
                      { kind: "Field", name: { kind: "Name", value: "status" } },
                      { kind: "Field", name: { kind: "Name", value: "reasonCode" } },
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
} as unknown as DocumentNode<
  AppInstallationAdministrationQuery,
  AppInstallationAdministrationQueryVariables
>;
export const AppReadinessCheckDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "AppReadinessCheck" },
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
            name: { kind: "Name", value: "appInstallationCheckReadiness" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "appInstallationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "readiness" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "capability" } },
                      { kind: "Field", name: { kind: "Name", value: "status" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<AppReadinessCheckMutation, AppReadinessCheckMutationVariables>;
export const AppInstallationChangeDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "AppInstallationChange" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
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
            type: {
              kind: "NamedType",
              name: { kind: "Name", value: "AppInstallationUpdateInput" },
            },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "appInstallationUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "appInstallationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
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
                  name: { kind: "Name", value: "appInstallation" },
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
                          selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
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
} as unknown as DocumentNode<AppInstallationChangeMutation, AppInstallationChangeMutationVariables>;
export const AppByCodeDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "AppByCode" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "code" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "apps" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "IntValue", value: "1" },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "code" },
                      value: {
                        kind: "ObjectValue",
                        fields: [
                          {
                            kind: "ObjectField",
                            name: { kind: "Name", value: "_eq" },
                            value: { kind: "Variable", name: { kind: "Name", value: "code" } },
                          },
                        ],
                      },
                    },
                  ],
                },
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
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "installation" },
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
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<AppByCodeQuery, AppByCodeQueryVariables>;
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
} as unknown as DocumentNode<MigrationInstallationQuery, MigrationInstallationQueryVariables>;
export const MigrationSmtpConfigurationDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "MigrationSmtpConfiguration" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: {
              kind: "NamedType",
              name: { kind: "Name", value: "SmtpConfigurationCreateInput" },
            },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "smtpConfigurationCreate" },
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
                  name: { kind: "Name", value: "smtpConfiguration" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "status" } }],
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
} as unknown as DocumentNode<
  MigrationSmtpConfigurationMutation,
  MigrationSmtpConfigurationMutationVariables
>;
export const SmtpCreateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "SmtpCreate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "name" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "smtpConfigurationCreate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "input" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "displayName" },
                      value: { kind: "Variable", name: { kind: "Name", value: "name" } },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "provider" },
                      value: { kind: "EnumValue", value: "CUSTOM" },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "host" },
                      value: { kind: "StringValue", value: "smtp.example.test", block: false },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "port" },
                      value: { kind: "IntValue", value: "587" },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "security" },
                      value: { kind: "EnumValue", value: "STARTTLS" },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "smtpConfiguration" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "displayName" } },
                      { kind: "Field", name: { kind: "Name", value: "status" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPassword" } },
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
} as unknown as DocumentNode<SmtpCreateMutation, SmtpCreateMutationVariables>;
export const SmtpDetailsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "SmtpDetails" },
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
            name: { kind: "Name", value: "smtpConfiguration" },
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
                { kind: "Field", name: { kind: "Name", value: "displayName" } },
                { kind: "Field", name: { kind: "Name", value: "status" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "smtpConfigurations" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "IntValue", value: "10" },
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
                            { kind: "Field", name: { kind: "Name", value: "status" } },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<SmtpDetailsQuery, SmtpDetailsQueryVariables>;
export const SmtpDisconnectDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "SmtpDisconnect" },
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
            name: { kind: "Name", value: "smtpConfigurationDelete" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "smtpConfigurationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "deletedSmtpConfigurationId" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "code" } },
                      { kind: "Field", name: { kind: "Name", value: "field" } },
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
} as unknown as DocumentNode<SmtpDisconnectMutation, SmtpDisconnectMutationVariables>;
export const SmtpEditAndActivateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "SmtpEditAndActivate" },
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
            name: { kind: "Name", value: "smtpConfigurationUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "smtpConfigurationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "operations" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "fields" },
                      value: {
                        kind: "ObjectValue",
                        fields: [
                          {
                            kind: "ObjectField",
                            name: { kind: "Name", value: "displayName" },
                            value: { kind: "StringValue", value: "Primary", block: false },
                          },
                        ],
                      },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "lifecycle" },
                      value: {
                        kind: "ObjectValue",
                        fields: [
                          {
                            kind: "ObjectField",
                            name: { kind: "Name", value: "action" },
                            value: { kind: "EnumValue", value: "ACTIVATE" },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "smtpConfiguration" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "displayName" } },
                      { kind: "Field", name: { kind: "Name", value: "status" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "errors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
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
} as unknown as DocumentNode<SmtpEditAndActivateMutation, SmtpEditAndActivateMutationVariables>;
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
} as unknown as DocumentNode<MigrationSmtpPresetsQuery, MigrationSmtpPresetsQueryVariables>;
export const ActivityDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "Activity" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "entityId" } },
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
            name: { kind: "Name", value: "auditActivityLog" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "entityId" },
                value: { kind: "Variable", name: { kind: "Name", value: "entityId" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "IntValue", value: "20" },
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
                            { kind: "Field", name: { kind: "Name", value: "__typename" } },
                            {
                              kind: "InlineFragment",
                              typeCondition: {
                                kind: "NamedType",
                                name: { kind: "Name", value: "AuditEntry" },
                              },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                  { kind: "Field", name: { kind: "Name", value: "command" } },
                                ],
                              },
                            },
                            {
                              kind: "InlineFragment",
                              typeCondition: {
                                kind: "NamedType",
                                name: { kind: "Name", value: "AuditComment" },
                              },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                  { kind: "Field", name: { kind: "Name", value: "message" } },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<ActivityQuery, ActivityQueryVariables>;
export const ActivityPageDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ActivityPage" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "entityId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "auditActivityLog" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "entityId" },
                value: { kind: "Variable", name: { kind: "Name", value: "entityId" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "last" },
                value: { kind: "Variable", name: { kind: "Name", value: "last" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "before" },
                value: { kind: "Variable", name: { kind: "Name", value: "before" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "canComment" } },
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
                            { kind: "Field", name: { kind: "Name", value: "__typename" } },
                            {
                              kind: "InlineFragment",
                              typeCondition: {
                                kind: "NamedType",
                                name: { kind: "Name", value: "AuditEntry" },
                              },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                  { kind: "Field", name: { kind: "Name", value: "eventId" } },
                                ],
                              },
                            },
                            {
                              kind: "InlineFragment",
                              typeCondition: {
                                kind: "NamedType",
                                name: { kind: "Name", value: "AuditComment" },
                              },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                  { kind: "Field", name: { kind: "Name", value: "message" } },
                                  { kind: "Field", name: { kind: "Name", value: "createdAt" } },
                                  {
                                    kind: "Field",
                                    name: { kind: "Name", value: "entity" },
                                    selectionSet: {
                                      kind: "SelectionSet",
                                      selections: [
                                        { kind: "Field", name: { kind: "Name", value: "type" } },
                                        { kind: "Field", name: { kind: "Name", value: "id" } },
                                      ],
                                    },
                                  },
                                  {
                                    kind: "Field",
                                    name: { kind: "Name", value: "author" },
                                    selectionSet: {
                                      kind: "SelectionSet",
                                      selections: [
                                        { kind: "Field", name: { kind: "Name", value: "type" } },
                                        { kind: "Field", name: { kind: "Name", value: "id" } },
                                      ],
                                    },
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<ActivityPageQuery, ActivityPageQueryVariables>;
export const ActorNameDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ActorName" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "profile" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "UserUpdateProfileInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "userUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "operations" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "profile" },
                      value: { kind: "Variable", name: { kind: "Name", value: "profile" } },
                    },
                  ],
                },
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
                      { kind: "Field", name: { kind: "Name", value: "firstName" } },
                      { kind: "Field", name: { kind: "Name", value: "lastName" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ActorNameMutation, ActorNameMutationVariables>;
export const AuditPageDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "AuditPage" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "AuditEntryWhereInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "auditEntries" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "last" },
                value: { kind: "Variable", name: { kind: "Name", value: "last" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "before" },
                value: { kind: "Variable", name: { kind: "Name", value: "before" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: { kind: "Variable", name: { kind: "Name", value: "where" } },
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
                            { kind: "Field", name: { kind: "Name", value: "action" } },
                            { kind: "Field", name: { kind: "Name", value: "command" } },
                            { kind: "Field", name: { kind: "Name", value: "occurredAt" } },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<AuditPageQuery, AuditPageQueryVariables>;
export const CommentDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "Comment" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "AuditCommentCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "auditCommentCreate" },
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
                  name: { kind: "Name", value: "comment" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "message" } },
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
} as unknown as DocumentNode<CommentMutation, CommentMutationVariables>;
export const CommentDetailsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "CommentDetails" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "AuditCommentCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "auditCommentCreate" },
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
                  name: { kind: "Name", value: "comment" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "message" } },
                      { kind: "Field", name: { kind: "Name", value: "createdAt" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "entity" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "type" } },
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "author" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "type" } },
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "user" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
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
} as unknown as DocumentNode<CommentDetailsMutation, CommentDetailsMutationVariables>;
export const HistoryDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "History" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "AuditEntryWhereInput" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "auditEntries" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "last" },
                value: { kind: "Variable", name: { kind: "Name", value: "last" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "before" },
                value: { kind: "Variable", name: { kind: "Name", value: "before" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: { kind: "Variable", name: { kind: "Name", value: "where" } },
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
                            {
                              kind: "FragmentSpread",
                              name: { kind: "Name", value: "HistoryEntry" },
                            },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "HistoryEntry" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "AuditEntry" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "eventId" } },
          { kind: "Field", name: { kind: "Name", value: "sequence" } },
          { kind: "Field", name: { kind: "Name", value: "eventType" } },
          { kind: "Field", name: { kind: "Name", value: "occurredAt" } },
          { kind: "Field", name: { kind: "Name", value: "recordedAt" } },
          { kind: "Field", name: { kind: "Name", value: "action" } },
          { kind: "Field", name: { kind: "Name", value: "command" } },
          { kind: "Field", name: { kind: "Name", value: "scope" } },
          { kind: "Field", name: { kind: "Name", value: "commandId" } },
          { kind: "Field", name: { kind: "Name", value: "groupId" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "aggregate" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "type" } },
                { kind: "Field", name: { kind: "Name", value: "id" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "actor" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "type" } },
                { kind: "Field", name: { kind: "Name", value: "id" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "user" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "firstName" } },
                      { kind: "Field", name: { kind: "Name", value: "lastName" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "avatar" },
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
          {
            kind: "Field",
            name: { kind: "Name", value: "applications" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "groupId" } },
                { kind: "Field", name: { kind: "Name", value: "positions" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "subject" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                    ],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "appliedAt" } },
                { kind: "Field", name: { kind: "Name", value: "applicationSequence" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "operations" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "position" } },
                { kind: "Field", name: { kind: "Name", value: "type" } },
                { kind: "Field", name: { kind: "Name", value: "action" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "target" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "changes" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "path" } },
                      { kind: "Field", name: { kind: "Name", value: "kind" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "before" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "state" } },
                            { kind: "Field", name: { kind: "Name", value: "value" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "after" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "state" } },
                            { kind: "Field", name: { kind: "Name", value: "value" } },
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
            name: { kind: "Name", value: "source" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "service" } },
                { kind: "Field", name: { kind: "Name", value: "workflowId" } },
                { kind: "Field", name: { kind: "Name", value: "correlationId" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<HistoryQuery, HistoryQueryVariables>;
export const OrganizationHistoryDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "OrganizationHistory" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "AuditEntryWhereInput" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "details" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "Boolean" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizationAuditEntries" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: { kind: "Variable", name: { kind: "Name", value: "where" } },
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
                            { kind: "Field", name: { kind: "Name", value: "eventId" } },
                            { kind: "Field", name: { kind: "Name", value: "eventType" } },
                            { kind: "Field", name: { kind: "Name", value: "scope" } },
                            { kind: "Field", name: { kind: "Name", value: "command" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "aggregate" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "type" } },
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                ],
                              },
                            },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "actor" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "type" } },
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                ],
                              },
                            },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "operations" },
                              directives: [
                                {
                                  kind: "Directive",
                                  name: { kind: "Name", value: "include" },
                                  arguments: [
                                    {
                                      kind: "Argument",
                                      name: { kind: "Name", value: "if" },
                                      value: {
                                        kind: "Variable",
                                        name: { kind: "Name", value: "details" },
                                      },
                                    },
                                  ],
                                },
                              ],
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "position" } },
                                  { kind: "Field", name: { kind: "Name", value: "type" } },
                                  {
                                    kind: "Field",
                                    name: { kind: "Name", value: "target" },
                                    selectionSet: {
                                      kind: "SelectionSet",
                                      selections: [
                                        { kind: "Field", name: { kind: "Name", value: "type" } },
                                        { kind: "Field", name: { kind: "Name", value: "id" } },
                                      ],
                                    },
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "totalCount" },
                  directives: [
                    {
                      kind: "Directive",
                      name: { kind: "Name", value: "include" },
                      arguments: [
                        {
                          kind: "Argument",
                          name: { kind: "Name", value: "if" },
                          value: { kind: "Variable", name: { kind: "Name", value: "details" } },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<OrganizationHistoryQuery, OrganizationHistoryQueryVariables>;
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
            name: { kind: "Name", value: "auditEntries" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "IntValue", value: "100" },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "targetId" },
                      value: { kind: "Variable", name: { kind: "Name", value: "targetId" } },
                    },
                  ],
                },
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
} as unknown as DocumentNode<TimelineQuery, TimelineQueryVariables>;
export const AccessRolesDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "AccessRoles" },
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
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "membership" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "roles" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "FragmentSpread", name: { kind: "Name", value: "AccessRole" } },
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
            name: { kind: "Name", value: "currentProject" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "membership" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "roles" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "FragmentSpread", name: { kind: "Name", value: "AccessRole" } },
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
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "AccessRole" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "Role" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "domain" } },
          { kind: "Field", name: { kind: "Name", value: "name" } },
          { kind: "Field", name: { kind: "Name", value: "displayName" } },
          { kind: "Field", name: { kind: "Name", value: "description" } },
          { kind: "Field", name: { kind: "Name", value: "isSystem" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "permissions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "resource" } },
                { kind: "Field", name: { kind: "Name", value: "actions" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<AccessRolesQuery, AccessRolesQueryVariables>;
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
} as unknown as DocumentNode<ApplicationCreateMutation, ApplicationCreateMutationVariables>;
export const ApplicationEnableDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ApplicationEnable" },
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
      ],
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
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "authenticationRealmEnabled" },
                      value: { kind: "BooleanValue", value: true },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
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
                            { kind: "Field", name: { kind: "Name", value: "field" } },
                            { kind: "Field", name: { kind: "Name", value: "message" } },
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
} as unknown as DocumentNode<ApplicationEnableMutation, ApplicationEnableMutationVariables>;
export const ApplicationPageDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ApplicationPage" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "by" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationLookupInput" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "ApplicationWhereInput" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "orderBy" } },
          type: {
            kind: "ListType",
            type: {
              kind: "NonNullType",
              type: { kind: "NamedType", name: { kind: "Name", value: "ApplicationOrderByInput" } },
            },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            alias: { kind: "Name", value: "apps" },
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: { kind: "Variable", name: { kind: "Name", value: "by" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "list" },
                  name: { kind: "Name", value: "applications" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "first" },
                      value: { kind: "Variable", name: { kind: "Name", value: "first" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "after" },
                      value: { kind: "Variable", name: { kind: "Name", value: "after" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "last" },
                      value: { kind: "Variable", name: { kind: "Name", value: "last" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "before" },
                      value: { kind: "Variable", name: { kind: "Name", value: "before" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "where" },
                      value: { kind: "Variable", name: { kind: "Name", value: "where" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "orderBy" },
                      value: { kind: "Variable", name: { kind: "Name", value: "orderBy" } },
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
                                  {
                                    kind: "FragmentSpread",
                                    name: { kind: "Name", value: "ApplicationProfile" },
                                  },
                                ],
                              },
                            },
                            { kind: "Field", name: { kind: "Name", value: "cursor" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "pageInfo" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                            { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                            { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                            { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "ApplicationProfile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "Application" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "organizationId" } },
          { kind: "Field", name: { kind: "Name", value: "name" } },
          { kind: "Field", name: { kind: "Name", value: "displayName" } },
          { kind: "Field", name: { kind: "Name", value: "description" } },
          { kind: "Field", name: { kind: "Name", value: "status" } },
          { kind: "Field", name: { kind: "Name", value: "revision" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "archivedAt" } },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ApplicationPageQuery, ApplicationPageQueryVariables>;
export const ApplicationByAliasDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ApplicationByAlias" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "by" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationLookupInput" } },
          },
        },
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
            alias: { kind: "Name", value: "apps" },
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: { kind: "Variable", name: { kind: "Name", value: "by" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "realm" },
                  name: { kind: "Name", value: "application" },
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
                      {
                        kind: "FragmentSpread",
                        name: { kind: "Name", value: "ApplicationProfile" },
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
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "ApplicationProfile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "Application" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "organizationId" } },
          { kind: "Field", name: { kind: "Name", value: "name" } },
          { kind: "Field", name: { kind: "Name", value: "displayName" } },
          { kind: "Field", name: { kind: "Name", value: "description" } },
          { kind: "Field", name: { kind: "Name", value: "status" } },
          { kind: "Field", name: { kind: "Name", value: "revision" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "archivedAt" } },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ApplicationByAliasQuery, ApplicationByAliasQueryVariables>;
export const ApplicationPageMemberCursorDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ApplicationPageMemberCursor" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "by" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationLookupInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: { kind: "Variable", name: { kind: "Name", value: "by" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "members" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "first" },
                      value: { kind: "IntValue", value: "1" },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "pageInfo" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<
  ApplicationPageMemberCursorQuery,
  ApplicationPageMemberCursorQueryVariables
>;
export const ApplicationRealmUsersDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ApplicationRealmUsers" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "by" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationLookupInput" } },
          },
        },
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
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: { kind: "Variable", name: { kind: "Name", value: "by" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "application" },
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
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "users" },
                        arguments: [
                          {
                            kind: "Argument",
                            name: { kind: "Name", value: "first" },
                            value: { kind: "IntValue", value: "10" },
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
                                        { kind: "Field", name: { kind: "Name", value: "email" } },
                                        {
                                          kind: "Field",
                                          name: { kind: "Name", value: "emailVerified" },
                                        },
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
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ApplicationRealmUsersQuery, ApplicationRealmUsersQueryVariables>;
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
                      { kind: "Field", name: { kind: "Name", value: "clientSecret" } },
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
} as unknown as DocumentNode<ApplicationUpdateMutation, ApplicationUpdateMutationVariables>;
export const ChangeOrganizationRolesDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ChangeOrganizationRoles" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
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
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationUpdateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizationUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "organizationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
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
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "position" } },
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "role" },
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
                        name: { kind: "Name", value: "errors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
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
} as unknown as DocumentNode<
  ChangeOrganizationRolesMutation,
  ChangeOrganizationRolesMutationVariables
>;
export const CheckAccessDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "CheckAccess" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "AuthorizeInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            alias: { kind: "Name", value: "check" },
            name: { kind: "Name", value: "authorizationCheck" },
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
                { kind: "Field", name: { kind: "Name", value: "allowed" } },
                { kind: "Field", name: { kind: "Name", value: "deniedReason" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<CheckAccessQuery, CheckAccessQueryVariables>;
export const CreateAccessRoleDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "CreateAccessRole" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "RoleCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizationUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "organizationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "operations" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "roles" },
                      value: {
                        kind: "ListValue",
                        values: [
                          {
                            kind: "ObjectValue",
                            fields: [
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "action" },
                                value: { kind: "EnumValue", value: "CREATE" },
                              },
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "create" },
                                value: { kind: "Variable", name: { kind: "Name", value: "input" } },
                              },
                            ],
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "position" } },
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "role" },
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
                        name: { kind: "Name", value: "errors" },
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
} as unknown as DocumentNode<CreateAccessRoleMutation, CreateAccessRoleMutationVariables>;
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
            name: { kind: "Name", value: "currentUser" },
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
} as unknown as DocumentNode<CurrentQuery, CurrentQueryVariables>;
export const DeleteAccessRoleDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "DeleteAccessRole" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "roleId" } },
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
            name: { kind: "Name", value: "organizationUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "organizationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "operations" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "roles" },
                      value: {
                        kind: "ListValue",
                        values: [
                          {
                            kind: "ObjectValue",
                            fields: [
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "action" },
                                value: { kind: "EnumValue", value: "DELETE" },
                              },
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "delete" },
                                value: {
                                  kind: "ObjectValue",
                                  fields: [
                                    {
                                      kind: "ObjectField",
                                      name: { kind: "Name", value: "roleId" },
                                      value: {
                                        kind: "Variable",
                                        name: { kind: "Name", value: "roleId" },
                                      },
                                    },
                                  ],
                                },
                              },
                            ],
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "position" } },
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "errors" },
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
} as unknown as DocumentNode<DeleteAccessRoleMutation, DeleteAccessRoleMutationVariables>;
export const LookupOrganizationDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "LookupOrganization" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "name" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            alias: { kind: "Name", value: "selected" },
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                },
              },
            ],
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
            alias: { kind: "Name", value: "named" },
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "name" },
                      value: { kind: "Variable", name: { kind: "Name", value: "name" } },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "id" } },
                { kind: "Field", name: { kind: "Name", value: "name" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<LookupOrganizationQuery, LookupOrganizationQueryVariables>;
export const OrganizationApplicationsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "OrganizationApplications" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "by" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationLookupInput" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "ApplicationWhereInput" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: { kind: "Variable", name: { kind: "Name", value: "by" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "id" } },
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "selected" },
                  name: { kind: "Name", value: "application" },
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
                      { kind: "Field", name: { kind: "Name", value: "name" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "applications" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "first" },
                      value: { kind: "IntValue", value: "10" },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "where" },
                      value: { kind: "Variable", name: { kind: "Name", value: "where" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "orderBy" },
                      value: {
                        kind: "ListValue",
                        values: [
                          {
                            kind: "ObjectValue",
                            fields: [
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "field" },
                                value: { kind: "EnumValue", value: "NAME" },
                              },
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "direction" },
                                value: { kind: "EnumValue", value: "asc" },
                              },
                            ],
                          },
                        ],
                      },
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
                                ],
                              },
                            },
                            { kind: "Field", name: { kind: "Name", value: "cursor" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "pageInfo" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                            { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                            { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                            { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<OrganizationApplicationsQuery, OrganizationApplicationsQueryVariables>;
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
} as unknown as DocumentNode<OrganizationCreateMutation, OrganizationCreateMutationVariables>;
export const UpdateAccessRoleDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "UpdateAccessRole" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "roleId" } },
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
            type: { kind: "NamedType", name: { kind: "Name", value: "RoleUpdateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizationUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "organizationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "operations" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "roles" },
                      value: {
                        kind: "ListValue",
                        values: [
                          {
                            kind: "ObjectValue",
                            fields: [
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "action" },
                                value: { kind: "EnumValue", value: "UPDATE" },
                              },
                              {
                                kind: "ObjectField",
                                name: { kind: "Name", value: "update" },
                                value: {
                                  kind: "ObjectValue",
                                  fields: [
                                    {
                                      kind: "ObjectField",
                                      name: { kind: "Name", value: "roleId" },
                                      value: {
                                        kind: "Variable",
                                        name: { kind: "Name", value: "roleId" },
                                      },
                                    },
                                    {
                                      kind: "ObjectField",
                                      name: { kind: "Name", value: "operations" },
                                      value: {
                                        kind: "Variable",
                                        name: { kind: "Name", value: "operations" },
                                      },
                                    },
                                  ],
                                },
                              },
                            ],
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "position" } },
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "role" },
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
                        name: { kind: "Name", value: "errors" },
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
} as unknown as DocumentNode<UpdateAccessRoleMutation, UpdateAccessRoleMutationVariables>;
export const UserProfileCurrentDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "UserProfileCurrent" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "currentUser" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "FragmentSpread", name: { kind: "Name", value: "UserProfile" } },
              ],
            },
          },
        ],
      },
    },
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "UserProfile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "User" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "email" } },
          { kind: "Field", name: { kind: "Name", value: "emailVerified" } },
          { kind: "Field", name: { kind: "Name", value: "firstName" } },
          { kind: "Field", name: { kind: "Name", value: "lastName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "avatar" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "locale" } },
          { kind: "Field", name: { kind: "Name", value: "isForbidden" } },
          { kind: "Field", name: { kind: "Name", value: "isDeleted" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProfileComplete" } },
        ],
      },
    },
  ],
} as unknown as DocumentNode<UserProfileCurrentQuery, UserProfileCurrentQueryVariables>;
export const UserProfileUpdateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "UserProfileUpdate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "profile" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "UserUpdateProfileInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "userUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "operations" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "profile" },
                      value: { kind: "Variable", name: { kind: "Name", value: "profile" } },
                    },
                  ],
                },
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
                      { kind: "FragmentSpread", name: { kind: "Name", value: "UserProfile" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "errors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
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
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "UserProfile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "User" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "email" } },
          { kind: "Field", name: { kind: "Name", value: "emailVerified" } },
          { kind: "Field", name: { kind: "Name", value: "firstName" } },
          { kind: "Field", name: { kind: "Name", value: "lastName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "avatar" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "locale" } },
          { kind: "Field", name: { kind: "Name", value: "isForbidden" } },
          { kind: "Field", name: { kind: "Name", value: "isDeleted" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProfileComplete" } },
        ],
      },
    },
  ],
} as unknown as DocumentNode<UserProfileUpdateMutation, UserProfileUpdateMutationVariables>;
export const UserAvatarUploadDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "UserAvatarUpload" },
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
            name: { kind: "Name", value: "profileAvatarUpload" },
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
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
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
} as unknown as DocumentNode<UserAvatarUploadMutation, UserAvatarUploadMutationVariables>;
export const ExternalFileDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ExternalFile" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "externalId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "name" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "url" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "fileCreate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "input" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "external" },
                      value: {
                        kind: "ObjectValue",
                        fields: [
                          {
                            kind: "ObjectField",
                            name: { kind: "Name", value: "provider" },
                            value: { kind: "EnumValue", value: "URL" },
                          },
                          {
                            kind: "ObjectField",
                            name: { kind: "Name", value: "externalId" },
                            value: {
                              kind: "Variable",
                              name: { kind: "Name", value: "externalId" },
                            },
                          },
                          {
                            kind: "ObjectField",
                            name: { kind: "Name", value: "url" },
                            value: { kind: "Variable", name: { kind: "Name", value: "url" } },
                          },
                          {
                            kind: "ObjectField",
                            name: { kind: "Name", value: "originalName" },
                            value: { kind: "Variable", name: { kind: "Name", value: "name" } },
                          },
                        ],
                      },
                    },
                  ],
                },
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
                      { kind: "Field", name: { kind: "Name", value: "provider" } },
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
                      { kind: "Field", name: { kind: "Name", value: "field" } },
                      { kind: "Field", name: { kind: "Name", value: "code" } },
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
} as unknown as DocumentNode<ExternalFileMutation, ExternalFileMutationVariables>;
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
} as unknown as DocumentNode<MigrationFileQuery, MigrationFileQueryVariables>;
export const MigrationFileSourcesDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "MigrationFileSources" },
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
                {
                  kind: "Field",
                  name: { kind: "Name", value: "sources" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "sourceFile" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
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
      },
    },
  ],
} as unknown as DocumentNode<MigrationFileSourcesQuery, MigrationFileSourcesQueryVariables>;
export const MigrationDeleteAttachedDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "MigrationDeleteAttached" },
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
            name: { kind: "Name", value: "fileDelete" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "fileId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "deletedFileId" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "usage" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                      { kind: "Field", name: { kind: "Name", value: "fileActive" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "byEntity" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "entityType" } },
                            { kind: "Field", name: { kind: "Name", value: "count" } },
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
                    selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<
  MigrationDeleteAttachedMutation,
  MigrationDeleteAttachedMutationVariables
>;
export const FilePageDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "FilePage" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "FileWhereInput" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "files" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "last" },
                value: { kind: "Variable", name: { kind: "Name", value: "last" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "before" },
                value: { kind: "Variable", name: { kind: "Name", value: "before" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: { kind: "Variable", name: { kind: "Name", value: "where" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "orderBy" },
                value: {
                  kind: "ListValue",
                  values: [
                    {
                      kind: "ObjectValue",
                      fields: [
                        {
                          kind: "ObjectField",
                          name: { kind: "Name", value: "field" },
                          value: { kind: "EnumValue", value: "originalName" },
                        },
                        {
                          kind: "ObjectField",
                          name: { kind: "Name", value: "direction" },
                          value: { kind: "EnumValue", value: "asc" },
                        },
                      ],
                    },
                    {
                      kind: "ObjectValue",
                      fields: [
                        {
                          kind: "ObjectField",
                          name: { kind: "Name", value: "field" },
                          value: { kind: "EnumValue", value: "createdAt" },
                        },
                        {
                          kind: "ObjectField",
                          name: { kind: "Name", value: "direction" },
                          value: { kind: "EnumValue", value: "desc" },
                        },
                      ],
                    },
                  ],
                },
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
                            { kind: "Field", name: { kind: "Name", value: "originalName" } },
                          ],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<FilePageQuery, FilePageQueryVariables>;
export const LibraryFileReadDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "LibraryFileRead" },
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
                { kind: "FragmentSpread", name: { kind: "Name", value: "LibraryFile" } },
              ],
            },
          },
        ],
      },
    },
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "LibraryFile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "File" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "provider" } },
          { kind: "Field", name: { kind: "Name", value: "url" } },
          { kind: "Field", name: { kind: "Name", value: "originUrl" } },
          { kind: "Field", name: { kind: "Name", value: "mimeType" } },
          { kind: "Field", name: { kind: "Name", value: "ext" } },
          { kind: "Field", name: { kind: "Name", value: "sizeBytes" } },
          { kind: "Field", name: { kind: "Name", value: "originalName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "dimensions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "width" } },
                { kind: "Field", name: { kind: "Name", value: "height" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "durationMs" } },
          { kind: "Field", name: { kind: "Name", value: "altText" } },
          { kind: "Field", name: { kind: "Name", value: "mediaType" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "previewFile" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "thumbhash" } },
          { kind: "Field", name: { kind: "Name", value: "processingStatus" } },
          { kind: "Field", name: { kind: "Name", value: "processingError" } },
          { kind: "Field", name: { kind: "Name", value: "processedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProcessed" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "sources" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "sourceFile" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "kind" } },
                { kind: "Field", name: { kind: "Name", value: "format" } },
                { kind: "Field", name: { kind: "Name", value: "sortOrder" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
          { kind: "Field", name: { kind: "Name", value: "meta" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletionState" } },
          { kind: "Field", name: { kind: "Name", value: "deletionErrorCode" } },
          { kind: "Field", name: { kind: "Name", value: "lastDeletionError" } },
          { kind: "Field", name: { kind: "Name", value: "failedAt" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "s3Data" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "bucketId" } },
                { kind: "Field", name: { kind: "Name", value: "objectKey" } },
                { kind: "Field", name: { kind: "Name", value: "etag" } },
                { kind: "Field", name: { kind: "Name", value: "storageClass" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "externalData" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "externalId" } },
                { kind: "Field", name: { kind: "Name", value: "providerMeta" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "usage" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                { kind: "Field", name: { kind: "Name", value: "fileActive" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "byEntity" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "entityType" } },
                      { kind: "Field", name: { kind: "Name", value: "count" } },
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
} as unknown as DocumentNode<LibraryFileReadQuery, LibraryFileReadQueryVariables>;
export const LibraryFileDeliveryDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "LibraryFileDelivery" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "transform" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "ImageTransformInput" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "country" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
      ],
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
                {
                  kind: "Field",
                  name: { kind: "Name", value: "url" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "transform" },
                      value: { kind: "Variable", name: { kind: "Name", value: "transform" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "country" },
                      value: { kind: "Variable", name: { kind: "Name", value: "country" } },
                    },
                  ],
                },
                { kind: "Field", name: { kind: "Name", value: "originUrl" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<LibraryFileDeliveryQuery, LibraryFileDeliveryQueryVariables>;
export const LibraryFilesDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "LibraryFiles" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "state" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "FileStateScope" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "FileWhereInput" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "files" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "IntValue", value: "50" },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: { kind: "Variable", name: { kind: "Name", value: "where" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "state" },
                value: { kind: "Variable", name: { kind: "Name", value: "state" } },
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
                            {
                              kind: "FragmentSpread",
                              name: { kind: "Name", value: "LibraryFile" },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "LibraryFile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "File" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "provider" } },
          { kind: "Field", name: { kind: "Name", value: "url" } },
          { kind: "Field", name: { kind: "Name", value: "originUrl" } },
          { kind: "Field", name: { kind: "Name", value: "mimeType" } },
          { kind: "Field", name: { kind: "Name", value: "ext" } },
          { kind: "Field", name: { kind: "Name", value: "sizeBytes" } },
          { kind: "Field", name: { kind: "Name", value: "originalName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "dimensions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "width" } },
                { kind: "Field", name: { kind: "Name", value: "height" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "durationMs" } },
          { kind: "Field", name: { kind: "Name", value: "altText" } },
          { kind: "Field", name: { kind: "Name", value: "mediaType" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "previewFile" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "thumbhash" } },
          { kind: "Field", name: { kind: "Name", value: "processingStatus" } },
          { kind: "Field", name: { kind: "Name", value: "processingError" } },
          { kind: "Field", name: { kind: "Name", value: "processedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProcessed" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "sources" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "sourceFile" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "kind" } },
                { kind: "Field", name: { kind: "Name", value: "format" } },
                { kind: "Field", name: { kind: "Name", value: "sortOrder" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
          { kind: "Field", name: { kind: "Name", value: "meta" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletionState" } },
          { kind: "Field", name: { kind: "Name", value: "deletionErrorCode" } },
          { kind: "Field", name: { kind: "Name", value: "lastDeletionError" } },
          { kind: "Field", name: { kind: "Name", value: "failedAt" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "s3Data" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "bucketId" } },
                { kind: "Field", name: { kind: "Name", value: "objectKey" } },
                { kind: "Field", name: { kind: "Name", value: "etag" } },
                { kind: "Field", name: { kind: "Name", value: "storageClass" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "externalData" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "externalId" } },
                { kind: "Field", name: { kind: "Name", value: "providerMeta" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "usage" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                { kind: "Field", name: { kind: "Name", value: "fileActive" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "byEntity" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "entityType" } },
                      { kind: "Field", name: { kind: "Name", value: "count" } },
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
} as unknown as DocumentNode<LibraryFilesQuery, LibraryFilesQueryVariables>;
export const LibraryFileCreateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "LibraryFileCreate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "FileCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "fileCreate" },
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
                      { kind: "FragmentSpread", name: { kind: "Name", value: "LibraryFile" } },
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
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "LibraryFile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "File" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "provider" } },
          { kind: "Field", name: { kind: "Name", value: "url" } },
          { kind: "Field", name: { kind: "Name", value: "originUrl" } },
          { kind: "Field", name: { kind: "Name", value: "mimeType" } },
          { kind: "Field", name: { kind: "Name", value: "ext" } },
          { kind: "Field", name: { kind: "Name", value: "sizeBytes" } },
          { kind: "Field", name: { kind: "Name", value: "originalName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "dimensions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "width" } },
                { kind: "Field", name: { kind: "Name", value: "height" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "durationMs" } },
          { kind: "Field", name: { kind: "Name", value: "altText" } },
          { kind: "Field", name: { kind: "Name", value: "mediaType" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "previewFile" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "thumbhash" } },
          { kind: "Field", name: { kind: "Name", value: "processingStatus" } },
          { kind: "Field", name: { kind: "Name", value: "processingError" } },
          { kind: "Field", name: { kind: "Name", value: "processedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProcessed" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "sources" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "sourceFile" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "kind" } },
                { kind: "Field", name: { kind: "Name", value: "format" } },
                { kind: "Field", name: { kind: "Name", value: "sortOrder" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
          { kind: "Field", name: { kind: "Name", value: "meta" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletionState" } },
          { kind: "Field", name: { kind: "Name", value: "deletionErrorCode" } },
          { kind: "Field", name: { kind: "Name", value: "lastDeletionError" } },
          { kind: "Field", name: { kind: "Name", value: "failedAt" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "s3Data" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "bucketId" } },
                { kind: "Field", name: { kind: "Name", value: "objectKey" } },
                { kind: "Field", name: { kind: "Name", value: "etag" } },
                { kind: "Field", name: { kind: "Name", value: "storageClass" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "externalData" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "externalId" } },
                { kind: "Field", name: { kind: "Name", value: "providerMeta" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "usage" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                { kind: "Field", name: { kind: "Name", value: "fileActive" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "byEntity" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "entityType" } },
                      { kind: "Field", name: { kind: "Name", value: "count" } },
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
} as unknown as DocumentNode<LibraryFileCreateMutation, LibraryFileCreateMutationVariables>;
export const LibraryFileUpdateDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "LibraryFileUpdate" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "fileId" } },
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
            type: { kind: "NamedType", name: { kind: "Name", value: "FileUpdateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "fileUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "fileId" },
                value: { kind: "Variable", name: { kind: "Name", value: "fileId" } },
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
                  name: { kind: "Name", value: "file" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "FragmentSpread", name: { kind: "Name", value: "LibraryFile" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "source" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "kind" } },
                            { kind: "Field", name: { kind: "Name", value: "format" } },
                            { kind: "Field", name: { kind: "Name", value: "sortOrder" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "sourceFile" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "errors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "code" } },
                            { kind: "Field", name: { kind: "Name", value: "field" } },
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
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "LibraryFile" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "File" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "provider" } },
          { kind: "Field", name: { kind: "Name", value: "url" } },
          { kind: "Field", name: { kind: "Name", value: "originUrl" } },
          { kind: "Field", name: { kind: "Name", value: "mimeType" } },
          { kind: "Field", name: { kind: "Name", value: "ext" } },
          { kind: "Field", name: { kind: "Name", value: "sizeBytes" } },
          { kind: "Field", name: { kind: "Name", value: "originalName" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "dimensions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "width" } },
                { kind: "Field", name: { kind: "Name", value: "height" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "durationMs" } },
          { kind: "Field", name: { kind: "Name", value: "altText" } },
          { kind: "Field", name: { kind: "Name", value: "mediaType" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "previewFile" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "thumbhash" } },
          { kind: "Field", name: { kind: "Name", value: "processingStatus" } },
          { kind: "Field", name: { kind: "Name", value: "processingError" } },
          { kind: "Field", name: { kind: "Name", value: "processedAt" } },
          { kind: "Field", name: { kind: "Name", value: "isProcessed" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "sources" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "sourceFile" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                { kind: "Field", name: { kind: "Name", value: "kind" } },
                { kind: "Field", name: { kind: "Name", value: "format" } },
                { kind: "Field", name: { kind: "Name", value: "sortOrder" } },
              ],
            },
          },
          { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
          { kind: "Field", name: { kind: "Name", value: "meta" } },
          { kind: "Field", name: { kind: "Name", value: "createdAt" } },
          { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletedAt" } },
          { kind: "Field", name: { kind: "Name", value: "deletionState" } },
          { kind: "Field", name: { kind: "Name", value: "deletionErrorCode" } },
          { kind: "Field", name: { kind: "Name", value: "lastDeletionError" } },
          { kind: "Field", name: { kind: "Name", value: "failedAt" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "s3Data" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "bucketId" } },
                { kind: "Field", name: { kind: "Name", value: "objectKey" } },
                { kind: "Field", name: { kind: "Name", value: "etag" } },
                { kind: "Field", name: { kind: "Name", value: "storageClass" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "externalData" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "externalId" } },
                { kind: "Field", name: { kind: "Name", value: "providerMeta" } },
              ],
            },
          },
          {
            kind: "Field",
            name: { kind: "Name", value: "usage" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                { kind: "Field", name: { kind: "Name", value: "fileActive" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "byEntity" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "entityType" } },
                      { kind: "Field", name: { kind: "Name", value: "count" } },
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
} as unknown as DocumentNode<LibraryFileUpdateMutation, LibraryFileUpdateMutationVariables>;
export const LibraryFileDeleteDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "LibraryFileDelete" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "fileId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "permanent" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Boolean" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "fileDelete" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "fileId" },
                value: { kind: "Variable", name: { kind: "Name", value: "fileId" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "permanent" },
                value: { kind: "Variable", name: { kind: "Name", value: "permanent" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "deletedFileId" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "usage" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "totalCount" } },
                      { kind: "Field", name: { kind: "Name", value: "fileActive" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "byEntity" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "entityType" } },
                            { kind: "Field", name: { kind: "Name", value: "count" } },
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
} as unknown as DocumentNode<LibraryFileDeleteMutation, LibraryFileDeleteMutationVariables>;
export const ProfileAvatarUploadDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ProfileAvatarUpload" },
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
            name: { kind: "Name", value: "profileAvatarUpload" },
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
                      { kind: "Field", name: { kind: "Name", value: "originUrl" } },
                      { kind: "Field", name: { kind: "Name", value: "mimeType" } },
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
} as unknown as DocumentNode<ProfileAvatarUploadMutation, ProfileAvatarUploadMutationVariables>;
export const OrganizationLogoUploadDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "OrganizationLogoUpload" },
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
            name: { kind: "Name", value: "organizationLogoUpload" },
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
                      { kind: "Field", name: { kind: "Name", value: "originUrl" } },
                      { kind: "Field", name: { kind: "Name", value: "mimeType" } },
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
} as unknown as DocumentNode<
  OrganizationLogoUploadMutation,
  OrganizationLogoUploadMutationVariables
>;
export const UploadFromUrlDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "UploadFromUrl" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "input" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "FileUploadFromUrlInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "fileUploadFromUrl" },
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
                  name: { kind: "Name", value: "job" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "FragmentSpread", name: { kind: "Name", value: "UploadJob" } },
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
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "UploadJob" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "FileUploadFromUrlJob" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "status" } },
          { kind: "Field", name: { kind: "Name", value: "finishedAt" } },
          { kind: "Field", name: { kind: "Name", value: "totalCount" } },
          { kind: "Field", name: { kind: "Name", value: "completedCount" } },
          { kind: "Field", name: { kind: "Name", value: "succeededCount" } },
          { kind: "Field", name: { kind: "Name", value: "failedCount" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "items" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "position" } },
                { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
                { kind: "Field", name: { kind: "Name", value: "status" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "file" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<UploadFromUrlMutation, UploadFromUrlMutationVariables>;
export const UploadFromUrlJobDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "UploadFromUrlJob" },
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
            name: { kind: "Name", value: "fileUploadFromUrlJob" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "id" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "FragmentSpread", name: { kind: "Name", value: "UploadJob" } }],
            },
          },
        ],
      },
    },
    {
      kind: "FragmentDefinition",
      name: { kind: "Name", value: "UploadJob" },
      typeCondition: { kind: "NamedType", name: { kind: "Name", value: "FileUploadFromUrlJob" } },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          { kind: "Field", name: { kind: "Name", value: "id" } },
          { kind: "Field", name: { kind: "Name", value: "status" } },
          { kind: "Field", name: { kind: "Name", value: "finishedAt" } },
          { kind: "Field", name: { kind: "Name", value: "totalCount" } },
          { kind: "Field", name: { kind: "Name", value: "completedCount" } },
          { kind: "Field", name: { kind: "Name", value: "succeededCount" } },
          { kind: "Field", name: { kind: "Name", value: "failedCount" } },
          {
            kind: "Field",
            name: { kind: "Name", value: "items" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "position" } },
                { kind: "Field", name: { kind: "Name", value: "sourceUrl" } },
                { kind: "Field", name: { kind: "Name", value: "status" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "file" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<UploadFromUrlJobQuery, UploadFromUrlJobQueryVariables>;
export const OrganizationLogoDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "OrganizationLogo" },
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
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "logo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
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
} as unknown as DocumentNode<OrganizationLogoQuery, OrganizationLogoQueryVariables>;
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
            type: { kind: "NamedType", name: { kind: "Name", value: "FileCreateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "fileCreate" },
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
} as unknown as DocumentNode<MigrationUploadMutation, MigrationUploadMutationVariables>;
export const MigrationNotificationChannelDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "MigrationNotificationChannel" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "operations" } },
          type: {
            kind: "NonNullType",
            type: {
              kind: "NamedType",
              name: { kind: "Name", value: "NotificationConfigurationUpdateInput" },
            },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "notificationConfigurationUpdate" },
            arguments: [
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
                            { kind: "Field", name: { kind: "Name", value: "field" } },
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
} as unknown as DocumentNode<
  MigrationNotificationChannelMutation,
  MigrationNotificationChannelMutationVariables
>;
export const NotificationDefinitionChildrenDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "NotificationDefinitionChildren" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "LocaleCode" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "second" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "LocaleCode" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "notificationDefinitions" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "key" } },
                { kind: "Field", name: { kind: "Name", value: "defaultChannels" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "channelSettings" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "definitionKey" } },
                      { kind: "Field", name: { kind: "Name", value: "channel" } },
                      { kind: "Field", name: { kind: "Name", value: "enabled" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "first" },
                  name: { kind: "Name", value: "template" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "channel" },
                      value: { kind: "EnumValue", value: "EMAIL" },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "locale" },
                      value: { kind: "Variable", name: { kind: "Name", value: "first" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "key" } },
                      { kind: "Field", name: { kind: "Name", value: "channel" } },
                      { kind: "Field", name: { kind: "Name", value: "locale" } },
                      { kind: "Field", name: { kind: "Name", value: "source" } },
                      { kind: "Field", name: { kind: "Name", value: "bodyTemplate" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "second" },
                  name: { kind: "Name", value: "template" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "channel" },
                      value: { kind: "EnumValue", value: "EMAIL" },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "locale" },
                      value: { kind: "Variable", name: { kind: "Name", value: "second" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "key" } },
                      { kind: "Field", name: { kind: "Name", value: "channel" } },
                      { kind: "Field", name: { kind: "Name", value: "locale" } },
                      { kind: "Field", name: { kind: "Name", value: "source" } },
                      { kind: "Field", name: { kind: "Name", value: "bodyTemplate" } },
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
} as unknown as DocumentNode<
  NotificationDefinitionChildrenQuery,
  NotificationDefinitionChildrenQueryVariables
>;
export const InactiveProjectNotificationsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "InactiveProjectNotifications" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "notificationSendTest" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "input" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "key" },
                      value: { kind: "StringValue", value: "iam.auth.login_code", block: false },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "channel" },
                      value: { kind: "EnumValue", value: "EMAIL" },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "email" },
                      value: {
                        kind: "StringValue",
                        value: "inactive@example.invalid",
                        block: false,
                      },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "workflow" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "accepted" } }],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "code" } },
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
} as unknown as DocumentNode<
  InactiveProjectNotificationsMutation,
  InactiveProjectNotificationsMutationVariables
>;
export const InactiveProjectPreviewDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "InactiveProjectPreview" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "notificationPreview" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "input" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "key" },
                      value: { kind: "StringValue", value: "iam.auth.login_code", block: false },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "channel" },
                      value: { kind: "EnumValue", value: "EMAIL" },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "preview" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "text" } }],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "userErrors" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "code" } },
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
} as unknown as DocumentNode<InactiveProjectPreviewQuery, InactiveProjectPreviewQueryVariables>;
export const NotificationDraftDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "NotificationDraft" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "key" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "body" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "notificationPreview" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "input" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "key" },
                      value: { kind: "Variable", name: { kind: "Name", value: "key" } },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "channel" },
                      value: { kind: "EnumValue", value: "EMAIL" },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "locale" },
                      value: { kind: "EnumValue", value: "en" },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "subjectTemplate" },
                      value: { kind: "StringValue", value: "Preview", block: false },
                    },
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "bodyTemplate" },
                      value: { kind: "Variable", name: { kind: "Name", value: "body" } },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "preview" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "html" } },
                      { kind: "Field", name: { kind: "Name", value: "subject" } },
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
} as unknown as DocumentNode<NotificationDraftQuery, NotificationDraftQueryVariables>;
export const NotificationSettingsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "NotificationSettings" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "key" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "notificationDefinitions" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "key" },
                value: { kind: "Variable", name: { kind: "Name", value: "key" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "key" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "channelSettings" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "definitionKey" } },
                      { kind: "Field", name: { kind: "Name", value: "channel" } },
                      { kind: "Field", name: { kind: "Name", value: "enabled" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "email" },
                  name: { kind: "Name", value: "template" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "channel" },
                      value: { kind: "EnumValue", value: "EMAIL" },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "locale" },
                      value: { kind: "EnumValue", value: "en" },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "key" } },
                      { kind: "Field", name: { kind: "Name", value: "channel" } },
                      { kind: "Field", name: { kind: "Name", value: "locale" } },
                      { kind: "Field", name: { kind: "Name", value: "revisionId" } },
                      { kind: "Field", name: { kind: "Name", value: "bodyTemplate" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "sms" },
                  name: { kind: "Name", value: "template" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "channel" },
                      value: { kind: "EnumValue", value: "SMS" },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "locale" },
                      value: { kind: "EnumValue", value: "en" },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "key" } },
                      { kind: "Field", name: { kind: "Name", value: "channel" } },
                      { kind: "Field", name: { kind: "Name", value: "locale" } },
                      { kind: "Field", name: { kind: "Name", value: "revisionId" } },
                      { kind: "Field", name: { kind: "Name", value: "bodyTemplate" } },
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
} as unknown as DocumentNode<NotificationSettingsQuery, NotificationSettingsQueryVariables>;
export const CountMembersDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "CountMembers" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  alias: { kind: "Name", value: "roster" },
                  name: { kind: "Name", value: "members" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "first" },
                      value: { kind: "IntValue", value: "1" },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "after" },
                      value: { kind: "Variable", name: { kind: "Name", value: "after" } },
                    },
                  ],
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "totalCount" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<CountMembersQuery, CountMembersQueryVariables>;
export const OrganizationDeleteDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "OrganizationDelete" },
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
          variable: { kind: "Variable", name: { kind: "Name", value: "handle" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "commandKey" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizationDelete" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "organizationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "organizationId" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "handle" },
                value: { kind: "Variable", name: { kind: "Name", value: "handle" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "commandKey" },
                value: { kind: "Variable", name: { kind: "Name", value: "commandKey" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "organizationId" } },
                { kind: "Field", name: { kind: "Name", value: "state" } },
                { kind: "Field", name: { kind: "Name", value: "requestId" } },
                { kind: "Field", name: { kind: "Name", value: "cutoffAt" } },
                { kind: "Field", name: { kind: "Name", value: "purgeDeadlineAt" } },
                { kind: "Field", name: { kind: "Name", value: "lifecycleGeneration" } },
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
} as unknown as DocumentNode<OrganizationDeleteMutation, OrganizationDeleteMutationVariables>;
export const OrganizationVisibilityDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "OrganizationVisibility" },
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
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                },
              },
            ],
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
            name: { kind: "Name", value: "organizations" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "IntValue", value: "10" },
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
                          selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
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
} as unknown as DocumentNode<OrganizationVisibilityQuery, OrganizationVisibilityQueryVariables>;
export const OrganizationsPageDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "OrganizationsPage" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "where" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationWhereInput" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "orderBy" } },
          type: {
            kind: "ListType",
            type: {
              kind: "NonNullType",
              type: {
                kind: "NamedType",
                name: { kind: "Name", value: "OrganizationOrderByInput" },
              },
            },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizations" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "first" },
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "last" },
                value: { kind: "Variable", name: { kind: "Name", value: "last" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "before" },
                value: { kind: "Variable", name: { kind: "Name", value: "before" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "where" },
                value: { kind: "Variable", name: { kind: "Name", value: "where" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "orderBy" },
                value: { kind: "Variable", name: { kind: "Name", value: "orderBy" } },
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
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<OrganizationsPageQuery, OrganizationsPageQueryVariables>;
export const RosterDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "Roster" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organization" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "by" },
                value: {
                  kind: "ObjectValue",
                  fields: [
                    {
                      kind: "ObjectField",
                      name: { kind: "Name", value: "id" },
                      value: { kind: "Variable", name: { kind: "Name", value: "id" } },
                    },
                  ],
                },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "id" } },
                { kind: "Field", name: { kind: "Name", value: "displayName" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "members" },
                  arguments: [
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "first" },
                      value: { kind: "Variable", name: { kind: "Name", value: "first" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "after" },
                      value: { kind: "Variable", name: { kind: "Name", value: "after" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "last" },
                      value: { kind: "Variable", name: { kind: "Name", value: "last" } },
                    },
                    {
                      kind: "Argument",
                      name: { kind: "Name", value: "before" },
                      value: { kind: "Variable", name: { kind: "Name", value: "before" } },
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
                                  { kind: "Field", name: { kind: "Name", value: "isOwner" } },
                                  {
                                    kind: "Field",
                                    name: { kind: "Name", value: "user" },
                                    selectionSet: {
                                      kind: "SelectionSet",
                                      selections: [
                                        { kind: "Field", name: { kind: "Name", value: "id" } },
                                      ],
                                    },
                                  },
                                ],
                              },
                            },
                            { kind: "Field", name: { kind: "Name", value: "cursor" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "pageInfo" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                            { kind: "Field", name: { kind: "Name", value: "endCursor" } },
                            { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                            { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                          ],
                        },
                      },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "membership" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "domain" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "members" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "user" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                ],
                              },
                            },
                            { kind: "Field", name: { kind: "Name", value: "role" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "roles" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [{ kind: "Field", name: { kind: "Name", value: "name" } }],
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
} as unknown as DocumentNode<RosterQuery, RosterQueryVariables>;
export const UpdateMembersDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "UpdateMembers" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "id" } },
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
            type: { kind: "NamedType", name: { kind: "Name", value: "OrganizationUpdateInput" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "organizationUpdate" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "organizationId" },
                value: { kind: "Variable", name: { kind: "Name", value: "id" } },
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
                  name: { kind: "Name", value: "organization" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "displayName" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "member" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            { kind: "Field", name: { kind: "Name", value: "role" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "user" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                ],
                              },
                            },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "grantedBy" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                ],
                              },
                            },
                            { kind: "Field", name: { kind: "Name", value: "grantedAt" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "errors" },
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
} as unknown as DocumentNode<UpdateMembersMutation, UpdateMembersMutationVariables>;
export const AliasedProjectPageDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "AliasedProjectPage" },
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
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            alias: { kind: "Name", value: "list" },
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
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "totalCount" } }],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<AliasedProjectPageQuery, AliasedProjectPageQueryVariables>;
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
} as unknown as DocumentNode<ProjectCreateMutation, ProjectCreateMutationVariables>;
export const CurrentProjectDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "CurrentProject" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "currentProject" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "id" } },
                { kind: "Field", name: { kind: "Name", value: "name" } },
                { kind: "Field", name: { kind: "Name", value: "displayName" } },
                { kind: "Field", name: { kind: "Name", value: "status" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "organization" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "membership" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "domain" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<CurrentProjectQuery, CurrentProjectQueryVariables>;
export const ProjectDeleteDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ProjectDelete" },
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
          variable: { kind: "Variable", name: { kind: "Name", value: "commandKey" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "projectDelete" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "projectId" },
                value: { kind: "Variable", name: { kind: "Name", value: "projectId" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "commandKey" },
                value: { kind: "Variable", name: { kind: "Name", value: "commandKey" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "projectId" } },
                { kind: "Field", name: { kind: "Name", value: "state" } },
                { kind: "Field", name: { kind: "Name", value: "requestId" } },
                { kind: "Field", name: { kind: "Name", value: "cutoffAt" } },
                { kind: "Field", name: { kind: "Name", value: "purgeDeadlineAt" } },
                { kind: "Field", name: { kind: "Name", value: "lifecycleGeneration" } },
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
} as unknown as DocumentNode<ProjectDeleteMutation, ProjectDeleteMutationVariables>;
export const ProjectAssignmentsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ProjectAssignments" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "currentProject" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                {
                  kind: "Field",
                  name: { kind: "Name", value: "membership" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "domain" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "roles" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [{ kind: "Field", name: { kind: "Name", value: "name" } }],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "members" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "id" } },
                            {
                              kind: "Field",
                              name: { kind: "Name", value: "user" },
                              selectionSet: {
                                kind: "SelectionSet",
                                selections: [
                                  { kind: "Field", name: { kind: "Name", value: "id" } },
                                ],
                              },
                            },
                            { kind: "Field", name: { kind: "Name", value: "role" } },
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
} as unknown as DocumentNode<ProjectAssignmentsQuery, ProjectAssignmentsQueryVariables>;
export const ProjectPageDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ProjectPage" },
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
          variable: { kind: "Variable", name: { kind: "Name", value: "first" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "last" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "after" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "before" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
      ],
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
                value: { kind: "Variable", name: { kind: "Name", value: "first" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "after" },
                value: { kind: "Variable", name: { kind: "Name", value: "after" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "last" },
                value: { kind: "Variable", name: { kind: "Name", value: "last" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "before" },
                value: { kind: "Variable", name: { kind: "Name", value: "before" } },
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
                          selections: [{ kind: "Field", name: { kind: "Name", value: "id" } }],
                        },
                      },
                      { kind: "Field", name: { kind: "Name", value: "cursor" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "pageInfo" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "hasNextPage" } },
                      { kind: "Field", name: { kind: "Name", value: "hasPreviousPage" } },
                      { kind: "Field", name: { kind: "Name", value: "startCursor" } },
                      { kind: "Field", name: { kind: "Name", value: "endCursor" } },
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
} as unknown as DocumentNode<ProjectPageQuery, ProjectPageQueryVariables>;
export const ProjectProfileDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "ProjectProfile" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "currentProject" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "id" } },
                { kind: "Field", name: { kind: "Name", value: "name" } },
                { kind: "Field", name: { kind: "Name", value: "displayName" } },
                { kind: "Field", name: { kind: "Name", value: "status" } },
                { kind: "Field", name: { kind: "Name", value: "createdAt" } },
                { kind: "Field", name: { kind: "Name", value: "updatedAt" } },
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
                  name: { kind: "Name", value: "membership" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [{ kind: "Field", name: { kind: "Name", value: "domain" } }],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ProjectProfileQuery, ProjectProfileQueryVariables>;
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
                      { kind: "Field", name: { kind: "Name", value: "displayName" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "operationResults" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "applied" } },
                      { kind: "Field", name: { kind: "Name", value: "type" } },
                      { kind: "Field", name: { kind: "Name", value: "entityId" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "errors" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [{ kind: "Field", name: { kind: "Name", value: "code" } }],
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
} as unknown as DocumentNode<ProjectUpdateMutation, ProjectUpdateMutationVariables>;
