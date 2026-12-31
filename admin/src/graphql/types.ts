export type Maybe<T> = T | null;
export type InputMaybe<T> = T | null;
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
  ApplicationAuthMethodId: { input: any; output: any };
  /** An arbitrary-size integer serialized as a decimal string. */
  BigInt: { input: string; output: string };
  /** A Gregorian calendar date (YYYY-MM-DD) without a time zone. */
  CalendarDate: { input: string; output: string };
  /** An instant with an explicit UTC offset. Results are UTC strings with six fractional digits. */
  DateTime: { input: string; output: string };
  /** An arbitrary-precision signed decimal serialized as a string. */
  Decimal: { input: string; output: string };
  /** A syntactically valid email address. */
  Email: { input: string; output: string };
  /** A JSON-serializable value with secrets excluded. */
  JSON: { input: Record<string, unknown>; output: Record<string, unknown> };
  /** A civil date and time with no offset. Results have six fractional digits. */
  LocalDateTime: { input: string; output: string };
  /** An absolute RFC 3986 or RFC 3987 URL string. */
  URL: { input: string; output: string };
  Upload: { input: File; output: File };
  join__DirectiveArguments: { input: any; output: any };
  join__FieldSet: { input: any; output: any };
  link__Import: { input: any; output: any };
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

/** Admin extension descriptor: the module, its remote and what is available to the current user. */
export type ApiAdminExtension = {
  __typename?: "AdminExtension";
  description: Scalars["String"]["output"];
  displayName: Scalars["String"]["output"];
  /** Scopes granted to the App installation; empty for service extensions. */
  grantedScopes: Array<Scalars["String"]["output"]>;
  icon?: Maybe<ApiAdminExtensionIcon>;
  /** App installation in the project; absent for service extensions. */
  installationId?: Maybe<Scalars["ID"]["output"]>;
  /** Unique key: `service:<module>` or `app:<code>`. */
  key: Scalars["String"]["output"];
  /** Message catalog languages of the remote; empty for modules embedded in the shell. */
  locales: Array<Scalars["String"]["output"]>;
  modals: Array<ApiAdminExtensionModal>;
  /** Module name; for an App it equals the App code. URL segment of the extension page. */
  module: Scalars["String"]["output"];
  navigation: Array<ApiAdminExtensionNavigationItem>;
  owner: ApiAdminExtensionOwner;
  page?: Maybe<ApiAdminExtensionPage>;
  remote: ApiAdminExtensionRemote;
  scope: Scalars["String"]["output"];
  sdkVersionRange: Scalars["String"]["output"];
  slots: Array<ApiAdminExtensionSlot>;
  /**
   * For an App, the installed version; for a built service module, the `contentHash` prefix; for one embedded
   * in the shell, `local`.
   */
  version: Scalars["String"]["output"];
};

export type ApiAdminExtensionIcon = {
  __typename?: "AdminExtensionIcon";
  alt: Scalars["String"]["output"];
  url: Scalars["String"]["output"];
};

export type ApiAdminExtensionModal = {
  __typename?: "AdminExtensionModal";
  id: Scalars["String"]["output"];
  module: Scalars["String"]["output"];
  requiredScopes: Array<Scalars["String"]["output"]>;
};

export type ApiAdminExtensionNavigationItem = {
  __typename?: "AdminExtensionNavigationItem";
  /** Project sidebar group: `system` (the System group) or a custom kebab-case domain. */
  domain: Scalars["String"]["output"];
  id: Scalars["String"]["output"];
  label: Scalars["String"]["output"];
  order: Scalars["Int"]["output"];
  /** Path inside the extension page; an empty string is the page root. */
  path: Scalars["String"]["output"];
};

export type ApiAdminExtensionOwner = {
  __typename?: "AdminExtensionOwner";
  /** Service or App code. */
  code: Scalars["String"]["output"];
  kind: AdminExtensionOwnerKind;
};

/** Owner of an admin extension. */
export enum AdminExtensionOwnerKind {
  App = "APP",
  Service = "SERVICE",
}

export type ApiAdminExtensionPage = {
  __typename?: "AdminExtensionPage";
  defaultPath?: Maybe<Scalars["String"]["output"]>;
  /** Exposed module of the page, for example `./page`. */
  module: Scalars["String"]["output"];
};

/** Module Federation remote of the module. A `manifestUrl` of the form `local:<module>` means the module is embedded in the shell. */
export type ApiAdminExtensionRemote = {
  __typename?: "AdminExtensionRemote";
  /** SHA-256 of `mf-manifest.json` in hex; `local` for an embedded module. */
  contentHash: Scalars["String"]["output"];
  manifestUrl: Scalars["String"]["output"];
  name: Scalars["String"]["output"];
};

export type ApiAdminExtensionSlot = {
  __typename?: "AdminExtensionSlot";
  id: Scalars["String"]["output"];
  label?: Maybe<Scalars["String"]["output"]>;
  module: Scalars["String"]["output"];
  order: Scalars["Int"]["output"];
  providerCodes: Array<Scalars["String"]["output"]>;
  requiredScopes: Array<Scalars["String"]["output"]>;
  /** Shell slot, for example `project.settings.tabs`. */
  slot: Scalars["String"]["output"];
};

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

/** A concrete capability route contributed by an installed App. */
export type ApiAppCapabilityBinding = ApiNode & {
  __typename?: "AppCapabilityBinding";
  assignmentMode: AppCapabilityAssignmentMode;
  assignmentStatus?: Maybe<AppCapabilityAssignmentStatus>;
  capability: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  operation: Scalars["String"]["output"];
  precedence?: Maybe<Scalars["Int"]["output"]>;
  status: AppCapabilityBindingStatus;
  targetAction: Scalars["String"]["output"];
  targetAppCode: Scalars["String"]["output"];
};

/** State of a capability route owned by an installation. */
export enum AppCapabilityBindingStatus {
  Active = "ACTIVE",
  Deprecated = "DEPRECATED",
  Inactive = "INACTIVE",
  Maintenance = "MAINTENANCE",
}

/** A capability declared by an App manifest. */
export type ApiAppCapabilityDefinition = {
  __typename?: "AppCapabilityDefinition";
  assignmentMode: AppCapabilityAssignmentMode;
  key: Scalars["String"]["output"];
  operations: Array<ApiAppCapabilityOperation>;
};

/** One operation exposed by an App capability. */
export type ApiAppCapabilityOperation = {
  __typename?: "AppCapabilityOperation";
  /** The App action that implements the operation. */
  action: Scalars["String"]["output"];
  /** The operation name used by platform callers. */
  name: Scalars["String"]["output"];
};

export type ApiAppCapabilityReadiness = {
  __typename?: "AppCapabilityReadiness";
  /** null denotes the readiness of the installation as a whole. */
  capability?: Maybe<Scalars["String"]["output"]>;
  checkedAt?: Maybe<Scalars["DateTime"]["output"]>;
  configurationRevision: Scalars["String"]["output"];
  mode?: Maybe<Scalars["String"]["output"]>;
  reasonCode?: Maybe<Scalars["String"]["output"]>;
  status: AppCapabilityReadinessStatus;
};

export enum AppCapabilityReadinessStatus {
  Checking = "CHECKING",
  Invalid = "INVALID",
  NotConfigured = "NOT_CONFIGURED",
  Ready = "READY",
  Unavailable = "UNAVAILABLE",
}

/** A Relay connection of bundled Apps. */
export type ApiAppConnection = {
  __typename?: "AppConnection";
  edges: Array<ApiAppEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

/** A bundled App that can be installed in a project. */
export type ApiAppDefinition = {
  __typename?: "AppDefinition";
  /** Capabilities declared by the bundled manifest. */
  capabilities: Array<ApiAppCapabilityDefinition>;
  /** Stable manifest code used to identify the App. */
  code: Scalars["String"]["output"];
  /** Human-readable App description. */
  description: Scalars["String"]["output"];
  /** Human-readable App name. */
  displayName: Scalars["String"]["output"];
  /** GraphQL surfaces declared by the bundled manifest. */
  graphql: ApiAppGraphQlSurfaces;
  /** App icon or logo used by Admin surfaces. */
  icon: ApiAppIcon;
  /** The current project installation, when one exists. */
  installation?: Maybe<ApiAppInstallation>;
  /** Whether this App has a non-terminal installation in the current project. */
  installed: Scalars["Boolean"]["output"];
  /** Permissions requested by the bundled manifest. */
  permissions: Array<ApiAppPermission>;
  /** Current runtime health, when the runtime can be checked. */
  runtimeHealth: ApiAppRuntimeHealth;
  /** Current process-local runtime state. */
  runtimeStatus: AppRuntimeStatus;
  /** Bundled semantic version. */
  version: Scalars["String"]["output"];
};

/** An edge in a bundled App connection. */
export type ApiAppEdge = {
  __typename?: "AppEdge";
  cursor: Scalars["String"]["output"];
  node: ApiAppDefinition;
};

/** GraphQL surfaces contributed by an App. */
export type ApiAppGraphQlSurfaces = {
  __typename?: "AppGraphQLSurfaces";
  admin: Scalars["Boolean"]["output"];
};

/** Visual identity declared by an App manifest. */
export type ApiAppIcon = {
  __typename?: "AppIcon";
  /** Accessible alternative text. */
  alt: Scalars["String"]["output"];
  /** Same-origin or trusted image URL. */
  url: Scalars["String"]["output"];
};

/** A bundled App installed in the current project. */
export type ApiAppInstallation = ApiNode & {
  __typename?: "AppInstallation";
  appCode: Scalars["String"]["output"];
  capabilities: Array<ApiAppCapabilityBinding>;
  configuration: Scalars["JSON"]["output"];
  configuredSecretNames: Array<Scalars["String"]["output"]>;
  createdAt: Scalars["DateTime"]["output"];
  healthStatus: AppInstallationHealthStatus;
  id: Scalars["ID"]["output"];
  installedAt?: Maybe<Scalars["DateTime"]["output"]>;
  installedByUserId?: Maybe<Scalars["ID"]["output"]>;
  installedVersion?: Maybe<Scalars["String"]["output"]>;
  lastError?: Maybe<ApiAppInstallationError>;
  lifecycleOperations: ApiAppLifecycleOperationConnection;
  manifestHash?: Maybe<Scalars["String"]["output"]>;
  manifestSnapshots: ApiAppManifestSnapshotConnection;
  readiness: Array<ApiAppCapabilityReadiness>;
  receiverEndpoint?: Maybe<ApiAppReceiverEndpoint>;
  scopes: Array<ApiAppInstallationScope>;
  status: AppInstallationStatus;
  suspendedAt?: Maybe<Scalars["DateTime"]["output"]>;
  targetVersion?: Maybe<Scalars["String"]["output"]>;
  uninstalledAt?: Maybe<Scalars["DateTime"]["output"]>;
  updatedAt: Scalars["DateTime"]["output"];
};

/** A bundled App installed in the current project. */
export type ApiAppInstallationLifecycleOperationsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
};

/** A bundled App installed in the current project. */
export type ApiAppInstallationManifestSnapshotsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
};

export type ApiAppInstallationCheckReadinessPayload = {
  __typename?: "AppInstallationCheckReadinessPayload";
  readiness?: Maybe<ApiAppCapabilityReadiness>;
  userErrors: Array<ApiGenericUserError>;
};

/** Root configuration operation for an existing App installation. */
export type ApiAppInstallationConfigurationUpdateInput = {
  configuration: Scalars["JSON"]["input"];
};

/** Input for creating an App installation in the current project. */
export type ApiAppInstallationCreateInput = {
  appCode: Scalars["String"]["input"];
  configuration?: InputMaybe<Scalars["JSON"]["input"]>;
  grantedScopes?: InputMaybe<Array<Scalars["String"]["input"]>>;
  secrets?: InputMaybe<Array<ApiAppSecretInput>>;
};

/** Payload returned after creating an App installation. */
export type ApiAppInstallationCreatePayload = {
  __typename?: "AppInstallationCreatePayload";
  appInstallation?: Maybe<ApiAppInstallation>;
  /** Lifecycle operation accepted while creating the installation. */
  operation?: Maybe<ApiAppLifecycleOperation>;
  userErrors: Array<ApiGenericUserError>;
};

/** Payload returned after deleting an App installation. */
export type ApiAppInstallationDeletePayload = {
  __typename?: "AppInstallationDeletePayload";
  deletedAppInstallationId?: Maybe<Scalars["ID"]["output"]>;
  /** Lifecycle operation accepted while deleting the installation. */
  operation?: Maybe<ApiAppLifecycleOperation>;
  userErrors: Array<ApiGenericUserError>;
};

/** The latest persisted App installation failure. */
export type ApiAppInstallationError = {
  __typename?: "AppInstallationError";
  code: Scalars["String"]["output"];
  message: Scalars["String"]["output"];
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

export type ApiAppInstallationLifecycleOperationInput = {
  action: AppInstallationLifecycleOperationAction;
};

/** Result of one public App installation update operation. */
export type ApiAppInstallationOperationResult = {
  __typename?: "AppInstallationOperationResult";
  applied: Scalars["Boolean"]["output"];
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  type: AppInstallationOperationType;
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

/** A permission grant recorded for an App installation. */
export type ApiAppInstallationScope = {
  __typename?: "AppInstallationScope";
  granted: Scalars["Boolean"]["output"];
  grantedAt: Scalars["DateTime"]["output"];
  revokedAt?: Maybe<Scalars["DateTime"]["output"]>;
  scope: Scalars["String"]["output"];
};

/** Complete replacement of the scope links owned by an App installation. */
export type ApiAppInstallationScopesReplaceInput = {
  grantedScopes: Array<Scalars["String"]["input"]>;
};

export enum AppInstallationSecretOperationAction {
  Set = "SET",
}

/** Operation for setting or rotating one write-only App installation secret. */
export type ApiAppInstallationSecretOperationInput = {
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

export type ApiAppInstallationUpdateInput = {
  configuration?: InputMaybe<ApiAppInstallationConfigurationUpdateInput>;
  lifecycle?: InputMaybe<ApiAppInstallationLifecycleOperationInput>;
  receiverToken?: InputMaybe<ApiAppReceiverTokenOperationInput>;
  scopes?: InputMaybe<ApiAppInstallationScopesReplaceInput>;
  secrets?: InputMaybe<Array<ApiAppInstallationSecretOperationInput>>;
};

/** Payload returned after applying ordered operations to an App installation. */
export type ApiAppInstallationUpdatePayload = {
  __typename?: "AppInstallationUpdatePayload";
  appInstallation?: Maybe<ApiAppInstallation>;
  /** Lifecycle operation accepted by an UPGRADE, SUSPEND, or RESUME operation, when present. */
  operation?: Maybe<ApiAppLifecycleOperation>;
  operationResults: Array<ApiAppInstallationOperationResult>;
  userErrors: Array<ApiGenericUserError>;
};

/** Actor that initiated an App lifecycle operation. */
export enum AppLifecycleActorType {
  Service = "SERVICE",
  System = "SYSTEM",
  User = "USER",
}

/** A durable App lifecycle operation. */
export type ApiAppLifecycleOperation = ApiNode & {
  __typename?: "AppLifecycleOperation";
  actorId?: Maybe<Scalars["String"]["output"]>;
  actorType: AppLifecycleActorType;
  completedAt?: Maybe<Scalars["DateTime"]["output"]>;
  correlationId?: Maybe<Scalars["String"]["output"]>;
  createdAt: Scalars["DateTime"]["output"];
  error?: Maybe<ApiAppLifecycleOperationError>;
  id: Scalars["ID"]["output"];
  installation: ApiAppInstallation;
  previousInstallationStatus?: Maybe<AppInstallationStatus>;
  startedAt?: Maybe<Scalars["DateTime"]["output"]>;
  status: AppLifecycleOperationStatus;
  targetVersion: Scalars["String"]["output"];
  type: AppLifecycleOperationType;
  updatedAt: Scalars["DateTime"]["output"];
  workflowId: Scalars["String"]["output"];
};

/** A Relay connection of lifecycle operations. */
export type ApiAppLifecycleOperationConnection = {
  __typename?: "AppLifecycleOperationConnection";
  edges: Array<ApiAppLifecycleOperationEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

/** An edge in an App lifecycle operation connection. */
export type ApiAppLifecycleOperationEdge = {
  __typename?: "AppLifecycleOperationEdge";
  cursor: Scalars["String"]["output"];
  node: ApiAppLifecycleOperation;
};

/** Failure recorded for an App lifecycle operation. */
export type ApiAppLifecycleOperationError = {
  __typename?: "AppLifecycleOperationError";
  code: Scalars["String"]["output"];
  message: Scalars["String"]["output"];
};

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

/** An immutable manifest snapshot used by a lifecycle operation. */
export type ApiAppManifestSnapshot = ApiNode & {
  __typename?: "AppManifestSnapshot";
  appCode: Scalars["String"]["output"];
  createdAt: Scalars["DateTime"]["output"];
  id: Scalars["ID"]["output"];
  manifest: Scalars["JSON"]["output"];
  manifestHash: Scalars["String"]["output"];
  version: Scalars["String"]["output"];
};

/** A Relay connection of App manifest snapshots. */
export type ApiAppManifestSnapshotConnection = {
  __typename?: "AppManifestSnapshotConnection";
  edges: Array<ApiAppManifestSnapshotEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

/** An edge in an App manifest snapshot connection. */
export type ApiAppManifestSnapshotEdge = {
  __typename?: "AppManifestSnapshotEdge";
  cursor: Scalars["String"]["output"];
  node: ApiAppManifestSnapshot;
};

/** Ordering configuration for App */
export type ApiAppOrderByInput = {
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

/** A permission requested by an App manifest. */
export type ApiAppPermission = {
  __typename?: "AppPermission";
  /** Whether the permission is granted to the current installation. */
  granted: Scalars["Boolean"]["output"];
  scope: Scalars["String"]["output"];
};

export type ApiAppReceiverEndpoint = {
  __typename?: "AppReceiverEndpoint";
  endpointConfirmed: Scalars["Boolean"]["output"];
  /** Latest public URL lease issued on the active token. */
  leaseValidUntil?: Maybe<Scalars["DateTime"]["output"]>;
  retiring?: Maybe<ApiAppReceiverRetiringToken>;
  retiringUntil?: Maybe<Scalars["DateTime"]["output"]>;
  rotationAvailableAt?: Maybe<Scalars["DateTime"]["output"]>;
  /** Why a planned rotation would wait now; null when it can run. */
  rotationBlockedReason?: Maybe<AppReceiverRotationBlockedReason>;
  tokenHint: Scalars["String"]["output"];
  tokenId: Scalars["ID"]["output"];
};

/** The previous token after a planned rotation, still accepted until retireAt. */
export type ApiAppReceiverRetiringToken = {
  __typename?: "AppReceiverRetiringToken";
  leaseValidUntil?: Maybe<Scalars["DateTime"]["output"]>;
  /** Null until the new endpoint is confirmed by the provider App. */
  retireAt?: Maybe<Scalars["DateTime"]["output"]>;
  tokenHint: Scalars["String"]["output"];
};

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

export type ApiAppReceiverTokenOperationInput = {
  action: AppReceiverTokenAction;
};

/** The health check result for a bundled App runtime. */
export type ApiAppRuntimeHealth = {
  __typename?: "AppRuntimeHealth";
  message?: Maybe<Scalars["String"]["output"]>;
  status: AppRuntimeHealthStatus;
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
export type ApiAppSecretInput = {
  name: Scalars["String"]["input"];
  value: Scalars["String"]["input"];
};

/** Filter conditions for App */
export type ApiAppWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<ApiAppWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<ApiAppWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<ApiAppWhereInput>>;
  /** Filter by capabilities */
  capabilities?: InputMaybe<ApiStringFilter>;
  /** Filter by code */
  code?: InputMaybe<ApiStringFilter>;
  /** Filter by displayName */
  displayName?: InputMaybe<ApiStringFilter>;
  /** Filter by installed */
  installed?: InputMaybe<ApiBooleanFilter>;
  /** Filter by status */
  status?: InputMaybe<ApiStringFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<ApiDateTimeFilter>;
  /** Filter by version */
  version?: InputMaybe<ApiStringFilter>;
};

/** An organization-owned application authentication realm. */
export type ApiApplication = ApiNode & {
  __typename?: "Application";
  /** Timestamp when the application was archived. */
  archivedAt?: Maybe<Scalars["DateTime"]["output"]>;
  /** Authentication configuration for this application. */
  auth: ApiApplicationAuthConfiguration;
  /** Timestamp when the application was created. */
  createdAt: Scalars["DateTime"]["output"];
  /** Optional application description. */
  description?: Maybe<Scalars["String"]["output"]>;
  /** Human-readable application name. */
  displayName: Scalars["String"]["output"];
  /** Globally unique application identifier. */
  id: Scalars["ID"]["output"];
  /** Read-only resource lifecycle management metadata. */
  management: ApiResourceManagement;
  /** URL-friendly application name. */
  name: Scalars["String"]["output"];
  /** Find an OAuth client by its public client identifier. */
  oauthClient?: Maybe<ApiApplicationOAuthClient>;
  /** OAuth clients registered for this application. */
  oauthClients: ApiApplicationOAuthClientConnection;
  /** Organization that owns the application. */
  organization: ApiOrganization;
  /** Identifier of the organization that owns the application. */
  organizationId: Scalars["ID"]["output"];
  /** Immutable OAuth resource audience assigned by IAM. */
  resource: Scalars["String"]["output"];
  /** Internal aggregate revision. */
  revision: Scalars["Int"]["output"];
  /** Current application lifecycle status. */
  status: ApplicationLifecycleStatus;
  /** Timestamp when the application was last updated. */
  updatedAt: Scalars["DateTime"]["output"];
  /** Find a user within this application realm. */
  user?: Maybe<ApiApplicationUser>;
  /** Users registered within this application realm. */
  users: ApiApplicationUserConnection;
};

/** An organization-owned application authentication realm. */
export type ApiApplicationOauthClientArgs = {
  clientId: Scalars["String"]["input"];
};

/** An organization-owned application authentication realm. */
export type ApiApplicationOauthClientsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  orderBy?: InputMaybe<Array<ApiApplicationOAuthClientOrderByInput>>;
  where?: InputMaybe<ApiApplicationOAuthClientWhereInput>;
};

/** An organization-owned application authentication realm. */
export type ApiApplicationUserArgs = {
  id: Scalars["ID"]["input"];
};

/** An organization-owned application authentication realm. */
export type ApiApplicationUsersArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  orderBy?: InputMaybe<Array<ApiApplicationUserOrderByInput>>;
  where?: InputMaybe<ApiApplicationUserWhereInput>;
};

/** Input for archiving an application. */
export type ApiApplicationArchiveInput = {
  /** Application to archive. */
  applicationId: Scalars["ID"]["input"];
  /** Organization that owns the application. */
  organizationId: Scalars["ID"]["input"];
};

/** Result of archiving an application. */
export type ApiApplicationArchivePayload = {
  __typename?: "ApplicationArchivePayload";
  application?: Maybe<ApiApplication>;
  userErrors: Array<ApiGenericUserError>;
};

/** Administrative authentication configuration of an application realm. */
export type ApiApplicationAuthConfiguration = {
  __typename?: "ApplicationAuthConfiguration";
  /** Access token lifetime in seconds. */
  accessTokenTtlSeconds: Scalars["Int"]["output"];
  /** Application that owns this configuration. */
  applicationId: Scalars["ID"]["output"];
  /** Find an authentication method by its catalog identifier. */
  authMethod: ApiApplicationAuthMethod;
  /** Authentication methods supported by the realm. */
  authMethods: Array<ApiApplicationAuthMethod>;
  /** Timestamp when the configuration was created. */
  createdAt: Scalars["DateTime"]["output"];
  /** Default locale for authentication messages. */
  defaultLocale: LocaleCode;
  /** Email delivery configuration without credential values. */
  emailDelivery: ApiApplicationAuthEmailDeliveryConfiguration;
  /** Whether a verified email is required by the realm. */
  emailVerificationRequired: Scalars["Boolean"]["output"];
  /** ID token lifetime in seconds. */
  idTokenTtlSeconds: Scalars["Int"]["output"];
  /** Headless OAuth endpoint URLs. */
  protocolUrls: ApiApplicationAuthProtocolUrls;
  /** Find a social provider by its catalog name. */
  provider: ApiApplicationAuthProvider;
  /** Social providers supported by the realm. */
  providers: Array<ApiApplicationAuthProvider>;
  /** Whether the application realm accepts authentication traffic. */
  realmEnabled: Scalars["Boolean"]["output"];
  /** Refresh token lifetime in seconds. */
  refreshTokenTtlSeconds: Scalars["Int"]["output"];
  /** Registration policy for new application users. */
  registrationMode: ApplicationRegistrationMode;
  /** Internal configuration revision. */
  revision: Scalars["Int"]["output"];
  /** Application session lifetime in seconds. */
  sessionTtlSeconds: Scalars["Int"]["output"];
  /** Locales supported by the application realm. */
  supportedLocales: Array<LocaleCode>;
  /** Origins trusted by the application realm. */
  trustedOrigins: Array<ApiApplicationAuthTrustedOrigin>;
  /** Timestamp when the configuration was last updated. */
  updatedAt: Scalars["DateTime"]["output"];
};

/** Administrative authentication configuration of an application realm. */
export type ApiApplicationAuthConfigurationAuthMethodArgs = {
  id: Scalars["ApplicationAuthMethodId"]["input"];
};

/** Administrative authentication configuration of an application realm. */
export type ApiApplicationAuthConfigurationProviderArgs = {
  name: ApplicationAuthProviderName;
};

/** Non-secret email delivery configuration for an application realm. */
export type ApiApplicationAuthEmailDeliveryConfiguration = {
  __typename?: "ApplicationAuthEmailDeliveryConfiguration";
  configured: Scalars["Boolean"]["output"];
  emailOtpSignInTemplateId?: Maybe<Scalars["String"]["output"]>;
  emailVerificationTemplateId?: Maybe<Scalars["String"]["output"]>;
  passwordResetTemplateId?: Maybe<Scalars["String"]["output"]>;
  senderIdentity?: Maybe<Scalars["String"]["output"]>;
  transportProfile?: Maybe<Scalars["String"]["output"]>;
  updatedAt?: Maybe<Scalars["DateTime"]["output"]>;
  updatedBy?: Maybe<Scalars["ID"]["output"]>;
};

/** References to a preconfigured email transport and message templates. */
export type ApiApplicationAuthEmailDeliveryInput = {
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

/** Status and enabled capabilities of a catalog-owned authentication method. */
export type ApiApplicationAuthMethod = {
  __typename?: "ApplicationAuthMethod";
  availableCapabilities: Array<ApplicationAuthMethodCapability>;
  configured: Scalars["Boolean"]["output"];
  enabledCapabilities: Array<ApplicationAuthMethodCapability>;
  id: Scalars["ApplicationAuthMethodId"]["output"];
  revision: Scalars["Int"]["output"];
  updatedAt?: Maybe<Scalars["DateTime"]["output"]>;
  updatedBy?: Maybe<Scalars["ID"]["output"]>;
};

/** Capability exposed by an authentication method. */
export enum ApplicationAuthMethodCapability {
  PasswordReset = "PASSWORD_RESET",
  SignIn = "SIGN_IN",
  SignUp = "SIGN_UP",
}

/** Result of updating an application authentication method. */
export type ApiApplicationAuthMethodPayload = {
  __typename?: "ApplicationAuthMethodPayload";
  authMethod?: Maybe<ApiApplicationAuthMethod>;
  userErrors: Array<ApiGenericUserError>;
};

/** Input for updating enabled capabilities of an authentication method. */
export type ApiApplicationAuthMethodUpdateInput = {
  enabledCapabilities: Array<ApplicationAuthMethodCapability>;
  methodId: Scalars["ApplicationAuthMethodId"]["input"];
};

/** Canonical OAuth 2.1 and OpenID Connect URLs for an application realm. */
export type ApiApplicationAuthProtocolUrls = {
  __typename?: "ApplicationAuthProtocolUrls";
  issuer: Scalars["String"]["output"];
  jwksUrl: Scalars["String"]["output"];
  providerCallbackUrls: Array<ApiApplicationAuthProviderCallbackUrl>;
  revocationUrl: Scalars["String"]["output"];
  tokenUrl: Scalars["String"]["output"];
};

/** Non-secret status of a social authentication provider. */
export type ApiApplicationAuthProvider = {
  __typename?: "ApplicationAuthProvider";
  applicationId: Scalars["ID"]["output"];
  /** Exact callback URL computed by IAM. */
  callbackUrl: Scalars["String"]["output"];
  configured: Scalars["Boolean"]["output"];
  enabled: Scalars["Boolean"]["output"];
  /** Masked client identifier safe for administrative display. */
  maskedClientId?: Maybe<Scalars["String"]["output"]>;
  provider: ApplicationAuthProviderName;
  revision: Scalars["Int"]["output"];
  scopes: Array<Scalars["String"]["output"]>;
  supported: Scalars["Boolean"]["output"];
  updatedAt?: Maybe<Scalars["DateTime"]["output"]>;
  updatedBy?: Maybe<Scalars["ID"]["output"]>;
};

/** Computed callback URL for a catalog-owned social provider. */
export type ApiApplicationAuthProviderCallbackUrl = {
  __typename?: "ApplicationAuthProviderCallbackUrl";
  provider: ApplicationAuthProviderName;
  url: Scalars["String"]["output"];
};

/** Input for configuring credentials and scopes of a social provider. */
export type ApiApplicationAuthProviderConfigureInput = {
  clientId: Scalars["String"]["input"];
  clientSecret: Scalars["String"]["input"];
  provider: ApplicationAuthProviderName;
  scopes: Array<Scalars["String"]["input"]>;
};

/** Input for deleting credentials from a disabled social provider. */
export type ApiApplicationAuthProviderCredentialsDeleteInput = {
  provider: ApplicationAuthProviderName;
};

/** Input for replacing social provider credentials. */
export type ApiApplicationAuthProviderCredentialsRotateInput = {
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

export type ApiApplicationAuthProviderOperationInput = {
  action: ApplicationAuthProviderOperationAction;
  configure?: InputMaybe<ApiApplicationAuthProviderConfigureInput>;
  deleteCredentials?: InputMaybe<ApiApplicationAuthProviderCredentialsDeleteInput>;
  rotateCredentials?: InputMaybe<ApiApplicationAuthProviderCredentialsRotateInput>;
  update?: InputMaybe<ApiApplicationAuthProviderUpdateInput>;
};

/** Result of changing a social provider configuration. */
export type ApiApplicationAuthProviderPayload = {
  __typename?: "ApplicationAuthProviderPayload";
  provider?: Maybe<ApiApplicationAuthProvider>;
  userErrors: Array<ApiGenericUserError>;
};

/** Input for updating non-secret social provider settings. */
export type ApiApplicationAuthProviderUpdateInput = {
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  provider: ApplicationAuthProviderName;
  scopes?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

/** Input for enabling or disabling an application realm. */
export type ApiApplicationAuthRealmEnabledSetInput = {
  enabled: Scalars["Boolean"]["input"];
};

/** An exact origin trusted by an application realm. */
export type ApiApplicationAuthTrustedOrigin = {
  __typename?: "ApplicationAuthTrustedOrigin";
  createdAt: Scalars["DateTime"]["output"];
  origin: Scalars["String"]["output"];
};

/** Input for updating application authentication policy and presentation. */
export type ApiApplicationAuthUpdateInput = {
  accessTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  defaultLocale?: InputMaybe<LocaleCode>;
  emailDelivery?: InputMaybe<ApiApplicationAuthEmailDeliveryInput>;
  emailVerificationRequired?: InputMaybe<Scalars["Boolean"]["input"]>;
  idTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  /** Initial callback URLs for provisioning the confidential web client. */
  redirectUris?: InputMaybe<Array<Scalars["String"]["input"]>>;
  refreshTokenTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  registrationMode?: InputMaybe<ApplicationRegistrationMode>;
  sessionTtlSeconds?: InputMaybe<Scalars["Int"]["input"]>;
  trustedOrigins?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

/** Result of updating application authentication configuration. */
export type ApiApplicationAuthUpdatePayload = {
  __typename?: "ApplicationAuthUpdatePayload";
  configuration?: Maybe<ApiApplicationAuthConfiguration>;
  userErrors: Array<ApiGenericUserError>;
};

/** A paginated connection of applications. */
export type ApiApplicationConnection = {
  __typename?: "ApplicationConnection";
  /** Application edges in the current page. */
  edges: Array<ApiApplicationEdge>;
  /** Information needed to continue pagination. */
  pageInfo: ApiPageInfo;
  /** Total number of applications matching the filter. */
  totalCount: Scalars["Int"]["output"];
};

/** Input for creating an application. */
export type ApiApplicationCreateInput = {
  /** Optional application description. */
  description?: InputMaybe<Scalars["String"]["input"]>;
  /** Human-readable application name. */
  displayName: Scalars["String"]["input"];
  /** URL-friendly application name. */
  name: Scalars["String"]["input"];
  /** Organization that will own the application. */
  organizationId: Scalars["ID"]["input"];
};

/** Result of creating an application. */
export type ApiApplicationCreatePayload = {
  __typename?: "ApplicationCreatePayload";
  application?: Maybe<ApiApplication>;
  userErrors: Array<ApiGenericUserError>;
};

/** An application and its pagination cursor. */
export type ApiApplicationEdge = {
  __typename?: "ApplicationEdge";
  /** Opaque pagination cursor. */
  cursor: Scalars["String"]["output"];
  /** Application at the end of the edge. */
  node: ApiApplication;
};

export type ApiApplicationFieldsInput = {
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

export type ApiApplicationLifecycleOperationInput = {
  action: ApplicationLifecycleAction;
};

/** Lifecycle status of an application realm. */
export enum ApplicationLifecycleStatus {
  /** The application is active. */
  Active = "ACTIVE",
  /** The application is archived and cannot be used for new authentication. */
  Archived = "ARCHIVED",
}

/** An OAuth 2.1 client registered within an application realm. */
export type ApiApplicationOAuthClient = ApiNode & {
  __typename?: "ApplicationOAuthClient";
  applicationId: Scalars["ID"]["output"];
  archived: Scalars["Boolean"]["output"];
  archivedAt?: Maybe<Scalars["DateTime"]["output"]>;
  /** Public, globally unique OAuth client identifier. */
  clientId: Scalars["String"]["output"];
  clientType: ApplicationOAuthClientType;
  createdAt: Scalars["DateTime"]["output"];
  createdBy: Scalars["ID"]["output"];
  disabled: Scalars["Boolean"]["output"];
  environment: ApplicationOAuthClientEnvironment;
  /** Read-only grant types enforced by the protocol policy. */
  grantTypes: Array<Scalars["String"]["output"]>;
  id: Scalars["ID"]["output"];
  name: Scalars["String"]["output"];
  organizationId: Scalars["ID"]["output"];
  protocolPolicyVersion: Scalars["Int"]["output"];
  redirectUris: Array<Scalars["String"]["output"]>;
  /** Whether Proof Key for Code Exchange is required. */
  requirePkce: Scalars["Boolean"]["output"];
  /** Read-only resource audience inherited from the application. */
  resources: Array<Scalars["String"]["output"]>;
  /** Read-only response types enforced by the protocol policy. */
  responseTypes: Array<Scalars["String"]["output"]>;
  revision: Scalars["Int"]["output"];
  tokenEndpointAuthMethod: ApplicationOAuthTokenEndpointAuthMethod;
  updatedAt: Scalars["DateTime"]["output"];
  updatedBy: Scalars["ID"]["output"];
};

/** A paginated connection of OAuth clients. */
export type ApiApplicationOAuthClientConnection = {
  __typename?: "ApplicationOAuthClientConnection";
  edges: Array<ApiApplicationOAuthClientEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

/** An OAuth client and its pagination cursor. */
export type ApiApplicationOAuthClientEdge = {
  __typename?: "ApplicationOAuthClientEdge";
  cursor: Scalars["String"]["output"];
  node: ApiApplicationOAuthClient;
};

/** Input for enabling or disabling an OAuth client. */
export type ApiApplicationOAuthClientEnabledSetInput = {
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

export type ApiApplicationOAuthClientOperationInput = {
  action: ApplicationOAuthClientOperationAction;
  clientId?: InputMaybe<Scalars["String"]["input"]>;
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  update?: InputMaybe<ApiApplicationOAuthClientUpdateInput>;
};

/** Ordering configuration for application OAuth clients. */
export type ApiApplicationOAuthClientOrderByInput = {
  direction: SortDirection;
  field: ApplicationOAuthClientOrderField;
};

/** Fields available for ordering application OAuth clients. */
export enum ApplicationOAuthClientOrderField {
  CreatedAt = "CREATED_AT",
  Name = "NAME",
  UpdatedAt = "UPDATED_AT",
}

/** Result of changing an OAuth client. */
export type ApiApplicationOAuthClientPayload = {
  __typename?: "ApplicationOAuthClientPayload";
  client?: Maybe<ApiApplicationOAuthClient>;
  userErrors: Array<ApiGenericUserError>;
};

/** Result of rotating a confidential OAuth client secret. */
export type ApiApplicationOAuthClientSecretRotatePayload = {
  __typename?: "ApplicationOAuthClientSecretRotatePayload";
  client?: Maybe<ApiApplicationOAuthClient>;
  /** One-time plaintext replacement secret. */
  clientSecret?: Maybe<Scalars["String"]["output"]>;
  userErrors: Array<ApiGenericUserError>;
};

/** OAuth client confidentiality classification. */
export enum ApplicationOAuthClientType {
  Confidential = "CONFIDENTIAL",
}

/** Input for updating mutable OAuth client metadata. */
export type ApiApplicationOAuthClientUpdateInput = {
  environment?: InputMaybe<ApplicationOAuthClientEnvironment>;
  name?: InputMaybe<Scalars["String"]["input"]>;
  redirectUris?: InputMaybe<Array<Scalars["String"]["input"]>>;
};

/** Filter conditions for application OAuth clients. */
export type ApiApplicationOAuthClientWhereInput = {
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

export type ApiApplicationOperationResult = {
  __typename?: "ApplicationOperationResult";
  applied: Scalars["Boolean"]["output"];
  authMethod?: Maybe<ApiApplicationAuthMethod>;
  clientSecret?: Maybe<Scalars["String"]["output"]>;
  configuration?: Maybe<ApiApplicationAuthConfiguration>;
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  oauthClient?: Maybe<ApiApplicationOAuthClient>;
  provider?: Maybe<ApiApplicationAuthProvider>;
  revokedSessionCount?: Maybe<Scalars["Int"]["output"]>;
  type: ApplicationOperationType;
  unlinkedAccountId?: Maybe<Scalars["ID"]["output"]>;
  updatedBy?: Maybe<Scalars["ID"]["output"]>;
  user?: Maybe<ApiApplicationUser>;
};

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
export type ApiApplicationOrderByInput = {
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
export type ApiApplicationUpdateInput = {
  authentication?: InputMaybe<ApiApplicationAuthUpdateInput>;
  authenticationMethods?: InputMaybe<Array<ApiApplicationAuthMethodUpdateInput>>;
  authenticationProviders?: InputMaybe<Array<ApiApplicationAuthProviderOperationInput>>;
  authenticationRealmEnabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  fields?: InputMaybe<ApiApplicationFieldsInput>;
  lifecycle?: InputMaybe<ApiApplicationLifecycleOperationInput>;
  oauthClients?: InputMaybe<Array<ApiApplicationOAuthClientOperationInput>>;
  users?: InputMaybe<Array<ApiApplicationUserOperationInput>>;
};

/** Result of updating application metadata. */
export type ApiApplicationUpdatePayload = {
  __typename?: "ApplicationUpdatePayload";
  application?: Maybe<ApiApplication>;
  operationResults: Array<ApiApplicationOperationResult>;
  userErrors: Array<ApiGenericUserError>;
};

/** A user scoped to a single application authentication realm. */
export type ApiApplicationUser = ApiNode & {
  __typename?: "ApplicationUser";
  applicationId: Scalars["ID"]["output"];
  createdAt: Scalars["DateTime"]["output"];
  email?: Maybe<Scalars["Email"]["output"]>;
  emailVerified: Scalars["Boolean"]["output"];
  firstName?: Maybe<Scalars["String"]["output"]>;
  id: Scalars["ID"]["output"];
  imageUrl?: Maybe<Scalars["String"]["output"]>;
  lastName?: Maybe<Scalars["String"]["output"]>;
  /** Linked login accounts without provider credentials or tokens. */
  linkedAccounts: Array<ApiApplicationUserLinkedAccount>;
  name: Scalars["String"]["output"];
  phoneNumber?: Maybe<Scalars["String"]["output"]>;
  phoneNumberVerified: Scalars["Boolean"]["output"];
  /** Safe security metadata without credentials or token values. */
  security: ApiApplicationUserSecurityMetadata;
  status: ApplicationUserStatus;
  updatedAt: Scalars["DateTime"]["output"];
};

/** Input for unlinking a login account from an application user. */
export type ApiApplicationUserAccountUnlinkInput = {
  accountId: Scalars["ID"]["input"];
  userId: Scalars["ID"]["input"];
};

/** Result of unlinking an application user login account. */
export type ApiApplicationUserAccountUnlinkPayload = {
  __typename?: "ApplicationUserAccountUnlinkPayload";
  unlinkedAccountId?: Maybe<Scalars["ID"]["output"]>;
  user?: Maybe<ApiApplicationUser>;
  userErrors: Array<ApiGenericUserError>;
};

/** A paginated connection of application users. */
export type ApiApplicationUserConnection = {
  __typename?: "ApplicationUserConnection";
  edges: Array<ApiApplicationUserEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

/** An application user and its pagination cursor. */
export type ApiApplicationUserEdge = {
  __typename?: "ApplicationUserEdge";
  cursor: Scalars["String"]["output"];
  node: ApiApplicationUser;
};

/** A login account linked to an application user. */
export type ApiApplicationUserLinkedAccount = ApiNode & {
  __typename?: "ApplicationUserLinkedAccount";
  createdAt: Scalars["DateTime"]["output"];
  id: Scalars["ID"]["output"];
  /** Whether unlinking this account would remove the user's last login method. */
  isOnlyLoginMethod: Scalars["Boolean"]["output"];
  provider: Scalars["String"]["output"];
  updatedAt: Scalars["DateTime"]["output"];
};

export enum ApplicationUserOperationAction {
  Block = "BLOCK",
  RevokeSessions = "REVOKE_SESSIONS",
  Unblock = "UNBLOCK",
  UnlinkAccount = "UNLINK_ACCOUNT",
}

export type ApiApplicationUserOperationInput = {
  accountId?: InputMaybe<Scalars["ID"]["input"]>;
  action: ApplicationUserOperationAction;
  userId: Scalars["ID"]["input"];
};

/** Ordering configuration for application users. */
export type ApiApplicationUserOrderByInput = {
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

/** Result of changing an application user's security status. */
export type ApiApplicationUserPayload = {
  __typename?: "ApplicationUserPayload";
  user?: Maybe<ApiApplicationUser>;
  userErrors: Array<ApiGenericUserError>;
};

/** Safe aggregate security metadata for an application user. */
export type ApiApplicationUserSecurityMetadata = {
  __typename?: "ApplicationUserSecurityMetadata";
  activeSessionCount: Scalars["Int"]["output"];
  hasPasswordLogin: Scalars["Boolean"]["output"];
  linkedAccountCount: Scalars["Int"]["output"];
};

/** Input for revoking every session of an application user. */
export type ApiApplicationUserSessionsRevokeAllInput = {
  userId: Scalars["ID"]["input"];
};

/** Result of revoking every session of an application user. */
export type ApiApplicationUserSessionsRevokeAllPayload = {
  __typename?: "ApplicationUserSessionsRevokeAllPayload";
  revokedCount: Scalars["Int"]["output"];
  user?: Maybe<ApiApplicationUser>;
  userErrors: Array<ApiGenericUserError>;
};

/** Administrative security status of an application user. */
export enum ApplicationUserStatus {
  Active = "ACTIVE",
  Blocked = "BLOCKED",
}

/** Input for blocking or unblocking an application user. */
export type ApiApplicationUserStatusSetInput = {
  userId: Scalars["ID"]["input"];
};

/** Filter conditions for application users. */
export type ApiApplicationUserWhereInput = {
  emailVerified?: InputMaybe<Scalars["Boolean"]["input"]>;
  search?: InputMaybe<Scalars["String"]["input"]>;
  status?: InputMaybe<Array<ApplicationUserStatus>>;
};

/** Filter conditions for applications. */
export type ApiApplicationWhereInput = {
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

export type ApiAuditActivityConnection = {
  __typename?: "AuditActivityConnection";
  canComment: Scalars["Boolean"]["output"];
  edges: Array<ApiAuditActivityEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

export type ApiAuditActivityEdge = {
  __typename?: "AuditActivityEdge";
  cursor: Scalars["String"]["output"];
  node: ApiAuditActivityItem;
};

export type ApiAuditActivityItem = ApiAuditComment | ApiAuditEntry;

export type ApiAuditActor = {
  __typename?: "AuditActor";
  id?: Maybe<Scalars["ID"]["output"]>;
  type: AuditActorType;
  user?: Maybe<ApiUser>;
};

export enum AuditActorType {
  Service = "SERVICE",
  System = "SYSTEM",
  User = "USER",
}

export type ApiAuditChange = {
  __typename?: "AuditChange";
  after?: Maybe<ApiAuditValue>;
  before?: Maybe<ApiAuditValue>;
  kind: AuditChangeKind;
  path: Scalars["String"]["output"];
};

export enum AuditChangeKind {
  Add = "ADD",
  Move = "MOVE",
  Remove = "REMOVE",
  Set = "SET",
}

/** The fact that an atomic group was applied; time and order are independent of event publication. */
export type ApiAuditCommandApplication = {
  __typename?: "AuditCommandApplication";
  applicationSequence: Scalars["String"]["output"];
  appliedAt: Scalars["DateTime"]["output"];
  groupId: Scalars["String"]["output"];
  positions: Array<Scalars["Int"]["output"]>;
  subject: ApiAuditTarget;
};

export type ApiAuditComment = ApiNode & {
  __typename?: "AuditComment";
  author: ApiAuditActor;
  createdAt: Scalars["DateTime"]["output"];
  entity: ApiAuditTarget;
  id: Scalars["ID"]["output"];
  message: Scalars["String"]["output"];
};

export type ApiAuditCommentCreateInput = {
  clientMutationId: Scalars["ID"]["input"];
  entityId: Scalars["ID"]["input"];
  message: Scalars["String"]["input"];
};

export type ApiAuditCommentCreatePayload = {
  __typename?: "AuditCommentCreatePayload";
  comment?: Maybe<ApiAuditComment>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiAuditEntry = ApiNode & {
  __typename?: "AuditEntry";
  action: AuditAction;
  actor: ApiAuditActor;
  aggregate: ApiAuditTarget;
  applications: Array<ApiAuditCommandApplication>;
  command: Scalars["String"]["output"];
  commandId: Scalars["String"]["output"];
  eventId: Scalars["String"]["output"];
  eventType: Scalars["String"]["output"];
  groupId: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  occurredAt: Scalars["DateTime"]["output"];
  operations: Array<ApiAuditOperation>;
  recordedAt: Scalars["DateTime"]["output"];
  scope: Scalars["String"]["output"];
  sequence: Scalars["Int"]["output"];
  source: ApiAuditSource;
};

export type ApiAuditEntryConnection = {
  __typename?: "AuditEntryConnection";
  edges: Array<ApiAuditEntryEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

export type ApiAuditEntryEdge = {
  __typename?: "AuditEntryEdge";
  cursor: Scalars["String"]["output"];
  node: ApiAuditEntry;
};

export type ApiAuditEntryWhereInput = {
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

export type ApiAuditOperation = {
  __typename?: "AuditOperation";
  action: AuditOperationAction;
  changes: Array<ApiAuditChange>;
  position: Scalars["Int"]["output"];
  target?: Maybe<ApiAuditTarget>;
  type: Scalars["String"]["output"];
};

export enum AuditOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Link = "LINK",
  Move = "MOVE",
  Unlink = "UNLINK",
  Update = "UPDATE",
}

export type ApiAuditSource = {
  __typename?: "AuditSource";
  correlationId: Scalars["String"]["output"];
  service: Scalars["String"]["output"];
  workflowId?: Maybe<Scalars["String"]["output"]>;
};

export type ApiAuditTarget = {
  __typename?: "AuditTarget";
  id: Scalars["ID"]["output"];
  type: Scalars["String"]["output"];
};

export type ApiAuditValue = {
  __typename?: "AuditValue";
  state: AuditValueState;
  value?: Maybe<Scalars["JSON"]["output"]>;
};

export enum AuditValueState {
  Masked = "MASKED",
  Omitted = "OMITTED",
  Visible = "VISIBLE",
}

/** Input for authorize check. */
export type ApiAuthorizeInput = {
  /** Action to check. */
  action: Scalars["String"]["input"];
  /** Domain ("org" for organization, or "project:{uuid}"). */
  domain: Scalars["String"]["input"];
  /** Organization ID. */
  organizationId: Scalars["ID"]["input"];
  /** Resource to check. */
  resource: Scalars["String"]["input"];
};

export type ApiAuthorizePayload = {
  __typename?: "AuthorizePayload";
  /** Whether access is allowed. */
  allowed: Scalars["Boolean"]["output"];
  /** Reason for denial (if denied). */
  deniedReason?: Maybe<Scalars["String"]["output"]>;
};

export type ApiBillingAccount = {
  __typename?: "BillingAccount";
  awaitingDelivery: Scalars["Boolean"]["output"];
  checkoutMismatch: Scalars["Boolean"]["output"];
  connected: Scalars["Boolean"]["output"];
  credits: Scalars["String"]["output"];
  email?: Maybe<Scalars["String"]["output"]>;
  /** When the configured overdue action takes effect. */
  graceEndsAt?: Maybe<Scalars["String"]["output"]>;
  needsReview: Scalars["Boolean"]["output"];
  overdue: Scalars["Boolean"]["output"];
  overdueSince?: Maybe<Scalars["String"]["output"]>;
  ownerName?: Maybe<Scalars["String"]["output"]>;
  plans: Array<ApiBillingPlan>;
  platform: Scalars["String"]["output"];
  provider: Scalars["String"]["output"];
  /** The name of the provider to show to the owner. */
  providerName: Scalars["String"]["output"];
  purchases: Array<ApiBillingPurchase>;
  sandbox: Scalars["Boolean"]["output"];
  subscriptions: Array<ApiBillingSubscription>;
  syncedAt?: Maybe<Scalars["String"]["output"]>;
  /** The provider needs another billing email for each organization. */
  uniqueEmail: Scalars["Boolean"]["output"];
};

export enum BillingCheckoutStatus {
  Canceled = "CANCELED",
  Failed = "FAILED",
  Pending = "PENDING",
  Success = "SUCCESS",
}

export type ApiBillingDebt = {
  __typename?: "BillingDebt";
  amount: Scalars["String"]["output"];
  createdAt: Scalars["String"]["output"];
  currency: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  url?: Maybe<Scalars["String"]["output"]>;
};

export type ApiBillingOffer = {
  __typename?: "BillingOffer";
  description?: Maybe<Scalars["String"]["output"]>;
  featured: Scalars["Boolean"]["output"];
  features: Array<Scalars["String"]["output"]>;
  perSeat: Scalars["Boolean"]["output"];
  price: Scalars["String"]["output"];
  /** Units a checkout would charge now. The quote is the price of one unit. */
  quantity: Scalars["Int"]["output"];
  quote?: Maybe<ApiBillingQuote>;
};

export type ApiBillingPendingCheckout = {
  __typename?: "BillingPendingCheckout";
  createdAt: Scalars["String"]["output"];
  price: Scalars["String"]["output"];
  quantity: Scalars["Int"]["output"];
  requestId: Scalars["ID"]["output"];
  session: ApiBillingSession;
};

export type ApiBillingPlan = {
  __typename?: "BillingPlan";
  availableForCheckout: Scalars["Boolean"]["output"];
  kind: Scalars["String"]["output"];
  label: Scalars["String"]["output"];
  perSeat: Scalars["Boolean"]["output"];
  price: Scalars["String"]["output"];
  /** Rank of a subscription plan. A change to a higher rank is an upgrade. Null for credits. */
  priority?: Maybe<Scalars["Int"]["output"]>;
};

export type ApiBillingPlanChange = {
  __typename?: "BillingPlanChange";
  effectiveAt?: Maybe<Scalars["String"]["output"]>;
  status: BillingPlanChangeStatus;
  url?: Maybe<Scalars["String"]["output"]>;
};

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

export type ApiBillingPurchase = {
  __typename?: "BillingPurchase";
  amount: Scalars["String"]["output"];
  currency: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  lines: Array<ApiBillingPurchaseLine>;
  paidAt?: Maybe<Scalars["String"]["output"]>;
  refunded: Scalars["String"]["output"];
};

export type ApiBillingPurchaseLine = {
  __typename?: "BillingPurchaseLine";
  label?: Maybe<Scalars["String"]["output"]>;
  price: Scalars["String"]["output"];
  quantity: Scalars["Int"]["output"];
};

export type ApiBillingQuote = {
  __typename?: "BillingQuote";
  amount: Scalars["String"]["output"];
  currency: Scalars["String"]["output"];
  frequency?: Maybe<Scalars["Int"]["output"]>;
  interval?: Maybe<Scalars["String"]["output"]>;
};

export type ApiBillingScheduledChange = {
  __typename?: "BillingScheduledChange";
  at: Scalars["String"]["output"];
  /** False when the provider no longer sells the current price, so the change cannot be removed. */
  canKeep: Scalars["Boolean"]["output"];
  /** Null when the subscription ends. */
  price?: Maybe<Scalars["String"]["output"]>;
};

export type ApiBillingSession = {
  __typename?: "BillingSession";
  checkoutId?: Maybe<Scalars["ID"]["output"]>;
  clientToken?: Maybe<Scalars["String"]["output"]>;
  sandbox?: Maybe<Scalars["Boolean"]["output"]>;
  transactionId?: Maybe<Scalars["String"]["output"]>;
  url?: Maybe<Scalars["String"]["output"]>;
};

export type ApiBillingSubscription = {
  __typename?: "BillingSubscription";
  cancelAtEnd: Scalars["Boolean"]["output"];
  endsAt?: Maybe<Scalars["String"]["output"]>;
  id: Scalars["ID"]["output"];
  prices: Array<Scalars["String"]["output"]>;
  quantity: Scalars["Int"]["output"];
  scheduled?: Maybe<ApiBillingScheduledChange>;
  status: Scalars["String"]["output"];
  unpaidUpgrade?: Maybe<ApiBillingUnpaidUpgrade>;
};

/** An upgrade that starts once its invoice is paid. */
export type ApiBillingUnpaidUpgrade = {
  __typename?: "BillingUnpaidUpgrade";
  /** Pass it to billingInvoice for a link to pay. */
  invoice: Scalars["ID"]["output"];
  price: Scalars["String"]["output"];
};

/** Filter operators for Boolean fields */
export type ApiBooleanFilter = {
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
export type ApiCalendarDateFilter = {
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

export type ApiCapacity = {
  __typename?: "Capacity";
  available: Scalars["Boolean"]["output"];
  enabled?: Maybe<Scalars["Boolean"]["output"]>;
  key: Scalars["String"]["output"];
  kind: Scalars["String"]["output"];
  limit?: Maybe<Scalars["Float"]["output"]>;
  mode?: Maybe<Scalars["String"]["output"]>;
  observedAt?: Maybe<Scalars["String"]["output"]>;
  reserved?: Maybe<Scalars["Float"]["output"]>;
  stale: Scalars["Boolean"]["output"];
  value?: Maybe<Scalars["Float"]["output"]>;
};

/** Filter operators for DateTime fields */
export type ApiDateTimeFilter = {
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

/** External media data (YouTube, Vimeo, etc). */
export type ApiExternalMediaData = {
  __typename?: "ExternalMediaData";
  /** External ID (YouTube video ID, Vimeo ID, etc). */
  externalId: Scalars["String"]["output"];
  /** Provider-specific metadata. */
  providerMeta?: Maybe<Scalars["JSON"]["output"]>;
};

/** A file represents a stored media asset. */
export type ApiFile = ApiNode & {
  __typename?: "File";
  /** Alt text for accessibility. */
  altText?: Maybe<Scalars["String"]["output"]>;
  /** The date and time when the file was created. */
  createdAt: Scalars["DateTime"]["output"];
  /** The date and time when the file was deleted (soft delete). */
  deletedAt?: Maybe<Scalars["DateTime"]["output"]>;
  /** Deletion error code, if any. */
  deletionErrorCode?: Maybe<Scalars["String"]["output"]>;
  /** Current deletion state (ACTIVE, SOFT_DELETED, DELETING). */
  deletionState: Scalars["String"]["output"];
  /** Image/video dimensions (null if not applicable). */
  dimensions?: Maybe<ApiMediaDimensions>;
  /** Duration in milliseconds (for video/audio). */
  durationMs?: Maybe<Scalars["Int"]["output"]>;
  /** File extension. */
  ext?: Maybe<Scalars["String"]["output"]>;
  /** External media data (for YouTube, Vimeo, etc). */
  externalData?: Maybe<ApiExternalMediaData>;
  /** The date and time when the last deletion error occurred. */
  failedAt?: Maybe<Scalars["DateTime"]["output"]>;
  /** The globally unique ID of the file. */
  id: Scalars["ID"]["output"];
  /** Whether the file has been processed. */
  isProcessed: Scalars["Boolean"]["output"];
  /** Last deletion error details. */
  lastDeletionError?: Maybe<Scalars["String"]["output"]>;
  mediaType: MediaType;
  /** Additional metadata. */
  meta?: Maybe<Scalars["JSON"]["output"]>;
  /** Media type of the file content, such as image/jpeg or application/pdf; null when unknown. */
  mimeType?: Maybe<Scalars["String"]["output"]>;
  /** Canonical provider URL before CDN routing and transforms. */
  originUrl: Scalars["String"]["output"];
  /** Original filename supplied during upload, when available. */
  originalName?: Maybe<Scalars["String"]["output"]>;
  previewFile?: Maybe<ApiFile>;
  processedAt?: Maybe<Scalars["DateTime"]["output"]>;
  processingError?: Maybe<Scalars["String"]["output"]>;
  processingStatus: MediaProcessingStatus;
  /** Storage or external-media provider responsible for this file, as identified by FileProvider. */
  provider: FileProvider;
  /** S3-specific data (only for S3 provider). */
  s3Data?: Maybe<ApiS3ObjectData>;
  /** Size in bytes (0 for external providers). */
  sizeBytes: Scalars["BigInt"]["output"];
  /** Source URL (for files uploaded from URL). */
  sourceUrl?: Maybe<Scalars["String"]["output"]>;
  sources: Array<ApiMediaSource>;
  thumbhash?: Maybe<Scalars["String"]["output"]>;
  /** The date and time when the file was last updated. */
  updatedAt: Scalars["DateTime"]["output"];
  /**
   * URL for accessing the file, resolved using the applicable CDN configuration and requested image
   * transform and country.
   */
  url: Scalars["String"]["output"];
  /** Usage summary for this file. */
  usage: ApiFileUsageSummary;
};

/** A file represents a stored media asset. */
export type ApiFileUrlArgs = {
  country?: InputMaybe<Scalars["String"]["input"]>;
  transform?: InputMaybe<ApiImageTransformInput>;
};

/** A connection to a list of File items. */
export type ApiFileConnection = {
  __typename?: "FileConnection";
  /** Edges in the returned page, each containing a resource and its pagination cursor. */
  edges: Array<ApiFileEdge>;
  /**
   * Page boundaries and availability of adjacent pages. Use the returned cursors with the pagination
   * arguments.
   */
  pageInfo: ApiPageInfo;
  /** The total number of files. */
  totalCount: Scalars["Int"]["output"];
};

/**
 * Input for creating an external media file (YouTube, Vimeo, etc).
 * Project context is determined from x-project-name header.
 */
export type ApiFileCreateExternalInput = {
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
export type ApiFileCreateInput = {
  external?: InputMaybe<ApiFileCreateExternalInput>;
  upload?: InputMaybe<ApiFileUploadInput>;
};

/** Result of creating a project file. */
export type ApiFileCreatePayload = {
  __typename?: "FileCreatePayload";
  /** The created file. */
  file?: Maybe<ApiFile>;
  /**
   * Validation and business errors reported by the mutation. An empty list indicates that no such
   * errors were reported.
   */
  userErrors: Array<ApiGenericUserError>;
};

/** Payload for file deletion. */
export type ApiFileDeletePayload = {
  __typename?: "FileDeletePayload";
  /** The ID of the deleted file. */
  deletedFileId?: Maybe<Scalars["ID"]["output"]>;
  /** Active usage when references prevent the file from moving to trash. */
  usage?: Maybe<ApiFileUsageSummary>;
  /**
   * Validation and business errors reported by the mutation. An empty list indicates that no such
   * errors were reported.
   */
  userErrors: Array<ApiGenericUserError>;
};

/** An edge in a File connection. */
export type ApiFileEdge = {
  __typename?: "FileEdge";
  /**
   * Opaque cursor identifying this position in the connection. Pass it as after or before to request
   * an adjacent page.
   */
  cursor: Scalars["String"]["output"];
  /** The resource associated with this edge. */
  node: ApiFile;
};

export type ApiFileFieldsUpdateInput = {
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

export type ApiFileLifecycleOperationInput = {
  action: FileLifecycleAction;
};

export type ApiFileOperationResult = {
  __typename?: "FileOperationResult";
  applied: Scalars["Boolean"]["output"];
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  source?: Maybe<ApiMediaSource>;
  type: FileOperationType;
};

export enum FileOperationType {
  Fields = "FIELDS",
  Lifecycle = "LIFECYCLE",
  Source = "SOURCE",
}

/** Ordering configuration for File */
export type ApiFileOrderByInput = {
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
export type ApiFileUpdateInput = {
  fields?: InputMaybe<ApiFileFieldsUpdateInput>;
  lifecycle?: InputMaybe<ApiFileLifecycleOperationInput>;
  sources?: InputMaybe<Array<ApiMediaSourceOperationInput>>;
};

/** Payload for file update. */
export type ApiFileUpdatePayload = {
  __typename?: "FileUpdatePayload";
  /** The updated file. */
  file?: Maybe<ApiFile>;
  operationResults: Array<ApiFileOperationResult>;
  /**
   * Validation and business errors reported by the mutation. An empty list indicates that no such
   * errors were reported.
   */
  userErrors: Array<ApiGenericUserError>;
};

export type ApiFileUploadFromUrlInput = {
  /** Request key for safe retries after a network failure. */
  requestKey: Scalars["String"]["input"];
  /** From 1 to 20 HTTP(S) image URLs. */
  urls: Array<Scalars["String"]["input"]>;
};

export type ApiFileUploadFromUrlItem = {
  __typename?: "FileUploadFromUrlItem";
  file?: Maybe<ApiFile>;
  position: Scalars["Int"]["output"];
  sourceUrl: Scalars["String"]["output"];
  status: FileUploadFromUrlItemStatus;
  userErrors: Array<ApiGenericUserError>;
};

export enum FileUploadFromUrlItemStatus {
  Failed = "FAILED",
  Processing = "PROCESSING",
  Queued = "QUEUED",
  Succeeded = "SUCCEEDED",
}

export type ApiFileUploadFromUrlJob = {
  __typename?: "FileUploadFromUrlJob";
  completedCount: Scalars["Int"]["output"];
  createdAt: Scalars["DateTime"]["output"];
  failedCount: Scalars["Int"]["output"];
  finishedAt?: Maybe<Scalars["DateTime"]["output"]>;
  id: Scalars["ID"]["output"];
  items: Array<ApiFileUploadFromUrlItem>;
  status: FileUploadFromUrlJobStatus;
  succeededCount: Scalars["Int"]["output"];
  totalCount: Scalars["Int"]["output"];
};

export enum FileUploadFromUrlJobStatus {
  Completed = "COMPLETED",
  Queued = "QUEUED",
  Running = "RUNNING",
}

export type ApiFileUploadFromUrlPayload = {
  __typename?: "FileUploadFromUrlPayload";
  job?: Maybe<ApiFileUploadFromUrlJob>;
  userErrors: Array<ApiGenericUserError>;
};

/** Binary file upload input. */
export type ApiFileUploadInput = {
  /** Optional accessible alternative text. */
  altText?: InputMaybe<Scalars["String"]["input"]>;
  /** The binary file to upload. */
  file: Scalars["Upload"]["input"];
};

/** Binary file upload result. */
export type ApiFileUploadPayload = {
  __typename?: "FileUploadPayload";
  file?: Maybe<ApiFile>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiFileUsageCount = {
  __typename?: "FileUsageCount";
  /** Number of unique entities referencing the file. */
  count: Scalars["Int"]["output"];
  /** Entity type (user, organization, project, etc). */
  entityType: Scalars["String"]["output"];
};

/** Ordering configuration for FileUsage */
export type ApiFileUsageOrderByInput = {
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

export type ApiFileUsageSummary = {
  __typename?: "FileUsageSummary";
  /** Usage breakdown by entity type. */
  byEntity: Array<ApiFileUsageCount>;
  /** Whether the file is active (not soft-deleted). */
  fileActive: Scalars["Boolean"]["output"];
  /** Total number of unique entities referencing the file. */
  totalCount: Scalars["Int"]["output"];
};

/** Filter conditions for FileUsage */
export type ApiFileUsageWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<ApiFileUsageWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<ApiFileUsageWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<ApiFileUsageWhereInput>>;
  /** Filter by count */
  count?: InputMaybe<ApiIntFilter>;
};

/** Filter conditions for File */
export type ApiFileWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<ApiFileWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<ApiFileWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<ApiFileWhereInput>>;
  /** Filter by createdAt */
  createdAt?: InputMaybe<ApiDateTimeFilter>;
  /** Filter by durationMs */
  durationMs?: InputMaybe<ApiIntFilter>;
  /** Filter by ext */
  ext?: InputMaybe<ApiStringFilter>;
  /** Filter by height */
  height?: InputMaybe<ApiIntFilter>;
  /** Filter by id */
  id?: InputMaybe<ApiIdFilter>;
  /** Filter by isProcessed */
  isProcessed?: InputMaybe<ApiBooleanFilter>;
  /** Filter by mediaType */
  mediaType?: InputMaybe<ApiStringFilter>;
  /** Filter by mimeType */
  mimeType?: InputMaybe<ApiStringFilter>;
  /** Filter by originalName */
  originalName?: InputMaybe<ApiStringFilter>;
  /** Filter by processingStatus */
  processingStatus?: InputMaybe<ApiStringFilter>;
  /** Filter by provider */
  provider?: InputMaybe<ApiStringFilter>;
  /** Filter by sizeBytes */
  sizeBytes?: InputMaybe<ApiIntFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<ApiDateTimeFilter>;
  /** Filter by related usage */
  usage?: InputMaybe<ApiFileUsageWhereInput>;
  /** Filter by width */
  width?: InputMaybe<ApiIntFilter>;
};

/** Filter operators for Float fields */
export type ApiFloatFilter = {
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

/** A generic user-facing mutation error. */
export type ApiGenericUserError = ApiUserError & {
  __typename?: "GenericUserError";
  code?: Maybe<Scalars["String"]["output"]>;
  field?: Maybe<Array<Scalars["String"]["output"]>>;
  message: Scalars["String"]["output"];
};

/** Filter operators for ID fields */
export type ApiIdFilter = {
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

export type ApiImageTransformInput = {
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
export type ApiIntFilter = {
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
export type ApiLocalDateTimeFilter = {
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

/** Image/video dimensions. */
export type ApiMediaDimensions = {
  __typename?: "MediaDimensions";
  /** Height in pixels. */
  height: Scalars["Int"]["output"];
  /** Width in pixels. */
  width: Scalars["Int"]["output"];
};

export enum MediaProcessingStatus {
  Failed = "FAILED",
  Pending = "PENDING",
  Processing = "PROCESSING",
  Ready = "READY",
}

export type ApiMediaSource = {
  __typename?: "MediaSource";
  createdAt: Scalars["DateTime"]["output"];
  format: Scalars["String"]["output"];
  kind: Scalars["String"]["output"];
  sortOrder: Scalars["Int"]["output"];
  sourceFile: ApiFile;
};

export enum MediaSourceOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Update = "UPDATE",
}

export type ApiMediaSourceOperationInput = {
  action: MediaSourceOperationAction;
  sourceFileId: Scalars["ID"]["input"];
  values?: InputMaybe<ApiMediaSourceValuesInput>;
};

export type ApiMediaSourceValuesInput = {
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

/**
 * Member with role assignment.
 * Used for both org-level (domain = "org") and project-level (domain = "project:uuid").
 */
export type ApiMember = {
  __typename?: "Member";
  /** When access was granted. */
  grantedAt: Scalars["DateTime"]["output"];
  /** User who granted access. */
  grantedBy?: Maybe<ApiUser>;
  /** Unique identifier. */
  id: Scalars["ID"]["output"];
  /**
   * Whether this member is the organization owner.
   * Owner bypasses all authorization checks within the organization.
   * Only applicable for org-level membership (domain = "org").
   */
  isOwner: Scalars["Boolean"]["output"];
  /** Role name. */
  role: Scalars["String"]["output"];
  /** User reference. */
  user: ApiUser;
};

/** Grant the first role in this domain to an existing organization member. */
export type ApiMemberAccessGrantInput = {
  domain: Scalars["String"]["input"];
  role: Scalars["String"]["input"];
  userId: Scalars["ID"]["input"];
};

/** Input for removing member's access. */
export type ApiMemberAccessRemoveInput = {
  /** Domain to remove access from. */
  domain: Scalars["String"]["input"];
  /** User ID. */
  userId: Scalars["ID"]["input"];
};

/** Input for inviting a member to organization. */
export type ApiMemberInviteInput = {
  /** Email address of the user to invite. */
  email: Scalars["Email"]["input"];
  /** Role assignments (at least one required). */
  roles: Array<ApiRoleAssignment>;
};

/** Input for removing a member from organization. */
export type ApiMemberRemoveInput = {
  /** User ID of the member to remove. */
  userId: Scalars["ID"]["input"];
};

/** Input for changing member's role. */
export type ApiMemberRoleChangeInput = {
  /** Domain ("org" for organization, or "project:{uuid}"). */
  domain: Scalars["String"]["input"];
  /** New role name. */
  role: Scalars["String"]["input"];
  /** User ID. */
  userId: Scalars["ID"]["input"];
};

/**
 * Membership — universal container for members and roles.
 * Used for both Organization and Project.
 * Domain determines context: orgId for org-level, projectId for project-level.
 */
export type ApiMembership = {
  __typename?: "Membership";
  /** Available resources for role editor (org-level only). */
  availableResources?: Maybe<Array<ApiResourceDefinition>>;
  /** Domain identifier ("org" for organization, or "project:uuid"). */
  domain: Scalars["String"]["output"];
  /** All members with access to this domain. */
  members: Array<ApiMember>;
  /** Organization ID (required for casbin queries). */
  organizationId: Scalars["ID"]["output"];
  /** All roles available in this organization. */
  roles: Array<ApiRole>;
};

export type ApiMutation = {
  __typename?: "Mutation";
  /** Re-checks the current application configuration without creating a domain account. */
  appInstallationCheckReadiness: ApiAppInstallationCheckReadinessPayload;
  /** Create an App installation in the current project. */
  appInstallationCreate: ApiAppInstallationCreatePayload;
  /**
   * Delete an App installation from the current project.
   *
   * The current domain implementation may perform this as a soft delete, but it remains a distinct
   * aggregate delete command and is not an AppInstallationUpdate operation.
   */
  appInstallationDelete: ApiAppInstallationDeletePayload;
  /** Apply an ordered set of operations to an existing App installation. */
  appInstallationUpdate: ApiAppInstallationUpdatePayload;
  /** Create an application realm. */
  applicationCreate: ApiApplicationCreatePayload;
  /** Update application metadata. */
  applicationUpdate: ApiApplicationUpdatePayload;
  auditCommentCreate: ApiAuditCommentCreatePayload;
  billingCheckout: ApiBillingSession;
  /**
   * Move the active subscription to another price. A higher plan charges the difference for the current
   * period and starts once it is paid. Without a price the subscription ends with the paid period.
   */
  billingPlanChange: ApiBillingPlanChange;
  /** Remove a scheduled plan change. Returns false when nothing was scheduled. */
  billingPlanKeep: Scalars["Boolean"]["output"];
  billingPortal: ApiBillingSession;
  billingRefresh: Scalars["Boolean"]["output"];
  fileCreate: ApiFileCreatePayload;
  fileDelete: ApiFileDeletePayload;
  fileUpdate: ApiFileUpdatePayload;
  fileUploadFromUrl: ApiFileUploadFromUrlPayload;
  notificationConfigurationUpdate: ApiNotificationConfigurationUpdatePayload;
  notificationSendTest: ApiNotificationSendTestPayload;
  /** Create an organization owned by the current user or accept an owner invitation. */
  organizationCreate: ApiOrganizationCreatePayload;
  /** Request organization deletion with a 30-day recovery period. */
  organizationDelete: ApiOrganizationDeletePayload;
  /** Uploads an image that the selected organization can use as its logo. Requires org.profile:write. */
  organizationLogoUpload: ApiFileUploadPayload;
  /**
   * Update organization.
   * All operations commit together. Fields require org.profile:write.
   * Ownership requires a reauthenticated recipient with the system admin role. Invite, grant and change
   * require org.members:write and delegation. Removals require org.members:admin.
   * Roles run last. Creation and editing require org.roles:write, deletion requires org.roles:admin.
   */
  organizationUpdate: ApiOrganizationUpdatePayload;
  profileAvatarUpload: ApiFileUploadPayload;
  /** Create a new project. */
  projectCreate: ApiProjectCreatePayload;
  /** Request project deletion with a 30-day recovery period. */
  projectDelete: ApiProjectDeletePayload;
  /** Replace the name and display name of the selected project together. */
  projectUpdate: ApiProjectUpdatePayload;
  /** Propose a transfer to an active organization administrator without changing the owner. */
  proposeOwnership: ApiOwnershipProposalPayload;
  smtpConfigurationCreate: ApiSmtpConfigurationCreatePayload;
  smtpConfigurationDelete: ApiSmtpConfigurationDeletePayload;
  smtpConfigurationUpdate: ApiSmtpConfigurationUpdatePayload;
  userUpdate: ApiUserUpdatePayload;
};

export type ApiMutationAppInstallationCheckReadinessArgs = {
  appInstallationId: Scalars["ID"]["input"];
  capability?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiMutationAppInstallationCreateArgs = {
  input: ApiAppInstallationCreateInput;
};

export type ApiMutationAppInstallationDeleteArgs = {
  appInstallationId: Scalars["ID"]["input"];
};

export type ApiMutationAppInstallationUpdateArgs = {
  appInstallationId: Scalars["ID"]["input"];
  operations: ApiAppInstallationUpdateInput;
};

export type ApiMutationApplicationCreateArgs = {
  input: ApiApplicationCreateInput;
};

export type ApiMutationApplicationUpdateArgs = {
  applicationId: Scalars["ID"]["input"];
  operations: ApiApplicationUpdateInput;
  organizationId: Scalars["ID"]["input"];
};

export type ApiMutationAuditCommentCreateArgs = {
  input: ApiAuditCommentCreateInput;
};

export type ApiMutationBillingCheckoutArgs = {
  billingEmail?: InputMaybe<Scalars["String"]["input"]>;
  expectedQuantity?: InputMaybe<Scalars["Int"]["input"]>;
  orgName?: InputMaybe<Scalars["String"]["input"]>;
  price: Scalars["String"]["input"];
  requestId: Scalars["ID"]["input"];
  returnTo?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiMutationBillingPlanChangeArgs = {
  price?: InputMaybe<Scalars["String"]["input"]>;
  requestId: Scalars["ID"]["input"];
};

export type ApiMutationBillingPlanKeepArgs = {
  requestId: Scalars["ID"]["input"];
};

export type ApiMutationBillingPortalArgs = {
  orgName?: InputMaybe<Scalars["String"]["input"]>;
  returnTo?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiMutationFileCreateArgs = {
  input: ApiFileCreateInput;
};

export type ApiMutationFileDeleteArgs = {
  fileId: Scalars["ID"]["input"];
  permanent?: Scalars["Boolean"]["input"];
};

export type ApiMutationFileUpdateArgs = {
  fileId: Scalars["ID"]["input"];
  operations: ApiFileUpdateInput;
};

export type ApiMutationFileUploadFromUrlArgs = {
  input: ApiFileUploadFromUrlInput;
};

export type ApiMutationNotificationConfigurationUpdateArgs = {
  operations: ApiNotificationConfigurationUpdateInput;
};

export type ApiMutationNotificationSendTestArgs = {
  input: ApiNotificationTestMessageInput;
};

export type ApiMutationOrganizationCreateArgs = {
  input: ApiOrganizationCreateInput;
};

export type ApiMutationOrganizationDeleteArgs = {
  commandKey: Scalars["String"]["input"];
  handle: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
};

export type ApiMutationOrganizationLogoUploadArgs = {
  input: ApiFileUploadInput;
};

export type ApiMutationOrganizationUpdateArgs = {
  operations: ApiOrganizationUpdateInput;
  organizationId: Scalars["ID"]["input"];
};

export type ApiMutationProfileAvatarUploadArgs = {
  input: ApiFileUploadInput;
};

export type ApiMutationProjectCreateArgs = {
  input: ApiProjectCreateInput;
};

export type ApiMutationProjectDeleteArgs = {
  commandKey: Scalars["String"]["input"];
  projectId: Scalars["ID"]["input"];
};

export type ApiMutationProjectUpdateArgs = {
  operations: ApiProjectUpdateInput;
  projectId: Scalars["ID"]["input"];
};

export type ApiMutationProposeOwnershipArgs = {
  commandKey: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  recipientId: Scalars["ID"]["input"];
};

export type ApiMutationSmtpConfigurationCreateArgs = {
  input: ApiSmtpConfigurationCreateInput;
};

export type ApiMutationSmtpConfigurationDeleteArgs = {
  smtpConfigurationId: Scalars["ID"]["input"];
};

export type ApiMutationSmtpConfigurationUpdateArgs = {
  operations: ApiSmtpConfigurationUpdateInput;
  smtpConfigurationId: Scalars["ID"]["input"];
};

export type ApiMutationUserUpdateArgs = {
  operations: ApiUserUpdateInput;
};

/**
 * An object addressable by a Relay global ID.
 *
 * Consumers must treat the encoded ID as opaque.
 */
export type ApiNode = {
  /** Relay global ID of the object. */
  id: Scalars["ID"]["output"];
};

export enum NotificationAudience {
  Staff = "STAFF",
  User = "USER",
}

export enum NotificationChannel {
  Email = "EMAIL",
  Sms = "SMS",
}

export type ApiNotificationChannelOperationInput = {
  values: ApiNotificationChannelSettingInput;
};

export type ApiNotificationChannelSetEnabledPayload = {
  __typename?: "NotificationChannelSetEnabledPayload";
  setting?: Maybe<ApiNotificationChannelSetting>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiNotificationChannelSetting = {
  __typename?: "NotificationChannelSetting";
  channel: NotificationChannel;
  definitionKey: Scalars["String"]["output"];
  enabled: Scalars["Boolean"]["output"];
  replyTo?: Maybe<Scalars["String"]["output"]>;
  senderEmail?: Maybe<Scalars["String"]["output"]>;
  senderName?: Maybe<Scalars["String"]["output"]>;
  updatedAt?: Maybe<Scalars["DateTime"]["output"]>;
};

export type ApiNotificationChannelSettingInput = {
  channel: NotificationChannel;
  enabled: Scalars["Boolean"]["input"];
  key: Scalars["String"]["input"];
  replyTo?: InputMaybe<Scalars["String"]["input"]>;
  senderEmail?: InputMaybe<Scalars["String"]["input"]>;
  senderName?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiNotificationConfigurationOperationResult = {
  __typename?: "NotificationConfigurationOperationResult";
  applied: Scalars["Boolean"]["output"];
  channelSetting?: Maybe<ApiNotificationChannelSetting>;
  definitionSetting?: Maybe<ApiNotificationDefinitionSetting>;
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  staffRecipient?: Maybe<ApiStaffNotificationRecipient>;
  template?: Maybe<ApiNotificationEffectiveTemplate>;
  type: NotificationConfigurationOperationType;
};

export enum NotificationConfigurationOperationType {
  Channel = "CHANNEL",
  Definition = "DEFINITION",
  StaffRecipient = "STAFF_RECIPIENT",
  Template = "TEMPLATE",
}

export type ApiNotificationConfigurationUpdateInput = {
  channels?: InputMaybe<Array<ApiNotificationChannelOperationInput>>;
  definitions?: InputMaybe<Array<ApiNotificationDefinitionOperationInput>>;
  staffRecipients?: InputMaybe<Array<ApiStaffNotificationRecipientOperationInput>>;
  templates?: InputMaybe<Array<ApiNotificationTemplateOperationInput>>;
};

export type ApiNotificationConfigurationUpdatePayload = {
  __typename?: "NotificationConfigurationUpdatePayload";
  operationResults: Array<ApiNotificationConfigurationOperationResult>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiNotificationDefinition = {
  __typename?: "NotificationDefinition";
  activeChannels: Array<NotificationChannel>;
  allowedChannels: Array<NotificationChannel>;
  audience: NotificationAudience;
  channelSettings: Array<ApiNotificationChannelSetting>;
  defaultChannels: Array<NotificationChannel>;
  enabled: Scalars["Boolean"]["output"];
  key: Scalars["String"]["output"];
  optional: Scalars["Boolean"]["output"];
  template: ApiNotificationEffectiveTemplate;
  title: Scalars["String"]["output"];
  variables: Array<ApiNotificationTemplateVariable>;
};

export type ApiNotificationDefinitionTemplateArgs = {
  channel: NotificationChannel;
  locale: LocaleCode;
};

export type ApiNotificationDefinitionOperationInput = {
  enabled: Scalars["Boolean"]["input"];
  key: Scalars["String"]["input"];
};

export type ApiNotificationDefinitionSetEnabledInput = {
  enabled: Scalars["Boolean"]["input"];
  key: Scalars["String"]["input"];
};

export type ApiNotificationDefinitionSetEnabledPayload = {
  __typename?: "NotificationDefinitionSetEnabledPayload";
  setting?: Maybe<ApiNotificationDefinitionSetting>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiNotificationDefinitionSetting = {
  __typename?: "NotificationDefinitionSetting";
  definitionKey: Scalars["String"]["output"];
  enabled: Scalars["Boolean"]["output"];
  updatedAt: Scalars["DateTime"]["output"];
};

export type ApiNotificationEffectiveTemplate = {
  __typename?: "NotificationEffectiveTemplate";
  bodyTemplate: Scalars["String"]["output"];
  channel: NotificationChannel;
  key: Scalars["String"]["output"];
  locale: LocaleCode;
  plainTextTemplate?: Maybe<Scalars["String"]["output"]>;
  revision?: Maybe<Scalars["Int"]["output"]>;
  revisionId?: Maybe<Scalars["ID"]["output"]>;
  source: Scalars["String"]["output"];
  sourceVersion?: Maybe<Scalars["String"]["output"]>;
  subjectTemplate?: Maybe<Scalars["String"]["output"]>;
};

export type ApiNotificationPreview = {
  __typename?: "NotificationPreview";
  html?: Maybe<Scalars["String"]["output"]>;
  locale: LocaleCode;
  sms?: Maybe<ApiNotificationSmsMetrics>;
  subject?: Maybe<Scalars["String"]["output"]>;
  text: Scalars["String"]["output"];
  warnings: Array<Scalars["String"]["output"]>;
};

export type ApiNotificationPreviewInput = {
  bodyTemplate?: InputMaybe<Scalars["String"]["input"]>;
  channel: NotificationChannel;
  key: Scalars["String"]["input"];
  locale?: InputMaybe<LocaleCode>;
  plainTextTemplate?: InputMaybe<Scalars["String"]["input"]>;
  subjectTemplate?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiNotificationPreviewPayload = {
  __typename?: "NotificationPreviewPayload";
  preview?: Maybe<ApiNotificationPreview>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiNotificationSendTestPayload = {
  __typename?: "NotificationSendTestPayload";
  userErrors: Array<ApiGenericUserError>;
  workflow?: Maybe<ApiNotificationWorkflowPayload>;
};

export type ApiNotificationSmsMetrics = {
  __typename?: "NotificationSmsMetrics";
  encoding: Scalars["String"]["output"];
  length: Scalars["Int"]["output"];
  segmentCount: Scalars["Int"]["output"];
};

export type ApiNotificationTemplateOperationInput = {
  values: ApiNotificationTemplateUpdateInput;
};

export type ApiNotificationTemplateUpdateInput = {
  bodyTemplate: Scalars["String"]["input"];
  channel: NotificationChannel;
  key: Scalars["String"]["input"];
  locale: LocaleCode;
  plainTextTemplate?: InputMaybe<Scalars["String"]["input"]>;
  subjectTemplate?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiNotificationTemplateUpdatePayload = {
  __typename?: "NotificationTemplateUpdatePayload";
  template?: Maybe<ApiNotificationEffectiveTemplate>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiNotificationTemplateVariable = {
  __typename?: "NotificationTemplateVariable";
  children?: Maybe<Array<ApiNotificationTemplateVariable>>;
  description: Scalars["String"]["output"];
  path: Scalars["String"]["output"];
  required: Scalars["Boolean"]["output"];
  type: Scalars["String"]["output"];
};

export type ApiNotificationTestMessageInput = {
  channel: NotificationChannel;
  email?: InputMaybe<Scalars["String"]["input"]>;
  key: Scalars["String"]["input"];
  locale?: InputMaybe<LocaleCode>;
  name?: InputMaybe<Scalars["String"]["input"]>;
  phone?: InputMaybe<Scalars["String"]["input"]>;
  recipientId?: InputMaybe<Scalars["ID"]["input"]>;
  userId?: InputMaybe<Scalars["ID"]["input"]>;
};

export type ApiNotificationWorkflowPayload = {
  __typename?: "NotificationWorkflowPayload";
  accepted: Scalars["Boolean"]["output"];
  workflowId: Scalars["String"]["output"];
};

/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type ApiOrganization = ApiNode & {
  __typename?: "Organization";
  application?: Maybe<ApiApplication>;
  /** Applications owned by this organization. */
  applications: ApiApplicationConnection;
  /** Timestamp when the organization was created. */
  createdAt: Scalars["DateTime"]["output"];
  /** Display name (e.g., "Acme Corp"). */
  displayName: Scalars["String"]["output"];
  /** Unique identifier. */
  id: Scalars["ID"]["output"];
  /** Organization logo (from Media service). */
  logo?: Maybe<ApiFile>;
  /** All memberships, including users without assignments. Requires org.members:read. */
  members: ApiOrganizationMemberConnection;
  /** Membership info (members + roles). Domain = orgId. */
  membership: ApiMembership;
  /** URL-friendly unique identifier. */
  name: Scalars["String"]["output"];
  /** Timestamp when the organization was last updated. */
  updatedAt?: Maybe<Scalars["DateTime"]["output"]>;
};

/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type ApiOrganizationApplicationArgs = {
  id: Scalars["ID"]["input"];
};

/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type ApiOrganizationApplicationsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  orderBy?: InputMaybe<Array<ApiApplicationOrderByInput>>;
  where?: InputMaybe<ApiApplicationWhereInput>;
};

/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type ApiOrganizationMembersArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
};

/** A connection to a list of Organization items. */
export type ApiOrganizationConnection = {
  __typename?: "OrganizationConnection";
  /** Edges in the returned page, each containing a resource and its pagination cursor. */
  edges: Array<ApiOrganizationEdge>;
  /**
   * Page boundaries and availability of adjacent pages. Use the returned cursors with the pagination
   * arguments.
   */
  pageInfo: ApiPageInfo;
  /** The total number of organizations. */
  totalCount: Scalars["Int"]["output"];
};

/** Input for creating an organization. */
export type ApiOrganizationCreateInput = {
  /** Optional retry key of 1 to 200 characters after trimming. */
  commandKey?: InputMaybe<Scalars["String"]["input"]>;
  /** Display name. */
  displayName: Scalars["String"]["input"];
  /** Invitation accepted by the verified recipient. */
  invitationId?: InputMaybe<Scalars["ID"]["input"]>;
  /** URL-friendly unique identifier. */
  name: Scalars["String"]["input"];
};

export type ApiOrganizationCreatePayload = {
  __typename?: "OrganizationCreatePayload";
  organization?: Maybe<ApiOrganization>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiOrganizationDeletePayload = {
  __typename?: "OrganizationDeletePayload";
  cutoffAt?: Maybe<Scalars["String"]["output"]>;
  lifecycleGeneration?: Maybe<Scalars["Int"]["output"]>;
  organizationId?: Maybe<Scalars["ID"]["output"]>;
  purgeDeadlineAt?: Maybe<Scalars["String"]["output"]>;
  requestId?: Maybe<Scalars["ID"]["output"]>;
  state?: Maybe<Scalars["String"]["output"]>;
  userErrors: Array<ApiGenericUserError>;
};

/** An edge in an Organization connection. */
export type ApiOrganizationEdge = {
  __typename?: "OrganizationEdge";
  /**
   * Opaque cursor identifying this position in the connection. Pass it as after or before to request
   * an adjacent page.
   */
  cursor: Scalars["String"]["output"];
  /** The resource associated with this edge. */
  node: ApiOrganization;
};

export type ApiOrganizationFieldsInput = {
  /** New display name. */
  displayName?: InputMaybe<Scalars["String"]["input"]>;
  /** Media file ID for the logo. Pass null to remove logo. */
  logoId?: InputMaybe<Scalars["ID"]["input"]>;
  /** New name (URL-friendly identifier). */
  name?: InputMaybe<Scalars["String"]["input"]>;
};

/** Supply exactly one non-empty organization key. */
export type ApiOrganizationLookupInput = {
  id?: InputMaybe<Scalars["ID"]["input"]>;
  name?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiOrganizationMember = {
  __typename?: "OrganizationMember";
  id: Scalars["ID"]["output"];
  isOwner: Scalars["Boolean"]["output"];
  user: ApiUser;
};

export type ApiOrganizationMemberConnection = {
  __typename?: "OrganizationMemberConnection";
  edges: Array<ApiOrganizationMemberEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

export type ApiOrganizationMemberEdge = {
  __typename?: "OrganizationMemberEdge";
  cursor: Scalars["String"]["output"];
  node: ApiOrganizationMember;
};

export enum OrganizationMemberOperationAction {
  ChangeRole = "CHANGE_ROLE",
  GrantAccess = "GRANT_ACCESS",
  Invite = "INVITE",
  Remove = "REMOVE",
  RemoveAccess = "REMOVE_ACCESS",
}

export type ApiOrganizationMemberOperationInput = {
  action: OrganizationMemberOperationAction;
  changeRole?: InputMaybe<ApiMemberRoleChangeInput>;
  grantAccess?: InputMaybe<ApiMemberAccessGrantInput>;
  invite?: InputMaybe<ApiMemberInviteInput>;
  remove?: InputMaybe<ApiMemberRemoveInput>;
  removeAccess?: InputMaybe<ApiMemberAccessRemoveInput>;
};

export type ApiOrganizationOperationResult = {
  __typename?: "OrganizationOperationResult";
  applied: Scalars["Boolean"]["output"];
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  member?: Maybe<ApiMember>;
  position: Scalars["Int"]["output"];
  role?: Maybe<ApiRole>;
  type: OrganizationOperationType;
};

export enum OrganizationOperationType {
  Fields = "FIELDS",
  Member = "MEMBER",
  Ownership = "OWNERSHIP",
  Role = "ROLE",
}

/** Ordering configuration for Organization. */
export type ApiOrganizationOrderByInput = {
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

export type ApiOrganizationOwnershipOperationInput = {
  /** Stable retry key for the entire atomic update. */
  commandKey: Scalars["String"]["input"];
  /** Open proposal addressed to the authenticated recipient. */
  proposalId: Scalars["ID"]["input"];
};

export type ApiOrganizationRoleDeleteInput = {
  roleId: Scalars["ID"]["input"];
};

export enum OrganizationRoleOperationAction {
  Create = "CREATE",
  Delete = "DELETE",
  Update = "UPDATE",
}

/** Supply exactly the branch matching action. Role IDs must already exist. */
export type ApiOrganizationRoleOperationInput = {
  action: OrganizationRoleOperationAction;
  create?: InputMaybe<ApiRoleCreateInput>;
  delete?: InputMaybe<ApiOrganizationRoleDeleteInput>;
  update?: InputMaybe<ApiOrganizationRoleUpdateInput>;
};

export type ApiOrganizationRoleUpdateInput = {
  operations: ApiRoleUpdateInput;
  roleId: Scalars["ID"]["input"];
};

/** Input for updating organization. */
export type ApiOrganizationUpdateInput = {
  fields?: InputMaybe<ApiOrganizationFieldsInput>;
  members?: InputMaybe<Array<ApiOrganizationMemberOperationInput>>;
  ownership?: InputMaybe<ApiOrganizationOwnershipOperationInput>;
  roles?: InputMaybe<Array<ApiOrganizationRoleOperationInput>>;
};

export type ApiOrganizationUpdatePayload = {
  __typename?: "OrganizationUpdatePayload";
  operationResults: Array<ApiOrganizationOperationResult>;
  organization?: Maybe<ApiOrganization>;
  userErrors: Array<ApiGenericUserError>;
};

/** Filter conditions for Organization. */
export type ApiOrganizationWhereInput = {
  /** Matches resources that satisfy every supplied condition. */
  _and?: InputMaybe<Array<ApiOrganizationWhereInput>>;
  /** Matches resources that do not satisfy the supplied condition. */
  _not?: InputMaybe<ApiOrganizationWhereInput>;
  /** Matches resources that satisfy at least one supplied condition. */
  _or?: InputMaybe<Array<ApiOrganizationWhereInput>>;
  /** Filter by createdAt. */
  createdAt?: InputMaybe<ApiDateTimeFilter>;
  /** Filter by displayName. */
  displayName?: InputMaybe<ApiStringFilter>;
  /** Filter by id. */
  id?: InputMaybe<ApiIdFilter>;
  /** Filter by name. */
  name?: InputMaybe<ApiStringFilter>;
  /** Filter by updatedAt. */
  updatedAt?: InputMaybe<ApiDateTimeFilter>;
};

export type ApiOwnershipOffer = {
  __typename?: "OwnershipOffer";
  displayName: Scalars["String"]["output"];
  handle: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  kind: Scalars["String"]["output"];
};

export type ApiOwnershipProposalPayload = {
  __typename?: "OwnershipProposalPayload";
  proposalId?: Maybe<Scalars["ID"]["output"]>;
  userErrors: Array<ApiGenericUserError>;
};

/** Relay pagination metadata shared with existing Admin subgraphs. */
export type ApiPageInfo = {
  __typename?: "PageInfo";
  /** Opaque cursor of the last edge, or null for an empty page. */
  endCursor?: Maybe<Scalars["String"]["output"]>;
  /** Whether another page exists after endCursor. */
  hasNextPage: Scalars["Boolean"]["output"];
  /** Whether another page exists before startCursor. */
  hasPreviousPage: Scalars["Boolean"]["output"];
  /** Opaque cursor of the first edge, or null for an empty page. */
  startCursor?: Maybe<Scalars["String"]["output"]>;
};

/** An organization-owned tenant and authorization domain. */
export type ApiProject = ApiNode & {
  __typename?: "Project";
  createdAt: Scalars["DateTime"]["output"];
  displayName: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  membership: ApiMembership;
  /** Globally unique slug of a non-deleted project. */
  name: Scalars["String"]["output"];
  organization?: Maybe<ApiOrganization>;
  status: ProjectStatus;
  updatedAt: Scalars["DateTime"]["output"];
};

export type ApiProjectConnection = {
  __typename?: "ProjectConnection";
  edges: Array<ApiProjectEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

export type ApiProjectCreateInput = {
  displayName: Scalars["String"]["input"];
  name: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  status?: InputMaybe<ProjectStatus>;
};

export type ApiProjectCreatePayload = {
  __typename?: "ProjectCreatePayload";
  project?: Maybe<ApiProject>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiProjectDeletePayload = {
  __typename?: "ProjectDeletePayload";
  cutoffAt?: Maybe<Scalars["String"]["output"]>;
  lifecycleGeneration?: Maybe<Scalars["Int"]["output"]>;
  projectId?: Maybe<Scalars["ID"]["output"]>;
  purgeDeadlineAt?: Maybe<Scalars["String"]["output"]>;
  requestId?: Maybe<Scalars["ID"]["output"]>;
  state?: Maybe<Scalars["String"]["output"]>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiProjectEdge = {
  __typename?: "ProjectEdge";
  cursor: Scalars["String"]["output"];
  node: ApiProject;
};

export type ApiProjectIdentityInput = {
  displayName: Scalars["String"]["input"];
  name: Scalars["String"]["input"];
};

export enum ProjectStatus {
  Active = "ACTIVE",
  Inactive = "INACTIVE",
}

export type ApiProjectUpdateInput = {
  identity: ApiProjectIdentityInput;
};

export type ApiProjectUpdateOperationResult = {
  __typename?: "ProjectUpdateOperationResult";
  applied: Scalars["Boolean"]["output"];
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  type: ProjectUpdateOperationType;
};

export enum ProjectUpdateOperationType {
  IdentityUpdate = "IDENTITY_UPDATE",
}

export type ApiProjectUpdatePayload = {
  __typename?: "ProjectUpdatePayload";
  operationResults: Array<ApiProjectUpdateOperationResult>;
  project?: Maybe<ApiProject>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiQuery = {
  __typename?: "Query";
  /**
   * Admin extensions available to the current user in the current project or organization: UI of services for which
   * the user has all required permissions, and UI of Apps with an active installation in the project. Sorted
   * by `key`.
   */
  adminExtensions: Array<ApiAdminExtension>;
  /** Returns an App installation by its global ID. */
  appInstallation?: Maybe<ApiAppInstallation>;
  /** List bundled Apps and their installation state for the current project. */
  apps: ApiAppConnection;
  auditActivityLog: ApiAuditActivityConnection;
  auditEntries: ApiAuditEntryConnection;
  /**
   * Check authorization for current user.
   * Used for server-side permission checks.
   * A decision does not authorize later operations.
   */
  authorizationCheck: ApiAuthorizePayload;
  billingAccount?: Maybe<ApiBillingAccount>;
  billingCheckoutResult: BillingCheckoutStatus;
  /** Overdue invoices with links to pay them at the provider. */
  billingDebts: Array<ApiBillingDebt>;
  /** A fresh provider link to the invoice of a purchase or of an unpaid upgrade. */
  billingInvoice?: Maybe<Scalars["String"]["output"]>;
  /** The current owner's latest checkout that can still be paid. */
  billingPendingCheckout?: Maybe<ApiBillingPendingCheckout>;
  billingPricing: Array<ApiBillingOffer>;
  /** Returns the current project from context. */
  currentProject?: Maybe<ApiProject>;
  /** Returns current authenticated admin user. */
  currentUser?: Maybe<ApiUser>;
  /** Returns a file by ID. */
  file?: Maybe<ApiFile>;
  fileUploadFromUrlJob?: Maybe<ApiFileUploadFromUrlJob>;
  /**
   * Returns files owned by the selected project, with filtering, sorting, and cursor pagination. The
   * state argument controls whether active files, deleted files, or both are included. A project without
   * a media asset group returns an empty connection.
   */
  files: ApiFileConnection;
  notificationDefinitions: Array<ApiNotificationDefinition>;
  notificationPreview: ApiNotificationPreviewPayload;
  notificationStaffRecipients: Array<ApiStaffNotificationRecipient>;
  organization?: Maybe<ApiOrganization>;
  organizationAuditEntries: ApiAuditEntryConnection;
  organizationCapacity: Array<ApiCapacity>;
  /**
   * Returns all organizations the current user has access to with cursor pagination.
   * Returns empty connection if not authenticated.
   */
  organizations: ApiOrganizationConnection;
  ownershipOffers: Array<ApiOwnershipOffer>;
  /** Returns all projects accessible to the current user in the organization. */
  projects: ApiProjectConnection;
  smtpConfiguration?: Maybe<ApiSmtpConfiguration>;
  smtpConfigurations: ApiSmtpConfigurationConnection;
  smtpProviderPresets: Array<ApiSmtpProviderPreset>;
  tenantInstance?: Maybe<ApiTenantInstance>;
};

export type ApiQueryAppInstallationArgs = {
  id: Scalars["ID"]["input"];
};

export type ApiQueryAppsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  orderBy?: InputMaybe<Array<ApiAppOrderByInput>>;
  where?: InputMaybe<ApiAppWhereInput>;
};

export type ApiQueryAuditActivityLogArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  entityId: Scalars["ID"]["input"];
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
};

export type ApiQueryAuditEntriesArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  where?: InputMaybe<ApiAuditEntryWhereInput>;
};

export type ApiQueryAuthorizationCheckArgs = {
  input: ApiAuthorizeInput;
};

export type ApiQueryBillingCheckoutResultArgs = {
  checkoutId: Scalars["ID"]["input"];
  price: Scalars["String"]["input"];
  requestId: Scalars["ID"]["input"];
};

export type ApiQueryBillingInvoiceArgs = {
  purchaseId: Scalars["ID"]["input"];
};

export type ApiQueryFileArgs = {
  id: Scalars["ID"]["input"];
};

export type ApiQueryFileUploadFromUrlJobArgs = {
  id: Scalars["ID"]["input"];
};

export type ApiQueryFilesArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  orderBy?: InputMaybe<Array<ApiFileOrderByInput>>;
  state?: InputMaybe<FileStateScope>;
  where?: InputMaybe<ApiFileWhereInput>;
};

export type ApiQueryNotificationDefinitionsArgs = {
  key?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiQueryNotificationPreviewArgs = {
  input: ApiNotificationPreviewInput;
};

export type ApiQueryOrganizationArgs = {
  by: ApiOrganizationLookupInput;
};

export type ApiQueryOrganizationAuditEntriesArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  where?: InputMaybe<ApiAuditEntryWhereInput>;
};

export type ApiQueryOrganizationsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  orderBy?: InputMaybe<Array<ApiOrganizationOrderByInput>>;
  where?: InputMaybe<ApiOrganizationWhereInput>;
};

export type ApiQueryProjectsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
  organizationId: Scalars["ID"]["input"];
};

export type ApiQuerySmtpConfigurationArgs = {
  id: Scalars["ID"]["input"];
};

export type ApiQuerySmtpConfigurationsArgs = {
  after?: InputMaybe<Scalars["String"]["input"]>;
  before?: InputMaybe<Scalars["String"]["input"]>;
  first?: InputMaybe<Scalars["Int"]["input"]>;
  last?: InputMaybe<Scalars["Int"]["input"]>;
};

/** Resource definition for role editor UI. */
export type ApiResourceDefinition = {
  __typename?: "ResourceDefinition";
  /** Available actions for resource. */
  actions: Array<Scalars["String"]["output"]>;
  /** Resource description. */
  description?: Maybe<Scalars["String"]["output"]>;
  /** Display name. */
  displayName?: Maybe<Scalars["String"]["output"]>;
  /** Resource name (e.g.: org.profile, project.members). */
  name: Scalars["String"]["output"];
};

/** Read-only management metadata for an IAM resource. */
export type ApiResourceManagement = {
  __typename?: "ResourceManagement";
  /** Linked owner id, when mode is SERVICE. */
  linkedOwnerId?: Maybe<Scalars["ID"]["output"]>;
  /** Linked owner type, when mode is SERVICE. */
  linkedOwnerType?: Maybe<Scalars["String"]["output"]>;
  /** Linked service owner, when mode is SERVICE. */
  linkedService?: Maybe<Scalars["String"]["output"]>;
  /** Current management mode. */
  mode: ResourceManagementMode;
  /** Whether generic organization Admin mutations may change this resource. */
  mutableFromOrganizationAdmin: Scalars["Boolean"]["output"];
};

/** How an IAM resource lifecycle is managed. */
export enum ResourceManagementMode {
  /** The resource is managed by the organization. */
  Organization = "ORGANIZATION",
  /** The resource is managed by a linked service owner. */
  Service = "SERVICE",
}

/** Role with permissions - universal, can be assigned at any level. */
export type ApiRole = {
  __typename?: "Role";
  /** Role creation date. */
  createdAt?: Maybe<Scalars["DateTime"]["output"]>;
  /** Role description. */
  description?: Maybe<Scalars["String"]["output"]>;
  /** Human-readable display name. */
  displayName: Scalars["String"]["output"];
  /**
   * Domain scope for this role.
   * - "org" = organization-level role
   * - "project:{uuid}" = project-specific role
   */
  domain: Scalars["String"]["output"];
  /** Unique identifier. */
  id: Scalars["ID"]["output"];
  /** System role cannot be deleted or modified. */
  isSystem: Scalars["Boolean"]["output"];
  /** Unique role name within organization (e.g.: admin, manager, viewer). */
  name: Scalars["String"]["output"];
  /** Role permissions. */
  permissions: Array<ApiRolePermission>;
  /** Role last update date. */
  updatedAt?: Maybe<Scalars["DateTime"]["output"]>;
};

/** Role assignment - assigns role to user in specific domain. */
export type ApiRoleAssignment = {
  /** Domain ID ("org" for organization, or "project:{uuid}"). */
  domain: Scalars["String"]["input"];
  /** Role name. */
  role: Scalars["String"]["input"];
};

/** Input for creating a role. */
export type ApiRoleCreateInput = {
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
  permissions: Array<ApiRolePermissionInput>;
};

/** Role permission - access to resource with specific actions. */
export type ApiRolePermission = {
  __typename?: "RolePermission";
  /** Allowed actions (e.g.: create, read, update, delete). */
  actions: Array<Scalars["String"]["output"]>;
  /** Resource name (e.g.: org.profile, project.members). */
  resource: Scalars["String"]["output"];
};

/** Input for role permission. */
export type ApiRolePermissionInput = {
  /** Action level (read, write, admin). Higher levels include lower ones. */
  action: Action;
  /** Resource (e.g.: org.profile, project.members). */
  resource: Scalars["String"]["input"];
};

/** Input for updating a role. */
export type ApiRoleUpdateInput = {
  /** New description. */
  description?: InputMaybe<Scalars["String"]["input"]>;
  /** New display name. */
  displayName?: InputMaybe<Scalars["String"]["input"]>;
  /** New permissions (completely replaces existing). */
  permissions?: InputMaybe<Array<ApiRolePermissionInput>>;
};

/** S3-specific file data. */
export type ApiS3ObjectData = {
  __typename?: "S3ObjectData";
  /** The bucket ID where this file is stored. */
  bucketId: Scalars["ID"]["output"];
  /** ETag from S3. */
  etag?: Maybe<Scalars["String"]["output"]>;
  /** S3 object key (path within bucket). */
  objectKey: Scalars["String"]["output"];
  /** Storage class (STANDARD, GLACIER, etc). */
  storageClass: Scalars["String"]["output"];
};

export type ApiSmtpConfiguration = ApiNode & {
  __typename?: "SmtpConfiguration";
  createdAt: Scalars["DateTime"]["output"];
  displayName: Scalars["String"]["output"];
  hasPassword: Scalars["Boolean"]["output"];
  host: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  port: Scalars["Int"]["output"];
  provider: SmtpConfigurationProvider;
  security: SmtpConfigurationSecurity;
  status: SmtpConfigurationStatus;
  updatedAt: Scalars["DateTime"]["output"];
  username?: Maybe<Scalars["String"]["output"]>;
};

export type ApiSmtpConfigurationConnection = {
  __typename?: "SmtpConfigurationConnection";
  edges: Array<ApiSmtpConfigurationEdge>;
  pageInfo: ApiPageInfo;
  totalCount: Scalars["Int"]["output"];
};

export type ApiSmtpConfigurationCreateInput = {
  displayName: Scalars["String"]["input"];
  host: Scalars["String"]["input"];
  password?: InputMaybe<Scalars["String"]["input"]>;
  port: Scalars["Int"]["input"];
  provider: SmtpConfigurationProvider;
  security: SmtpConfigurationSecurity;
  username?: InputMaybe<Scalars["String"]["input"]>;
};

export type ApiSmtpConfigurationCreatePayload = {
  __typename?: "SmtpConfigurationCreatePayload";
  smtpConfiguration?: Maybe<ApiSmtpConfiguration>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiSmtpConfigurationDeletePayload = {
  __typename?: "SmtpConfigurationDeletePayload";
  deletedSmtpConfigurationId?: Maybe<Scalars["ID"]["output"]>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiSmtpConfigurationEdge = {
  __typename?: "SmtpConfigurationEdge";
  cursor: Scalars["String"]["output"];
  node: ApiSmtpConfiguration;
};

export type ApiSmtpConfigurationFieldsInput = {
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

export type ApiSmtpConfigurationLifecycleOperationInput = {
  action: SmtpConfigurationLifecycleAction;
};

export type ApiSmtpConfigurationOperationResult = {
  __typename?: "SmtpConfigurationOperationResult";
  applied: Scalars["Boolean"]["output"];
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  type: SmtpConfigurationOperationType;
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

export type ApiSmtpConfigurationUpdateInput = {
  fields?: InputMaybe<ApiSmtpConfigurationFieldsInput>;
  lifecycle?: InputMaybe<ApiSmtpConfigurationLifecycleOperationInput>;
};

export type ApiSmtpConfigurationUpdatePayload = {
  __typename?: "SmtpConfigurationUpdatePayload";
  operationResults: Array<ApiSmtpConfigurationOperationResult>;
  smtpConfiguration?: Maybe<ApiSmtpConfiguration>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiSmtpProviderPreset = {
  __typename?: "SmtpProviderPreset";
  host?: Maybe<Scalars["String"]["output"]>;
  label: Scalars["String"]["output"];
  port: Scalars["Int"]["output"];
  provider: SmtpConfigurationProvider;
  security: SmtpConfigurationSecurity;
  username?: Maybe<Scalars["String"]["output"]>;
};

/** Sort direction */
export enum SortDirection {
  Asc = "asc",
  Desc = "desc",
}

export type ApiStaffNotificationRecipient = {
  __typename?: "StaffNotificationRecipient";
  createdAt: Scalars["DateTime"]["output"];
  email: Scalars["String"]["output"];
  enabled: Scalars["Boolean"]["output"];
  eventKeys: Array<Scalars["String"]["output"]>;
  id: Scalars["ID"]["output"];
  locale: LocaleCode;
  name: Scalars["String"]["output"];
  timezone: Scalars["String"]["output"];
  updatedAt: Scalars["DateTime"]["output"];
  userId?: Maybe<Scalars["ID"]["output"]>;
};

export type ApiStaffNotificationRecipientInput = {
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

export type ApiStaffNotificationRecipientOperationInput = {
  action: StaffNotificationRecipientOperationAction;
  recipientId?: InputMaybe<Scalars["ID"]["input"]>;
  values?: InputMaybe<ApiStaffNotificationRecipientInput>;
};

export type ApiStaffRecipientDeleteInput = {
  id: Scalars["ID"]["input"];
};

export type ApiStaffRecipientDeletePayload = {
  __typename?: "StaffRecipientDeletePayload";
  deletedStaffRecipientId?: Maybe<Scalars["ID"]["output"]>;
  userErrors: Array<ApiGenericUserError>;
};

export type ApiStaffRecipientUpsertPayload = {
  __typename?: "StaffRecipientUpsertPayload";
  recipient?: Maybe<ApiStaffNotificationRecipient>;
  userErrors: Array<ApiGenericUserError>;
};

/** Filter operators for String fields */
export type ApiStringFilter = {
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

export type ApiTenantInstance = {
  __typename?: "TenantInstance";
  banner: Scalars["String"]["output"];
  defaultLocale: Scalars["String"]["output"];
  maintenance: Scalars["Boolean"]["output"];
  name: Scalars["String"]["output"];
  registration: Scalars["String"]["output"];
};

/** User type representing admin users (CMS/backoffice). */
export type ApiUser = {
  __typename?: "User";
  /** User's avatar image (from Media service). */
  avatar?: Maybe<ApiFile>;
  /** The date and time when the user was created. */
  createdAt?: Maybe<Scalars["DateTime"]["output"]>;
  /** User's email address. */
  email: Scalars["Email"]["output"];
  /** Whether the email has been verified. */
  emailVerified?: Maybe<Scalars["Boolean"]["output"]>;
  /** User's first name. */
  firstName?: Maybe<Scalars["String"]["output"]>;
  /** The globally unique ID of the user. */
  id: Scalars["ID"]["output"];
  /** Whether the user account is deleted. */
  isDeleted?: Maybe<Scalars["Boolean"]["output"]>;
  /** Whether the user account is forbidden/banned. */
  isForbidden?: Maybe<Scalars["Boolean"]["output"]>;
  /**
   * Whether the user has completed their profile (firstName and lastName are filled).
   * Used for onboarding flow to ensure required fields are present.
   */
  isProfileComplete: Scalars["Boolean"]["output"];
  /** User's last name. */
  lastName?: Maybe<Scalars["String"]["output"]>;
  /** User's locale/language preference. */
  locale?: Maybe<LocaleCode>;
  /** The date and time when the user was last updated. */
  updatedAt?: Maybe<Scalars["DateTime"]["output"]>;
};

/** Expected mutation error displayable to an authorized Admin user. */
export type ApiUserError = {
  /** Stable machine-readable error code, or null when no narrower code applies. */
  code?: Maybe<Scalars["String"]["output"]>;
  /** Path to the invalid input field, or null for an aggregate-level error. */
  field?: Maybe<Array<Scalars["String"]["output"]>>;
  /** Human-readable error explanation. */
  message: Scalars["String"]["output"];
};

export type ApiUserOperationResult = {
  __typename?: "UserOperationResult";
  applied: Scalars["Boolean"]["output"];
  entityId?: Maybe<Scalars["ID"]["output"]>;
  errors: Array<ApiGenericUserError>;
  type: UserOperationType;
};

export enum UserOperationType {
  Profile = "PROFILE",
}

export type ApiUserUpdateInput = {
  profile: ApiUserUpdateProfileInput;
};

export type ApiUserUpdatePayload = {
  __typename?: "UserUpdatePayload";
  operationResults: Array<ApiUserOperationResult>;
  user?: Maybe<ApiUser>;
  userErrors: Array<ApiGenericUserError>;
};

/** Input for updating user profile. */
export type ApiUserUpdateProfileInput = {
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
