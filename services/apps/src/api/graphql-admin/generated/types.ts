import { LocaleCode } from '@zaytra/reference-data';
import type { GraphQLResolveInfo, GraphQLScalarType, GraphQLScalarTypeConfig } from 'graphql';
import type { ServiceContext } from '../../../context/types.js';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = { [_ in K]?: never };
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type EnumResolverSignature<T, AllowedValues = any> = { [key in keyof T]?: AllowedValues };
export type RequireFields<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  /** An arbitrary-size integer serialized as a decimal string. */
  BigInt: { input: string; output: string; }
  /** A Gregorian calendar date (YYYY-MM-DD) without a time zone. */
  CalendarDate: { input: string; output: string; }
  /** An instant with an explicit UTC offset. Results are UTC strings with six fractional digits. */
  DateTime: { input: string; output: string; }
  /** An arbitrary-precision signed decimal serialized as a string. */
  Decimal: { input: string; output: string; }
  /** A syntactically valid email address. */
  Email: { input: string; output: string; }
  /** A JSON-serializable value with secrets excluded. */
  JSON: { input: Record<string, unknown>; output: Record<string, unknown>; }
  /** A civil date and time with no offset. Results have six fractional digits. */
  LocalDateTime: { input: string; output: string; }
  /** An absolute RFC 3986 or RFC 3987 URL string. */
  URL: { input: string; output: string; }
  _FieldSet: { input: string; output: string; }
};

/** Admin extension descriptor: the module, its remote and what is available to the current user. */
export type AdminExtension = {
  __typename?: 'AdminExtension';
  description: Scalars['String']['output'];
  displayName: Scalars['String']['output'];
  /** Scopes granted to the App installation; empty for service extensions. */
  grantedScopes: Array<Scalars['String']['output']>;
  icon: Maybe<AdminExtensionIcon>;
  /** App installation in the project; absent for service extensions. */
  installationId: Maybe<Scalars['ID']['output']>;
  /** Unique key: `service:<module>` or `app:<code>`. */
  key: Scalars['String']['output'];
  /** Message catalog languages of the remote; empty for modules embedded in the shell. */
  locales: Array<Scalars['String']['output']>;
  modals: Array<AdminExtensionModal>;
  /** Module name; for an App it equals the App code. URL segment of the extension page. */
  module: Scalars['String']['output'];
  navigation: Array<AdminExtensionNavigationItem>;
  owner: AdminExtensionOwner;
  page: Maybe<AdminExtensionPage>;
  remote: AdminExtensionRemote;
  scope: Scalars['String']['output'];
  sdkVersionRange: Scalars['String']['output'];
  slots: Array<AdminExtensionSlot>;
  /**
   * For an App, the installed version; for a built service module, the `contentHash` prefix; for one embedded
   * in the shell, `local`.
   */
  version: Scalars['String']['output'];
};

export type AdminExtensionIcon = {
  __typename?: 'AdminExtensionIcon';
  alt: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type AdminExtensionModal = {
  __typename?: 'AdminExtensionModal';
  id: Scalars['String']['output'];
  module: Scalars['String']['output'];
  requiredScopes: Array<Scalars['String']['output']>;
};

export type AdminExtensionNavigationItem = {
  __typename?: 'AdminExtensionNavigationItem';
  /** Project sidebar group: `system` (the System group) or a custom kebab-case domain. */
  domain: Scalars['String']['output'];
  id: Scalars['String']['output'];
  label: Scalars['String']['output'];
  order: Scalars['Int']['output'];
  /** Path inside the extension page; an empty string is the page root. */
  path: Scalars['String']['output'];
};

export type AdminExtensionOwner = {
  __typename?: 'AdminExtensionOwner';
  /** Service or App code. */
  code: Scalars['String']['output'];
  kind: AdminExtensionOwnerKind;
};

/** Owner of an admin extension. */
export enum AdminExtensionOwnerKind {
  App = 'APP',
  Service = 'SERVICE'
}

export type AdminExtensionPage = {
  __typename?: 'AdminExtensionPage';
  defaultPath: Maybe<Scalars['String']['output']>;
  /** Exposed module of the page, for example `./page`. */
  module: Scalars['String']['output'];
};

/** Module Federation remote of the module. A `manifestUrl` of the form `local:<module>` means the module is embedded in the shell. */
export type AdminExtensionRemote = {
  __typename?: 'AdminExtensionRemote';
  /** SHA-256 of `mf-manifest.json` in hex; `local` for an embedded module. */
  contentHash: Scalars['String']['output'];
  manifestUrl: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type AdminExtensionSlot = {
  __typename?: 'AdminExtensionSlot';
  id: Scalars['String']['output'];
  label: Maybe<Scalars['String']['output']>;
  module: Scalars['String']['output'];
  order: Scalars['Int']['output'];
  providerCodes: Array<Scalars['String']['output']>;
  requiredScopes: Array<Scalars['String']['output']>;
  /** Shell slot, for example `project.settings.tabs`. */
  slot: Scalars['String']['output'];
};

/** How a capability is selected for execution. */
export enum AppCapabilityAssignmentMode {
  Project = 'PROJECT',
  Resource = 'RESOURCE'
}

/** State of the route assignment used to resolve a capability. */
export enum AppCapabilityAssignmentStatus {
  Active = 'ACTIVE',
  Disabled = 'DISABLED'
}

/** A concrete capability route contributed by an installed App. */
export type AppCapabilityBinding = Node & {
  __typename?: 'AppCapabilityBinding';
  assignmentMode: AppCapabilityAssignmentMode;
  assignmentStatus: Maybe<AppCapabilityAssignmentStatus>;
  capability: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  operation: Scalars['String']['output'];
  precedence: Maybe<Scalars['Int']['output']>;
  status: AppCapabilityBindingStatus;
  targetAction: Scalars['String']['output'];
  targetAppCode: Scalars['String']['output'];
};

/** State of a capability route owned by an installation. */
export enum AppCapabilityBindingStatus {
  Active = 'ACTIVE',
  Deprecated = 'DEPRECATED',
  Inactive = 'INACTIVE',
  Maintenance = 'MAINTENANCE'
}

/** A capability declared by an App manifest. */
export type AppCapabilityDefinition = {
  __typename?: 'AppCapabilityDefinition';
  assignmentMode: AppCapabilityAssignmentMode;
  key: Scalars['String']['output'];
  operations: Array<AppCapabilityOperation>;
};

/** One operation exposed by an App capability. */
export type AppCapabilityOperation = {
  __typename?: 'AppCapabilityOperation';
  /** The App action that implements the operation. */
  action: Scalars['String']['output'];
  /** The operation name used by platform callers. */
  name: Scalars['String']['output'];
};

export type AppCapabilityReadiness = {
  __typename?: 'AppCapabilityReadiness';
  /** null denotes the readiness of the installation as a whole. */
  capability: Maybe<Scalars['String']['output']>;
  checkedAt: Maybe<Scalars['DateTime']['output']>;
  configurationRevision: Scalars['String']['output'];
  mode: Maybe<Scalars['String']['output']>;
  reasonCode: Maybe<Scalars['String']['output']>;
  status: AppCapabilityReadinessStatus;
};

export enum AppCapabilityReadinessStatus {
  Checking = 'CHECKING',
  Invalid = 'INVALID',
  NotConfigured = 'NOT_CONFIGURED',
  Ready = 'READY',
  Unavailable = 'UNAVAILABLE'
}

/** A Relay connection of bundled Apps. */
export type AppConnection = {
  __typename?: 'AppConnection';
  edges: Array<AppEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

/** A bundled App that can be installed in a project. */
export type AppDefinition = {
  __typename?: 'AppDefinition';
  /** Capabilities declared by the bundled manifest. */
  capabilities: Array<AppCapabilityDefinition>;
  /** Stable manifest code used to identify the App. */
  code: Scalars['String']['output'];
  /** Human-readable App description. */
  description: Scalars['String']['output'];
  /** Human-readable App name. */
  displayName: Scalars['String']['output'];
  /** GraphQL surfaces declared by the bundled manifest. */
  graphql: AppGraphQlSurfaces;
  /** App icon or logo used by Admin surfaces. */
  icon: AppIcon;
  /** The current project installation, when one exists. */
  installation: Maybe<AppInstallation>;
  /** Whether this App has a non-terminal installation in the current project. */
  installed: Scalars['Boolean']['output'];
  /** Permissions requested by the bundled manifest. */
  permissions: Array<AppPermission>;
  /** Current runtime health, when the runtime can be checked. */
  runtimeHealth: AppRuntimeHealth;
  /** Current process-local runtime state. */
  runtimeStatus: AppRuntimeStatus;
  /** Bundled semantic version. */
  version: Scalars['String']['output'];
};

/** An edge in a bundled App connection. */
export type AppEdge = {
  __typename?: 'AppEdge';
  cursor: Scalars['String']['output'];
  node: AppDefinition;
};

/** GraphQL surfaces contributed by an App. */
export type AppGraphQlSurfaces = {
  __typename?: 'AppGraphQLSurfaces';
  admin: Scalars['Boolean']['output'];
};

/** Visual identity declared by an App manifest. */
export type AppIcon = {
  __typename?: 'AppIcon';
  /** Accessible alternative text. */
  alt: Scalars['String']['output'];
  /** Same-origin or trusted image URL. */
  url: Scalars['String']['output'];
};

/** A bundled App installed in the current project. */
export type AppInstallation = Node & {
  __typename?: 'AppInstallation';
  appCode: Scalars['String']['output'];
  capabilities: Array<AppCapabilityBinding>;
  configuration: Scalars['JSON']['output'];
  configuredSecretNames: Array<Scalars['String']['output']>;
  createdAt: Scalars['DateTime']['output'];
  healthStatus: AppInstallationHealthStatus;
  id: Scalars['ID']['output'];
  installedAt: Maybe<Scalars['DateTime']['output']>;
  installedByUserId: Maybe<Scalars['ID']['output']>;
  installedVersion: Maybe<Scalars['String']['output']>;
  lastError: Maybe<AppInstallationError>;
  lifecycleOperations: AppLifecycleOperationConnection;
  manifestHash: Maybe<Scalars['String']['output']>;
  manifestSnapshots: AppManifestSnapshotConnection;
  readiness: Array<AppCapabilityReadiness>;
  receiverEndpoint: Maybe<AppReceiverEndpoint>;
  scopes: Array<AppInstallationScope>;
  status: AppInstallationStatus;
  suspendedAt: Maybe<Scalars['DateTime']['output']>;
  targetVersion: Maybe<Scalars['String']['output']>;
  uninstalledAt: Maybe<Scalars['DateTime']['output']>;
  updatedAt: Scalars['DateTime']['output'];
};


/** A bundled App installed in the current project. */
export type AppInstallationLifecycleOperationsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
};


/** A bundled App installed in the current project. */
export type AppInstallationManifestSnapshotsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
};

export type AppInstallationCheckReadinessPayload = {
  __typename?: 'AppInstallationCheckReadinessPayload';
  readiness: Maybe<AppCapabilityReadiness>;
  userErrors: Array<GenericUserError>;
};

/** Root configuration operation for an existing App installation. */
export type AppInstallationConfigurationUpdateInput = {
  configuration: Scalars['JSON']['input'];
};

/** Input for creating an App installation in the current project. */
export type AppInstallationCreateInput = {
  appCode: Scalars['String']['input'];
  configuration?: InputMaybe<Scalars['JSON']['input']>;
  grantedScopes?: InputMaybe<Array<Scalars['String']['input']>>;
  secrets?: InputMaybe<Array<AppSecretInput>>;
};

/** Payload returned after creating an App installation. */
export type AppInstallationCreatePayload = {
  __typename?: 'AppInstallationCreatePayload';
  appInstallation: Maybe<AppInstallation>;
  /** Lifecycle operation accepted while creating the installation. */
  operation: Maybe<AppLifecycleOperation>;
  userErrors: Array<GenericUserError>;
};

/** Payload returned after deleting an App installation. */
export type AppInstallationDeletePayload = {
  __typename?: 'AppInstallationDeletePayload';
  deletedAppInstallationId: Maybe<Scalars['ID']['output']>;
  /** Lifecycle operation accepted while deleting the installation. */
  operation: Maybe<AppLifecycleOperation>;
  userErrors: Array<GenericUserError>;
};

/** The latest persisted App installation failure. */
export type AppInstallationError = {
  __typename?: 'AppInstallationError';
  code: Scalars['String']['output'];
  message: Scalars['String']['output'];
};

/** Persisted health state of an App installation. */
export enum AppInstallationHealthStatus {
  Degraded = 'DEGRADED',
  Healthy = 'HEALTHY',
  Unhealthy = 'UNHEALTHY',
  Unknown = 'UNKNOWN'
}

/**
 * Lifecycle action applied to an existing App installation.
 *
 * Deletion is intentionally absent: aggregate deletion is exposed only through
 * appInstallationDelete.
 */
export enum AppInstallationLifecycleOperationAction {
  Resume = 'RESUME',
  Suspend = 'SUSPEND',
  Upgrade = 'UPGRADE'
}

export type AppInstallationLifecycleOperationInput = {
  action: AppInstallationLifecycleOperationAction;
};

/** Result of one public App installation update operation. */
export type AppInstallationOperationResult = {
  __typename?: 'AppInstallationOperationResult';
  applied: Scalars['Boolean']['output'];
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  type: AppInstallationOperationType;
};

/** Stable type of an App installation update operation result. */
export enum AppInstallationOperationType {
  ConfigurationUpdate = 'CONFIGURATION_UPDATE',
  ReceiverTokenRevoke = 'RECEIVER_TOKEN_REVOKE',
  ReceiverTokenRotate = 'RECEIVER_TOKEN_ROTATE',
  ScopesReplace = 'SCOPES_REPLACE',
  SecretSet = 'SECRET_SET',
  StatusResume = 'STATUS_RESUME',
  StatusSuspend = 'STATUS_SUSPEND',
  VersionUpgrade = 'VERSION_UPGRADE'
}

/** A permission grant recorded for an App installation. */
export type AppInstallationScope = {
  __typename?: 'AppInstallationScope';
  granted: Scalars['Boolean']['output'];
  grantedAt: Scalars['DateTime']['output'];
  revokedAt: Maybe<Scalars['DateTime']['output']>;
  scope: Scalars['String']['output'];
};

/** Complete replacement of the scope links owned by an App installation. */
export type AppInstallationScopesReplaceInput = {
  grantedScopes: Array<Scalars['String']['input']>;
};

export enum AppInstallationSecretOperationAction {
  Set = 'SET'
}

/** Operation for setting or rotating one write-only App installation secret. */
export type AppInstallationSecretOperationInput = {
  action: AppInstallationSecretOperationAction;
  name: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

/** Lifecycle state of an App installation. */
export enum AppInstallationStatus {
  Active = 'ACTIVE',
  Installing = 'INSTALLING',
  InstallFailed = 'INSTALL_FAILED',
  PendingConsent = 'PENDING_CONSENT',
  Resuming = 'RESUMING',
  Suspended = 'SUSPENDED',
  Suspending = 'SUSPENDING',
  Uninstalled = 'UNINSTALLED',
  Uninstalling = 'UNINSTALLING',
  UninstallFailed = 'UNINSTALL_FAILED',
  UpdateFailed = 'UPDATE_FAILED',
  Updating = 'UPDATING'
}

export type AppInstallationUpdateInput = {
  configuration?: InputMaybe<AppInstallationConfigurationUpdateInput>;
  lifecycle?: InputMaybe<AppInstallationLifecycleOperationInput>;
  receiverToken?: InputMaybe<AppReceiverTokenOperationInput>;
  scopes?: InputMaybe<AppInstallationScopesReplaceInput>;
  secrets?: InputMaybe<Array<AppInstallationSecretOperationInput>>;
};

/** Payload returned after applying ordered operations to an App installation. */
export type AppInstallationUpdatePayload = {
  __typename?: 'AppInstallationUpdatePayload';
  appInstallation: Maybe<AppInstallation>;
  /** Lifecycle operation accepted by an UPGRADE, SUSPEND, or RESUME operation, when present. */
  operation: Maybe<AppLifecycleOperation>;
  operationResults: Array<AppInstallationOperationResult>;
  userErrors: Array<GenericUserError>;
};

/** Actor that initiated an App lifecycle operation. */
export enum AppLifecycleActorType {
  Service = 'SERVICE',
  System = 'SYSTEM',
  User = 'USER'
}

/** A durable App lifecycle operation. */
export type AppLifecycleOperation = Node & {
  __typename?: 'AppLifecycleOperation';
  actorId: Maybe<Scalars['String']['output']>;
  actorType: AppLifecycleActorType;
  completedAt: Maybe<Scalars['DateTime']['output']>;
  correlationId: Maybe<Scalars['String']['output']>;
  createdAt: Scalars['DateTime']['output'];
  error: Maybe<AppLifecycleOperationError>;
  id: Scalars['ID']['output'];
  installation: AppInstallation;
  previousInstallationStatus: Maybe<AppInstallationStatus>;
  startedAt: Maybe<Scalars['DateTime']['output']>;
  status: AppLifecycleOperationStatus;
  targetVersion: Scalars['String']['output'];
  type: AppLifecycleOperationType;
  updatedAt: Scalars['DateTime']['output'];
  workflowId: Scalars['String']['output'];
};

/** A Relay connection of lifecycle operations. */
export type AppLifecycleOperationConnection = {
  __typename?: 'AppLifecycleOperationConnection';
  edges: Array<AppLifecycleOperationEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

/** An edge in an App lifecycle operation connection. */
export type AppLifecycleOperationEdge = {
  __typename?: 'AppLifecycleOperationEdge';
  cursor: Scalars['String']['output'];
  node: AppLifecycleOperation;
};

/** Failure recorded for an App lifecycle operation. */
export type AppLifecycleOperationError = {
  __typename?: 'AppLifecycleOperationError';
  code: Scalars['String']['output'];
  message: Scalars['String']['output'];
};

/** Execution state of an App lifecycle operation. */
export enum AppLifecycleOperationStatus {
  Failed = 'FAILED',
  Pending = 'PENDING',
  Running = 'RUNNING',
  Succeeded = 'SUCCEEDED'
}

/** Type of an App lifecycle operation. */
export enum AppLifecycleOperationType {
  Install = 'INSTALL',
  Resume = 'RESUME',
  Suspend = 'SUSPEND',
  Uninstall = 'UNINSTALL',
  Update = 'UPDATE'
}

/** An immutable manifest snapshot used by a lifecycle operation. */
export type AppManifestSnapshot = Node & {
  __typename?: 'AppManifestSnapshot';
  appCode: Scalars['String']['output'];
  createdAt: Scalars['DateTime']['output'];
  id: Scalars['ID']['output'];
  manifest: Scalars['JSON']['output'];
  manifestHash: Scalars['String']['output'];
  version: Scalars['String']['output'];
};

/** A Relay connection of App manifest snapshots. */
export type AppManifestSnapshotConnection = {
  __typename?: 'AppManifestSnapshotConnection';
  edges: Array<AppManifestSnapshotEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

/** An edge in an App manifest snapshot connection. */
export type AppManifestSnapshotEdge = {
  __typename?: 'AppManifestSnapshotEdge';
  cursor: Scalars['String']['output'];
  node: AppManifestSnapshot;
};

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
  Capabilities = 'capabilities',
  /** Sort by code */
  Code = 'code',
  /** Sort by displayName */
  DisplayName = 'displayName',
  /** Sort by installed */
  Installed = 'installed',
  /** Sort by status */
  Status = 'status',
  /** Sort by updatedAt */
  UpdatedAt = 'updatedAt',
  /** Sort by version */
  Version = 'version'
}

/** A permission requested by an App manifest. */
export type AppPermission = {
  __typename?: 'AppPermission';
  /** Whether the permission is granted to the current installation. */
  granted: Scalars['Boolean']['output'];
  scope: Scalars['String']['output'];
};

export type AppReceiverEndpoint = {
  __typename?: 'AppReceiverEndpoint';
  endpointConfirmed: Scalars['Boolean']['output'];
  /** Latest public URL lease issued on the active token. */
  leaseValidUntil: Maybe<Scalars['DateTime']['output']>;
  retiring: Maybe<AppReceiverRetiringToken>;
  retiringUntil: Maybe<Scalars['DateTime']['output']>;
  rotationAvailableAt: Maybe<Scalars['DateTime']['output']>;
  /** Why a planned rotation would wait now; null when it can run. */
  rotationBlockedReason: Maybe<AppReceiverRotationBlockedReason>;
  tokenHint: Scalars['String']['output'];
  tokenId: Scalars['ID']['output'];
};

/** The previous token after a planned rotation, still accepted until retireAt. */
export type AppReceiverRetiringToken = {
  __typename?: 'AppReceiverRetiringToken';
  leaseValidUntil: Maybe<Scalars['DateTime']['output']>;
  /** Null until the new endpoint is confirmed by the provider App. */
  retireAt: Maybe<Scalars['DateTime']['output']>;
  tokenHint: Scalars['String']['output'];
};

export enum AppReceiverRotationBlockedReason {
  EndpointNotConfirmed = 'ENDPOINT_NOT_CONFIRMED',
  PreviousTokenRetiring = 'PREVIOUS_TOKEN_RETIRING'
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
  RevokeCompromised = 'REVOKE_COMPROMISED',
  /** Planned rotation: earlier URLs keep working until their leases and the grace period end. */
  Rotate = 'ROTATE'
}

export type AppReceiverTokenOperationInput = {
  action: AppReceiverTokenAction;
};

/** The health check result for a bundled App runtime. */
export type AppRuntimeHealth = {
  __typename?: 'AppRuntimeHealth';
  message: Maybe<Scalars['String']['output']>;
  status: AppRuntimeHealthStatus;
};

/** Health reported by a ready App runtime. */
export enum AppRuntimeHealthStatus {
  Degraded = 'DEGRADED',
  Healthy = 'HEALTHY',
  Unhealthy = 'UNHEALTHY'
}

/** Runtime state of a bundled App. */
export enum AppRuntimeStatus {
  Failed = 'FAILED',
  Ready = 'READY',
  Registered = 'REGISTERED',
  Starting = 'STARTING',
  Stopped = 'STOPPED'
}

/** A write-only secret supplied during install or update. */
export type AppSecretInput = {
  name: Scalars['String']['input'];
  value: Scalars['String']['input'];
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

/** Filter operators for Boolean fields */
export type BooleanFilter = {
  /** Equals */
  _eq?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['Boolean']['input']>;
};

/** Filter operators for CalendarDate fields */
export type CalendarDateFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['CalendarDate']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['CalendarDate']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['CalendarDate']['input']>>;
};

/** Filter operators for DateTime fields */
export type DateTimeFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['DateTime']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['DateTime']['input']>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars['DateTime']['input']>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars['DateTime']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['DateTime']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars['DateTime']['input']>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars['DateTime']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['DateTime']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['DateTime']['input']>>;
};

/** Filter operators for Float fields */
export type FloatFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['Float']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['Float']['input']>;
  /** Greater than */
  _gt?: InputMaybe<Scalars['Float']['input']>;
  /** Greater than or equal */
  _gte?: InputMaybe<Scalars['Float']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['Float']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than */
  _lt?: InputMaybe<Scalars['Float']['input']>;
  /** Less than or equal */
  _lte?: InputMaybe<Scalars['Float']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['Float']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['Float']['input']>>;
};

/** A generic user-facing mutation error. */
export type GenericUserError = UserError & {
  __typename?: 'GenericUserError';
  code: Maybe<Scalars['String']['output']>;
  field: Maybe<Array<Scalars['String']['output']>>;
  message: Scalars['String']['output'];
};

/** Filter operators for ID fields */
export type IdFilter = {
  /** Equals */
  _eq?: InputMaybe<Scalars['ID']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['ID']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['ID']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['ID']['input']>>;
};

/** Filter operators for Int fields */
export type IntFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['Int']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['Int']['input']>;
  /** Greater than */
  _gt?: InputMaybe<Scalars['Int']['input']>;
  /** Greater than or equal */
  _gte?: InputMaybe<Scalars['Int']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['Int']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than */
  _lt?: InputMaybe<Scalars['Int']['input']>;
  /** Less than or equal */
  _lte?: InputMaybe<Scalars['Int']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['Int']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['Int']['input']>>;
};

/** Filter operators for LocalDateTime fields */
export type LocalDateTimeFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['LocalDateTime']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['LocalDateTime']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['LocalDateTime']['input']>>;
};

export { LocaleCode };

export type Mutation = {
  __typename?: 'Mutation';
  /** Re-checks the current application configuration without creating a domain account. */
  appInstallationCheckReadiness: AppInstallationCheckReadinessPayload;
  /** Create an App installation in the current project. */
  appInstallationCreate: AppInstallationCreatePayload;
  /**
   * Delete an App installation from the current project.
   *
   * The current domain implementation may perform this as a soft delete, but it remains a distinct
   * aggregate delete command and is not an AppInstallationUpdate operation.
   */
  appInstallationDelete: AppInstallationDeletePayload;
  /** Apply an ordered set of operations to an existing App installation. */
  appInstallationUpdate: AppInstallationUpdatePayload;
};


export type MutationAppInstallationCheckReadinessArgs = {
  appInstallationId: Scalars['ID']['input'];
  capability?: InputMaybe<Scalars['String']['input']>;
};


export type MutationAppInstallationCreateArgs = {
  input: AppInstallationCreateInput;
};


export type MutationAppInstallationDeleteArgs = {
  appInstallationId: Scalars['ID']['input'];
};


export type MutationAppInstallationUpdateArgs = {
  appInstallationId: Scalars['ID']['input'];
  operations: AppInstallationUpdateInput;
};

/**
 * An object addressable by a Relay global ID.
 *
 * Consumers must treat the encoded ID as opaque.
 */
export type Node = {
  /** Relay global ID of the object. */
  id: Scalars['ID']['output'];
};

/** Relay pagination metadata shared with existing Admin subgraphs. */
export type PageInfo = {
  __typename?: 'PageInfo';
  /** Opaque cursor of the last edge, or null for an empty page. */
  endCursor: Maybe<Scalars['String']['output']>;
  /** Whether another page exists after endCursor. */
  hasNextPage: Scalars['Boolean']['output'];
  /** Whether another page exists before startCursor. */
  hasPreviousPage: Scalars['Boolean']['output'];
  /** Opaque cursor of the first edge, or null for an empty page. */
  startCursor: Maybe<Scalars['String']['output']>;
};

export type Query = {
  __typename?: 'Query';
  /**
   * Admin extensions available to the current user in the current project or organization: UI of services for which
   * the user has all required permissions, and UI of Apps with an active installation in the project. Sorted
   * by `key`.
   */
  adminExtensions: Array<AdminExtension>;
  /** Returns an App installation by its global ID. */
  appInstallation: Maybe<AppInstallation>;
  /** List bundled Apps and their installation state for the current project. */
  apps: AppConnection;
};


export type QueryAppInstallationArgs = {
  id: Scalars['ID']['input'];
};


export type QueryAppsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<AppOrderByInput>>;
  where?: InputMaybe<AppWhereInput>;
};

/** Sort direction */
export enum SortDirection {
  Asc = 'asc',
  Desc = 'desc'
}

/** Filter operators for String fields */
export type StringFilter = {
  /** Contains substring (case-sensitive) */
  _contains?: InputMaybe<Scalars['String']['input']>;
  /** Contains substring (case-insensitive) */
  _containsi?: InputMaybe<Scalars['String']['input']>;
  /** Ends with (case-sensitive) */
  _endsWith?: InputMaybe<Scalars['String']['input']>;
  /** Ends with (case-insensitive) */
  _endsWithi?: InputMaybe<Scalars['String']['input']>;
  /** Equals */
  _eq?: InputMaybe<Scalars['String']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['String']['input']>;
  /** Does not contain substring (case-sensitive) */
  _notContains?: InputMaybe<Scalars['String']['input']>;
  /** Does not contain substring (case-insensitive) */
  _notContainsi?: InputMaybe<Scalars['String']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Starts with (case-sensitive) */
  _startsWith?: InputMaybe<Scalars['String']['input']>;
  /** Starts with (case-insensitive) */
  _startsWithi?: InputMaybe<Scalars['String']['input']>;
};

/** Expected mutation error displayable to an authorized Admin user. */
export type UserError = {
  /** Stable machine-readable error code, or null when no narrower code applies. */
  code: Maybe<Scalars['String']['output']>;
  /** Path to the invalid input field, or null for an aggregate-level error. */
  field: Maybe<Array<Scalars['String']['output']>>;
  /** Human-readable error explanation. */
  message: Scalars['String']['output'];
};

export type WithIndex<TObject> = TObject & Record<string, any>;
export type ResolversObject<TObject> = WithIndex<TObject>;

export type ResolverTypeWrapper<T> = Promise<T> | T;

export type ReferenceResolver<TResult, TReference, TContext> = (
      reference: TReference,
      context: TContext,
      info: GraphQLResolveInfo
    ) => Promise<TResult> | TResult;

      type ScalarCheck<T, S> = S extends true ? T : NullableCheck<T, S>;
      type NullableCheck<T, S> = Maybe<T> extends T ? Maybe<ListCheck<NonNullable<T>, S>> : ListCheck<T, S>;
      type ListCheck<T, S> = T extends (infer U)[] ? NullableCheck<U, S>[] : GraphQLRecursivePick<T, S>;
      export type GraphQLRecursivePick<T, S> = { [K in keyof T & keyof S]: ScalarCheck<T[K], S[K]> };
    

export type ResolverWithResolve<TResult, TParent, TContext, TArgs> = {
  resolve: ResolverFn<TResult, TParent, TContext, TArgs>;
};
export type Resolver<TResult, TParent = {}, TContext = {}, TArgs = {}> = ResolverFn<TResult, TParent, TContext, TArgs> | ResolverWithResolve<TResult, TParent, TContext, TArgs>;

export type ResolverFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => Promise<TResult> | TResult;

export type SubscriptionSubscribeFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => AsyncIterable<TResult> | Promise<AsyncIterable<TResult>>;

export type SubscriptionResolveFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;

export interface SubscriptionSubscriberObject<TResult, TKey extends string, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<{ [key in TKey]: TResult }, TParent, TContext, TArgs>;
  resolve?: SubscriptionResolveFn<TResult, { [key in TKey]: TResult }, TContext, TArgs>;
}

export interface SubscriptionResolverObject<TResult, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<any, TParent, TContext, TArgs>;
  resolve: SubscriptionResolveFn<TResult, any, TContext, TArgs>;
}

export type SubscriptionObject<TResult, TKey extends string, TParent, TContext, TArgs> =
  | SubscriptionSubscriberObject<TResult, TKey, TParent, TContext, TArgs>
  | SubscriptionResolverObject<TResult, TParent, TContext, TArgs>;

export type SubscriptionResolver<TResult, TKey extends string, TParent = {}, TContext = {}, TArgs = {}> =
  | ((...args: any[]) => SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>)
  | SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>;

export type TypeResolveFn<TTypes, TParent = {}, TContext = {}> = (
  parent: TParent,
  context: TContext,
  info: GraphQLResolveInfo
) => Maybe<TTypes> | Promise<Maybe<TTypes>>;

export type IsTypeOfResolverFn<T = {}, TContext = {}> = (obj: T, context: TContext, info: GraphQLResolveInfo) => boolean | Promise<boolean>;

export type NextResolverFn<T> = () => Promise<T>;

export type DirectiveResolverFn<TResult = {}, TParent = {}, TContext = {}, TArgs = {}> = (
  next: NextResolverFn<TResult>,
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;


/** Mapping of interface types */
export type ResolversInterfaceTypes<_RefType extends Record<string, unknown>> = ResolversObject<{
  Node: ( AppCapabilityBinding ) | ( AppInstallation ) | ( AppLifecycleOperation ) | ( AppManifestSnapshot );
  UserError: ( GenericUserError );
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  AdminExtension: ResolverTypeWrapper<AdminExtension>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  AdminExtensionIcon: ResolverTypeWrapper<AdminExtensionIcon>;
  AdminExtensionModal: ResolverTypeWrapper<AdminExtensionModal>;
  AdminExtensionNavigationItem: ResolverTypeWrapper<AdminExtensionNavigationItem>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  AdminExtensionOwner: ResolverTypeWrapper<AdminExtensionOwner>;
  AdminExtensionOwnerKind: AdminExtensionOwnerKind;
  AdminExtensionPage: ResolverTypeWrapper<AdminExtensionPage>;
  AdminExtensionRemote: ResolverTypeWrapper<AdminExtensionRemote>;
  AdminExtensionSlot: ResolverTypeWrapper<AdminExtensionSlot>;
  AppCapabilityAssignmentMode: AppCapabilityAssignmentMode;
  AppCapabilityAssignmentStatus: AppCapabilityAssignmentStatus;
  AppCapabilityBinding: ResolverTypeWrapper<AppCapabilityBinding>;
  AppCapabilityBindingStatus: AppCapabilityBindingStatus;
  AppCapabilityDefinition: ResolverTypeWrapper<AppCapabilityDefinition>;
  AppCapabilityOperation: ResolverTypeWrapper<AppCapabilityOperation>;
  AppCapabilityReadiness: ResolverTypeWrapper<AppCapabilityReadiness>;
  AppCapabilityReadinessStatus: AppCapabilityReadinessStatus;
  AppConnection: ResolverTypeWrapper<AppConnection>;
  AppDefinition: ResolverTypeWrapper<AppDefinition>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  AppEdge: ResolverTypeWrapper<AppEdge>;
  AppGraphQLSurfaces: ResolverTypeWrapper<AppGraphQlSurfaces>;
  AppIcon: ResolverTypeWrapper<AppIcon>;
  AppInstallation: ResolverTypeWrapper<AppInstallation>;
  AppInstallationCheckReadinessPayload: ResolverTypeWrapper<AppInstallationCheckReadinessPayload>;
  AppInstallationConfigurationUpdateInput: AppInstallationConfigurationUpdateInput;
  AppInstallationCreateInput: AppInstallationCreateInput;
  AppInstallationCreatePayload: ResolverTypeWrapper<AppInstallationCreatePayload>;
  AppInstallationDeletePayload: ResolverTypeWrapper<AppInstallationDeletePayload>;
  AppInstallationError: ResolverTypeWrapper<AppInstallationError>;
  AppInstallationHealthStatus: AppInstallationHealthStatus;
  AppInstallationLifecycleOperationAction: AppInstallationLifecycleOperationAction;
  AppInstallationLifecycleOperationInput: AppInstallationLifecycleOperationInput;
  AppInstallationOperationResult: ResolverTypeWrapper<AppInstallationOperationResult>;
  AppInstallationOperationType: AppInstallationOperationType;
  AppInstallationScope: ResolverTypeWrapper<AppInstallationScope>;
  AppInstallationScopesReplaceInput: AppInstallationScopesReplaceInput;
  AppInstallationSecretOperationAction: AppInstallationSecretOperationAction;
  AppInstallationSecretOperationInput: AppInstallationSecretOperationInput;
  AppInstallationStatus: AppInstallationStatus;
  AppInstallationUpdateInput: AppInstallationUpdateInput;
  AppInstallationUpdatePayload: ResolverTypeWrapper<AppInstallationUpdatePayload>;
  AppLifecycleActorType: AppLifecycleActorType;
  AppLifecycleOperation: ResolverTypeWrapper<AppLifecycleOperation>;
  AppLifecycleOperationConnection: ResolverTypeWrapper<AppLifecycleOperationConnection>;
  AppLifecycleOperationEdge: ResolverTypeWrapper<AppLifecycleOperationEdge>;
  AppLifecycleOperationError: ResolverTypeWrapper<AppLifecycleOperationError>;
  AppLifecycleOperationStatus: AppLifecycleOperationStatus;
  AppLifecycleOperationType: AppLifecycleOperationType;
  AppManifestSnapshot: ResolverTypeWrapper<AppManifestSnapshot>;
  AppManifestSnapshotConnection: ResolverTypeWrapper<AppManifestSnapshotConnection>;
  AppManifestSnapshotEdge: ResolverTypeWrapper<AppManifestSnapshotEdge>;
  AppOrderByInput: AppOrderByInput;
  AppOrderField: AppOrderField;
  AppPermission: ResolverTypeWrapper<AppPermission>;
  AppReceiverEndpoint: ResolverTypeWrapper<AppReceiverEndpoint>;
  AppReceiverRetiringToken: ResolverTypeWrapper<AppReceiverRetiringToken>;
  AppReceiverRotationBlockedReason: AppReceiverRotationBlockedReason;
  AppReceiverTokenAction: AppReceiverTokenAction;
  AppReceiverTokenOperationInput: AppReceiverTokenOperationInput;
  AppRuntimeHealth: ResolverTypeWrapper<AppRuntimeHealth>;
  AppRuntimeHealthStatus: AppRuntimeHealthStatus;
  AppRuntimeStatus: AppRuntimeStatus;
  AppSecretInput: AppSecretInput;
  AppWhereInput: AppWhereInput;
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  BooleanFilter: BooleanFilter;
  CalendarDate: ResolverTypeWrapper<Scalars['CalendarDate']['output']>;
  CalendarDateFilter: CalendarDateFilter;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  DateTimeFilter: DateTimeFilter;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  FloatFilter: FloatFilter;
  Float: ResolverTypeWrapper<Scalars['Float']['output']>;
  GenericUserError: ResolverTypeWrapper<GenericUserError>;
  IDFilter: IdFilter;
  IntFilter: IntFilter;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  LocalDateTime: ResolverTypeWrapper<Scalars['LocalDateTime']['output']>;
  LocalDateTimeFilter: LocalDateTimeFilter;
  LocaleCode: LocaleCode;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Query: ResolverTypeWrapper<{}>;
  SortDirection: SortDirection;
  StringFilter: StringFilter;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  AdminExtension: AdminExtension;
  String: Scalars['String']['output'];
  ID: Scalars['ID']['output'];
  AdminExtensionIcon: AdminExtensionIcon;
  AdminExtensionModal: AdminExtensionModal;
  AdminExtensionNavigationItem: AdminExtensionNavigationItem;
  Int: Scalars['Int']['output'];
  AdminExtensionOwner: AdminExtensionOwner;
  AdminExtensionPage: AdminExtensionPage;
  AdminExtensionRemote: AdminExtensionRemote;
  AdminExtensionSlot: AdminExtensionSlot;
  AppCapabilityBinding: AppCapabilityBinding;
  AppCapabilityDefinition: AppCapabilityDefinition;
  AppCapabilityOperation: AppCapabilityOperation;
  AppCapabilityReadiness: AppCapabilityReadiness;
  AppConnection: AppConnection;
  AppDefinition: AppDefinition;
  Boolean: Scalars['Boolean']['output'];
  AppEdge: AppEdge;
  AppGraphQLSurfaces: AppGraphQlSurfaces;
  AppIcon: AppIcon;
  AppInstallation: AppInstallation;
  AppInstallationCheckReadinessPayload: AppInstallationCheckReadinessPayload;
  AppInstallationConfigurationUpdateInput: AppInstallationConfigurationUpdateInput;
  AppInstallationCreateInput: AppInstallationCreateInput;
  AppInstallationCreatePayload: AppInstallationCreatePayload;
  AppInstallationDeletePayload: AppInstallationDeletePayload;
  AppInstallationError: AppInstallationError;
  AppInstallationLifecycleOperationInput: AppInstallationLifecycleOperationInput;
  AppInstallationOperationResult: AppInstallationOperationResult;
  AppInstallationScope: AppInstallationScope;
  AppInstallationScopesReplaceInput: AppInstallationScopesReplaceInput;
  AppInstallationSecretOperationInput: AppInstallationSecretOperationInput;
  AppInstallationUpdateInput: AppInstallationUpdateInput;
  AppInstallationUpdatePayload: AppInstallationUpdatePayload;
  AppLifecycleOperation: AppLifecycleOperation;
  AppLifecycleOperationConnection: AppLifecycleOperationConnection;
  AppLifecycleOperationEdge: AppLifecycleOperationEdge;
  AppLifecycleOperationError: AppLifecycleOperationError;
  AppManifestSnapshot: AppManifestSnapshot;
  AppManifestSnapshotConnection: AppManifestSnapshotConnection;
  AppManifestSnapshotEdge: AppManifestSnapshotEdge;
  AppOrderByInput: AppOrderByInput;
  AppPermission: AppPermission;
  AppReceiverEndpoint: AppReceiverEndpoint;
  AppReceiverRetiringToken: AppReceiverRetiringToken;
  AppReceiverTokenOperationInput: AppReceiverTokenOperationInput;
  AppRuntimeHealth: AppRuntimeHealth;
  AppSecretInput: AppSecretInput;
  AppWhereInput: AppWhereInput;
  BigInt: Scalars['BigInt']['output'];
  BooleanFilter: BooleanFilter;
  CalendarDate: Scalars['CalendarDate']['output'];
  CalendarDateFilter: CalendarDateFilter;
  DateTime: Scalars['DateTime']['output'];
  DateTimeFilter: DateTimeFilter;
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  FloatFilter: FloatFilter;
  Float: Scalars['Float']['output'];
  GenericUserError: GenericUserError;
  IDFilter: IdFilter;
  IntFilter: IntFilter;
  JSON: Scalars['JSON']['output'];
  LocalDateTime: Scalars['LocalDateTime']['output'];
  LocalDateTimeFilter: LocalDateTimeFilter;
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  PageInfo: PageInfo;
  Query: {};
  StringFilter: StringFilter;
  URL: Scalars['URL']['output'];
  UserError: ResolversInterfaceTypes<ResolversParentTypes>['UserError'];
}>;

export type AdminExtensionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtension'] = ResolversParentTypes['AdminExtension']> = ResolversObject<{
  description?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  grantedScopes?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  icon?: Resolver<Maybe<ResolversTypes['AdminExtensionIcon']>, ParentType, ContextType>;
  installationId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  key?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  locales?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  modals?: Resolver<Array<ResolversTypes['AdminExtensionModal']>, ParentType, ContextType>;
  module?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  navigation?: Resolver<Array<ResolversTypes['AdminExtensionNavigationItem']>, ParentType, ContextType>;
  owner?: Resolver<ResolversTypes['AdminExtensionOwner'], ParentType, ContextType>;
  page?: Resolver<Maybe<ResolversTypes['AdminExtensionPage']>, ParentType, ContextType>;
  remote?: Resolver<ResolversTypes['AdminExtensionRemote'], ParentType, ContextType>;
  scope?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  sdkVersionRange?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  slots?: Resolver<Array<ResolversTypes['AdminExtensionSlot']>, ParentType, ContextType>;
  version?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AdminExtensionIconResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtensionIcon'] = ResolversParentTypes['AdminExtensionIcon']> = ResolversObject<{
  alt?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AdminExtensionModalResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtensionModal'] = ResolversParentTypes['AdminExtensionModal']> = ResolversObject<{
  id?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  module?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  requiredScopes?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AdminExtensionNavigationItemResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtensionNavigationItem'] = ResolversParentTypes['AdminExtensionNavigationItem']> = ResolversObject<{
  domain?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  label?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  order?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  path?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AdminExtensionOwnerResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtensionOwner'] = ResolversParentTypes['AdminExtensionOwner']> = ResolversObject<{
  code?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['AdminExtensionOwnerKind'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AdminExtensionPageResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtensionPage'] = ResolversParentTypes['AdminExtensionPage']> = ResolversObject<{
  defaultPath?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  module?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AdminExtensionRemoteResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtensionRemote'] = ResolversParentTypes['AdminExtensionRemote']> = ResolversObject<{
  contentHash?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  manifestUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AdminExtensionSlotResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AdminExtensionSlot'] = ResolversParentTypes['AdminExtensionSlot']> = ResolversObject<{
  id?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  label?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  module?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  order?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  providerCodes?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  requiredScopes?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  slot?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppCapabilityBindingResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppCapabilityBinding'] = ResolversParentTypes['AppCapabilityBinding']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['AppCapabilityBinding']>, { __typename: 'AppCapabilityBinding' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  assignmentMode?: Resolver<ResolversTypes['AppCapabilityAssignmentMode'], ParentType, ContextType>;
  assignmentStatus?: Resolver<Maybe<ResolversTypes['AppCapabilityAssignmentStatus']>, ParentType, ContextType>;
  capability?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  operation?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  precedence?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['AppCapabilityBindingStatus'], ParentType, ContextType>;
  targetAction?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  targetAppCode?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppCapabilityDefinitionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppCapabilityDefinition'] = ResolversParentTypes['AppCapabilityDefinition']> = ResolversObject<{
  assignmentMode?: Resolver<ResolversTypes['AppCapabilityAssignmentMode'], ParentType, ContextType>;
  key?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  operations?: Resolver<Array<ResolversTypes['AppCapabilityOperation']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppCapabilityOperationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppCapabilityOperation'] = ResolversParentTypes['AppCapabilityOperation']> = ResolversObject<{
  action?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppCapabilityReadinessResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppCapabilityReadiness'] = ResolversParentTypes['AppCapabilityReadiness']> = ResolversObject<{
  capability?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  checkedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  configurationRevision?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  mode?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  reasonCode?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['AppCapabilityReadinessStatus'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppConnection'] = ResolversParentTypes['AppConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['AppEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppDefinitionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppDefinition'] = ResolversParentTypes['AppDefinition']> = ResolversObject<{
  capabilities?: Resolver<Array<ResolversTypes['AppCapabilityDefinition']>, ParentType, ContextType>;
  code?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  description?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  graphql?: Resolver<ResolversTypes['AppGraphQLSurfaces'], ParentType, ContextType>;
  icon?: Resolver<ResolversTypes['AppIcon'], ParentType, ContextType>;
  installation?: Resolver<Maybe<ResolversTypes['AppInstallation']>, ParentType, ContextType>;
  installed?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  permissions?: Resolver<Array<ResolversTypes['AppPermission']>, ParentType, ContextType>;
  runtimeHealth?: Resolver<ResolversTypes['AppRuntimeHealth'], ParentType, ContextType>;
  runtimeStatus?: Resolver<ResolversTypes['AppRuntimeStatus'], ParentType, ContextType>;
  version?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppEdge'] = ResolversParentTypes['AppEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['AppDefinition'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppGraphQlSurfacesResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppGraphQLSurfaces'] = ResolversParentTypes['AppGraphQLSurfaces']> = ResolversObject<{
  admin?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppIconResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppIcon'] = ResolversParentTypes['AppIcon']> = ResolversObject<{
  alt?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallation'] = ResolversParentTypes['AppInstallation']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['AppInstallation']>, { __typename: 'AppInstallation' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  appCode?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  capabilities?: Resolver<Array<ResolversTypes['AppCapabilityBinding']>, ParentType, ContextType>;
  configuration?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  configuredSecretNames?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  healthStatus?: Resolver<ResolversTypes['AppInstallationHealthStatus'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  installedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  installedByUserId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  installedVersion?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  lastError?: Resolver<Maybe<ResolversTypes['AppInstallationError']>, ParentType, ContextType>;
  lifecycleOperations?: Resolver<ResolversTypes['AppLifecycleOperationConnection'], ParentType, ContextType, Partial<AppInstallationLifecycleOperationsArgs>>;
  manifestHash?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  manifestSnapshots?: Resolver<ResolversTypes['AppManifestSnapshotConnection'], ParentType, ContextType, Partial<AppInstallationManifestSnapshotsArgs>>;
  readiness?: Resolver<Array<ResolversTypes['AppCapabilityReadiness']>, ParentType, ContextType>;
  receiverEndpoint?: Resolver<Maybe<ResolversTypes['AppReceiverEndpoint']>, ParentType, ContextType>;
  scopes?: Resolver<Array<ResolversTypes['AppInstallationScope']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['AppInstallationStatus'], ParentType, ContextType>;
  suspendedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  targetVersion?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  uninstalledAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationCheckReadinessPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallationCheckReadinessPayload'] = ResolversParentTypes['AppInstallationCheckReadinessPayload']> = ResolversObject<{
  readiness?: Resolver<Maybe<ResolversTypes['AppCapabilityReadiness']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationCreatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallationCreatePayload'] = ResolversParentTypes['AppInstallationCreatePayload']> = ResolversObject<{
  appInstallation?: Resolver<Maybe<ResolversTypes['AppInstallation']>, ParentType, ContextType>;
  operation?: Resolver<Maybe<ResolversTypes['AppLifecycleOperation']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationDeletePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallationDeletePayload'] = ResolversParentTypes['AppInstallationDeletePayload']> = ResolversObject<{
  deletedAppInstallationId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  operation?: Resolver<Maybe<ResolversTypes['AppLifecycleOperation']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallationError'] = ResolversParentTypes['AppInstallationError']> = ResolversObject<{
  code?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallationOperationResult'] = ResolversParentTypes['AppInstallationOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['AppInstallationOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationScopeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallationScope'] = ResolversParentTypes['AppInstallationScope']> = ResolversObject<{
  granted?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  grantedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  revokedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  scope?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppInstallationUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppInstallationUpdatePayload'] = ResolversParentTypes['AppInstallationUpdatePayload']> = ResolversObject<{
  appInstallation?: Resolver<Maybe<ResolversTypes['AppInstallation']>, ParentType, ContextType>;
  operation?: Resolver<Maybe<ResolversTypes['AppLifecycleOperation']>, ParentType, ContextType>;
  operationResults?: Resolver<Array<ResolversTypes['AppInstallationOperationResult']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppLifecycleOperationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppLifecycleOperation'] = ResolversParentTypes['AppLifecycleOperation']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['AppLifecycleOperation']>, { __typename: 'AppLifecycleOperation' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  actorId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  actorType?: Resolver<ResolversTypes['AppLifecycleActorType'], ParentType, ContextType>;
  completedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  correlationId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['AppLifecycleOperationError']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  installation?: Resolver<ResolversTypes['AppInstallation'], ParentType, ContextType>;
  previousInstallationStatus?: Resolver<Maybe<ResolversTypes['AppInstallationStatus']>, ParentType, ContextType>;
  startedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['AppLifecycleOperationStatus'], ParentType, ContextType>;
  targetVersion?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['AppLifecycleOperationType'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  workflowId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppLifecycleOperationConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppLifecycleOperationConnection'] = ResolversParentTypes['AppLifecycleOperationConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['AppLifecycleOperationEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppLifecycleOperationEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppLifecycleOperationEdge'] = ResolversParentTypes['AppLifecycleOperationEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['AppLifecycleOperation'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppLifecycleOperationErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppLifecycleOperationError'] = ResolversParentTypes['AppLifecycleOperationError']> = ResolversObject<{
  code?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppManifestSnapshotResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppManifestSnapshot'] = ResolversParentTypes['AppManifestSnapshot']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['AppManifestSnapshot']>, { __typename: 'AppManifestSnapshot' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  appCode?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  manifest?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  manifestHash?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  version?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppManifestSnapshotConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppManifestSnapshotConnection'] = ResolversParentTypes['AppManifestSnapshotConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['AppManifestSnapshotEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppManifestSnapshotEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppManifestSnapshotEdge'] = ResolversParentTypes['AppManifestSnapshotEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['AppManifestSnapshot'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppPermissionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppPermission'] = ResolversParentTypes['AppPermission']> = ResolversObject<{
  granted?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  scope?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppReceiverEndpointResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppReceiverEndpoint'] = ResolversParentTypes['AppReceiverEndpoint']> = ResolversObject<{
  endpointConfirmed?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  leaseValidUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  retiring?: Resolver<Maybe<ResolversTypes['AppReceiverRetiringToken']>, ParentType, ContextType>;
  retiringUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  rotationAvailableAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  rotationBlockedReason?: Resolver<Maybe<ResolversTypes['AppReceiverRotationBlockedReason']>, ParentType, ContextType>;
  tokenHint?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  tokenId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppReceiverRetiringTokenResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppReceiverRetiringToken'] = ResolversParentTypes['AppReceiverRetiringToken']> = ResolversObject<{
  leaseValidUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  retireAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  tokenHint?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AppRuntimeHealthResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AppRuntimeHealth'] = ResolversParentTypes['AppRuntimeHealth']> = ResolversObject<{
  message?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['AppRuntimeHealthStatus'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface BigIntScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['BigInt'], any> {
  name: 'BigInt';
}

export interface CalendarDateScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['CalendarDate'], any> {
  name: 'CalendarDate';
}

export interface DateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['DateTime'], any> {
  name: 'DateTime';
}

export interface DecimalScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Decimal'], any> {
  name: 'Decimal';
}

export interface EmailScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Email'], any> {
  name: 'Email';
}

export type GenericUserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['GenericUserError'] = ResolversParentTypes['GenericUserError']> = ResolversObject<{
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface JsonScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['JSON'], any> {
  name: 'JSON';
}

export interface LocalDateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['LocalDateTime'], any> {
  name: 'LocalDateTime';
}

export type LocaleCodeResolvers = EnumResolverSignature<{ ak?: any, am?: any, ar?: any, as?: any, az?: any, be?: any, bg?: any, bm?: any, bn?: any, bo?: any, br?: any, bs?: any, ca?: any, ce?: any, ckb?: any, cs?: any, cy?: any, da?: any, de?: any, dz?: any, ee?: any, el?: any, en?: any, eo?: any, es?: any, et?: any, eu?: any, fa?: any, ff?: any, fi?: any, fil?: any, fo?: any, fr?: any, fy?: any, ga?: any, gd?: any, gl?: any, gu?: any, gv?: any, ha?: any, he?: any, hi?: any, hr?: any, hu?: any, hy?: any, ia?: any, id?: any, ig?: any, ii?: any, is?: any, it?: any, ja?: any, jv?: any, ka?: any, ki?: any, kk?: any, kl?: any, km?: any, kn?: any, ko?: any, ks?: any, ku?: any, kw?: any, ky?: any, lb?: any, lg?: any, ln?: any, lo?: any, lt?: any, lu?: any, lv?: any, mg?: any, mi?: any, mk?: any, ml?: any, mn?: any, mr?: any, ms?: any, mt?: any, my?: any, nb?: any, nd?: any, ne?: any, nl?: any, nn?: any, no?: any, om?: any, or?: any, os?: any, pa?: any, pl?: any, ps?: any, pt_BR?: any, pt_PT?: any, qu?: any, rm?: any, rn?: any, ro?: any, ru?: any, rw?: any, sa?: any, sc?: any, sd?: any, se?: any, sg?: any, si?: any, sk?: any, sl?: any, sn?: any, so?: any, sq?: any, sr?: any, su?: any, sv?: any, sw?: any, ta?: any, te?: any, tg?: any, th?: any, ti?: any, tk?: any, to?: any, tr?: any, tt?: any, ug?: any, uk?: any, ur?: any, uz?: any, vi?: any, wo?: any, xh?: any, yi?: any, yo?: any, zh_CN?: any, zh_TW?: any, zu?: any }, ResolversTypes['LocaleCode']>;

export type MutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = ResolversObject<{
  appInstallationCheckReadiness?: Resolver<ResolversTypes['AppInstallationCheckReadinessPayload'], ParentType, ContextType, RequireFields<MutationAppInstallationCheckReadinessArgs, 'appInstallationId'>>;
  appInstallationCreate?: Resolver<ResolversTypes['AppInstallationCreatePayload'], ParentType, ContextType, RequireFields<MutationAppInstallationCreateArgs, 'input'>>;
  appInstallationDelete?: Resolver<ResolversTypes['AppInstallationDeletePayload'], ParentType, ContextType, RequireFields<MutationAppInstallationDeleteArgs, 'appInstallationId'>>;
  appInstallationUpdate?: Resolver<ResolversTypes['AppInstallationUpdatePayload'], ParentType, ContextType, RequireFields<MutationAppInstallationUpdateArgs, 'appInstallationId' | 'operations'>>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<'AppCapabilityBinding' | 'AppInstallation' | 'AppLifecycleOperation' | 'AppManifestSnapshot', ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
}>;

export type PageInfoResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['PageInfo'] = ResolversParentTypes['PageInfo']> = ResolversObject<{
  endCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  hasPreviousPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  startCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type QueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = ResolversObject<{
  adminExtensions?: Resolver<Array<ResolversTypes['AdminExtension']>, ParentType, ContextType>;
  appInstallation?: Resolver<Maybe<ResolversTypes['AppInstallation']>, ParentType, ContextType, RequireFields<QueryAppInstallationArgs, 'id'>>;
  apps?: Resolver<ResolversTypes['AppConnection'], ParentType, ContextType, Partial<QueryAppsArgs>>;
}>;

export interface UrlScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['URL'], any> {
  name: 'URL';
}

export type UserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserError'] = ResolversParentTypes['UserError']> = ResolversObject<{
  __resolveType: TypeResolveFn<'GenericUserError', ParentType, ContextType>;
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
}>;

export type Resolvers<ContextType = ServiceContext> = ResolversObject<{
  AdminExtension?: AdminExtensionResolvers<ContextType>;
  AdminExtensionIcon?: AdminExtensionIconResolvers<ContextType>;
  AdminExtensionModal?: AdminExtensionModalResolvers<ContextType>;
  AdminExtensionNavigationItem?: AdminExtensionNavigationItemResolvers<ContextType>;
  AdminExtensionOwner?: AdminExtensionOwnerResolvers<ContextType>;
  AdminExtensionPage?: AdminExtensionPageResolvers<ContextType>;
  AdminExtensionRemote?: AdminExtensionRemoteResolvers<ContextType>;
  AdminExtensionSlot?: AdminExtensionSlotResolvers<ContextType>;
  AppCapabilityBinding?: AppCapabilityBindingResolvers<ContextType>;
  AppCapabilityDefinition?: AppCapabilityDefinitionResolvers<ContextType>;
  AppCapabilityOperation?: AppCapabilityOperationResolvers<ContextType>;
  AppCapabilityReadiness?: AppCapabilityReadinessResolvers<ContextType>;
  AppConnection?: AppConnectionResolvers<ContextType>;
  AppDefinition?: AppDefinitionResolvers<ContextType>;
  AppEdge?: AppEdgeResolvers<ContextType>;
  AppGraphQLSurfaces?: AppGraphQlSurfacesResolvers<ContextType>;
  AppIcon?: AppIconResolvers<ContextType>;
  AppInstallation?: AppInstallationResolvers<ContextType>;
  AppInstallationCheckReadinessPayload?: AppInstallationCheckReadinessPayloadResolvers<ContextType>;
  AppInstallationCreatePayload?: AppInstallationCreatePayloadResolvers<ContextType>;
  AppInstallationDeletePayload?: AppInstallationDeletePayloadResolvers<ContextType>;
  AppInstallationError?: AppInstallationErrorResolvers<ContextType>;
  AppInstallationOperationResult?: AppInstallationOperationResultResolvers<ContextType>;
  AppInstallationScope?: AppInstallationScopeResolvers<ContextType>;
  AppInstallationUpdatePayload?: AppInstallationUpdatePayloadResolvers<ContextType>;
  AppLifecycleOperation?: AppLifecycleOperationResolvers<ContextType>;
  AppLifecycleOperationConnection?: AppLifecycleOperationConnectionResolvers<ContextType>;
  AppLifecycleOperationEdge?: AppLifecycleOperationEdgeResolvers<ContextType>;
  AppLifecycleOperationError?: AppLifecycleOperationErrorResolvers<ContextType>;
  AppManifestSnapshot?: AppManifestSnapshotResolvers<ContextType>;
  AppManifestSnapshotConnection?: AppManifestSnapshotConnectionResolvers<ContextType>;
  AppManifestSnapshotEdge?: AppManifestSnapshotEdgeResolvers<ContextType>;
  AppPermission?: AppPermissionResolvers<ContextType>;
  AppReceiverEndpoint?: AppReceiverEndpointResolvers<ContextType>;
  AppReceiverRetiringToken?: AppReceiverRetiringTokenResolvers<ContextType>;
  AppRuntimeHealth?: AppRuntimeHealthResolvers<ContextType>;
  BigInt?: GraphQLScalarType;
  CalendarDate?: GraphQLScalarType;
  DateTime?: GraphQLScalarType;
  Decimal?: GraphQLScalarType;
  Email?: GraphQLScalarType;
  GenericUserError?: GenericUserErrorResolvers<ContextType>;
  JSON?: GraphQLScalarType;
  LocalDateTime?: GraphQLScalarType;
  LocaleCode?: LocaleCodeResolvers;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  URL?: GraphQLScalarType;
  UserError?: UserErrorResolvers<ContextType>;
}>;

