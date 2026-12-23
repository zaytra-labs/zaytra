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
};

export type OpsAssignment = {
  __typename?: "Assignment";
  approvedBy: Scalars["String"]["output"];
  assignedAt: Scalars["String"]["output"];
  expired: Scalars["Boolean"]["output"];
  expiresAt?: Maybe<Scalars["String"]["output"]>;
  purpose: Scalars["String"]["output"];
  role: Scalars["String"]["output"];
  userId: Scalars["ID"]["output"];
};

export type OpsBillingAccount = {
  __typename?: "BillingAccount";
  connected: Scalars["Boolean"]["output"];
  desiredProfile?: Maybe<Scalars["String"]["output"]>;
  overdue: Scalars["Boolean"]["output"];
  pending: Scalars["Boolean"]["output"];
  provider: Scalars["String"]["output"];
  review: Array<Scalars["String"]["output"]>;
  syncedAt?: Maybe<Scalars["String"]["output"]>;
  synchronized: Scalars["Boolean"]["output"];
};

export type OpsDependencyObservation = {
  __typename?: "DependencyObservation";
  dependency: Scalars["String"]["output"];
  latencyMs: Scalars["Int"]["output"];
  observedAt: Scalars["String"]["output"];
  state: Scalars["String"]["output"];
};

export type OpsDirectoryEntry = {
  __typename?: "DirectoryEntry";
  displayName: Scalars["String"]["output"];
  handle: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  owner?: Maybe<Scalars["ID"]["output"]>;
  state: Scalars["String"]["output"];
};

export type OpsExecutorHeartbeat = {
  __typename?: "ExecutorHeartbeat";
  application: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  lastHeartbeatAt: Scalars["String"]["output"];
  runtime: Scalars["String"]["output"];
  stale: Scalars["Boolean"]["output"];
  state: Scalars["String"]["output"];
  version: Scalars["String"]["output"];
};

export type OpsInstanceNoticeState = {
  __typename?: "InstanceNoticeState";
  acceptedAt?: Maybe<Scalars["String"]["output"]>;
  error?: Maybe<Scalars["String"]["output"]>;
  id: Scalars["ID"]["output"];
  recipients?: Maybe<Scalars["Int"]["output"]>;
  sendAt: Scalars["String"]["output"];
  subject: Scalars["String"]["output"];
  text: Scalars["String"]["output"];
};

export type OpsInstancePolicy = {
  __typename?: "InstancePolicy";
  banner: Scalars["String"]["output"];
  defaultLocale: Scalars["String"]["output"];
  emailOtpSignIn: Scalars["Boolean"]["output"];
  maintenance: Scalars["Boolean"]["output"];
  name: Scalars["String"]["output"];
  passwordSignIn: Scalars["Boolean"]["output"];
  refreshTtlSeconds: Scalars["Int"]["output"];
  registration: RegistrationPolicy;
  requireMfa: Scalars["Boolean"]["output"];
  revision: Scalars["Int"]["output"];
  sessionTtlSeconds: Scalars["Int"]["output"];
  socialSignIn: Scalars["Boolean"]["output"];
};

export type OpsInstanceSettingsInput = {
  defaultLocale: Scalars["String"]["input"];
  emailOtpSignIn: Scalars["Boolean"]["input"];
  name: Scalars["String"]["input"];
  passwordSignIn: Scalars["Boolean"]["input"];
  refreshTtlSeconds: Scalars["Int"]["input"];
  registration: RegistrationPolicy;
  requireMfa: Scalars["Boolean"]["input"];
  sessionTtlSeconds: Scalars["Int"]["input"];
  socialSignIn: Scalars["Boolean"]["input"];
};

export type OpsInstanceSettingsState = {
  __typename?: "InstanceSettingsState";
  confirmedAt?: Maybe<Scalars["String"]["output"]>;
  desired: OpsInstancePolicy;
  error?: Maybe<Scalars["String"]["output"]>;
  installed?: Maybe<OpsInstancePolicy>;
};

export type OpsMutation = {
  __typename?: "Mutation";
  applyEntitlements: Scalars["ID"]["output"];
  billingReconcile: Scalars["Boolean"]["output"];
  cancelOperatorInvitation: Scalars["Boolean"]["output"];
  clearHold: OpsTenantChange;
  initiateOwnership: Scalars["ID"]["output"];
  inviteOperator: Scalars["Boolean"]["output"];
  inviteOwner: Scalars["ID"]["output"];
  publishProfile: Scalars["Boolean"]["output"];
  requestDeletion: OpsTenantChange;
  restoreTenant: OpsTenantChange;
  retrySnapshots: Scalars["Boolean"]["output"];
  revokeOperator: Scalars["Boolean"]["output"];
  saveProfile: Scalars["Boolean"]["output"];
  scheduleInstanceNotice: Scalars["ID"]["output"];
  setHold: OpsTenantChange;
  setInstanceLimits: Scalars["Boolean"]["output"];
  setMaintenance: Scalars["Int"]["output"];
  setPlatformUserBlocked: Scalars["Boolean"]["output"];
  testSystemMail: Scalars["Boolean"]["output"];
  updateInstanceSettings: Scalars["Int"]["output"];
};

export type OpsMutationApplyEntitlementsArgs = {
  commandKey: Scalars["String"]["input"];
  effectiveAt?: InputMaybe<Scalars["String"]["input"]>;
  organizationId: Scalars["ID"]["input"];
  overrides: Array<OpsOperationsOverrideInput>;
  profileCode: Scalars["String"]["input"];
  reason: Scalars["String"]["input"];
  replacePending?: InputMaybe<Scalars["Boolean"]["input"]>;
};

export type OpsMutationBillingReconcileArgs = {
  commandKey: Scalars["String"]["input"];
};

export type OpsMutationCancelOperatorInvitationArgs = {
  userId: Scalars["ID"]["input"];
};

export type OpsMutationClearHoldArgs = {
  commandKey: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  projectId?: InputMaybe<Scalars["ID"]["input"]>;
  reason: Scalars["String"]["input"];
};

export type OpsMutationInitiateOwnershipArgs = {
  commandKey: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  recipientId: Scalars["ID"]["input"];
};

export type OpsMutationInviteOperatorArgs = {
  expiresInHours?: InputMaybe<Scalars["Int"]["input"]>;
  purpose: Scalars["String"]["input"];
  role: Scalars["String"]["input"];
  userId: Scalars["ID"]["input"];
};

export type OpsMutationInviteOwnerArgs = {
  commandKey: Scalars["String"]["input"];
  displayName: Scalars["String"]["input"];
  email: Scalars["String"]["input"];
  handle: Scalars["String"]["input"];
  profileCode: Scalars["String"]["input"];
};

export type OpsMutationPublishProfileArgs = {
  code: Scalars["String"]["input"];
  commandKey: Scalars["String"]["input"];
};

export type OpsMutationRequestDeletionArgs = {
  commandKey: Scalars["String"]["input"];
  handle: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  projectId?: InputMaybe<Scalars["ID"]["input"]>;
};

export type OpsMutationRestoreTenantArgs = {
  commandKey: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  projectId?: InputMaybe<Scalars["ID"]["input"]>;
  requestId: Scalars["ID"]["input"];
};

export type OpsMutationRevokeOperatorArgs = {
  userId: Scalars["ID"]["input"];
};

export type OpsMutationSaveProfileArgs = {
  code: Scalars["String"]["input"];
  commandKey: Scalars["String"]["input"];
  terms: Array<OpsOperationsTermInput>;
};

export type OpsMutationScheduleInstanceNoticeArgs = {
  commandKey: Scalars["String"]["input"];
  sendAt: Scalars["String"]["input"];
  subject: Scalars["String"]["input"];
  text: Scalars["String"]["input"];
};

export type OpsMutationSetHoldArgs = {
  commandKey: Scalars["String"]["input"];
  organizationId: Scalars["ID"]["input"];
  projectId?: InputMaybe<Scalars["ID"]["input"]>;
  reason: Scalars["String"]["input"];
};

export type OpsMutationSetInstanceLimitsArgs = {
  commandKey: Scalars["String"]["input"];
  terms: Array<OpsOperationsTermInput>;
};

export type OpsMutationSetMaintenanceArgs = {
  banner: Scalars["String"]["input"];
  commandKey: Scalars["String"]["input"];
  maintenance: Scalars["Boolean"]["input"];
};

export type OpsMutationSetPlatformUserBlockedArgs = {
  blocked: Scalars["Boolean"]["input"];
  userId: Scalars["ID"]["input"];
};

export type OpsMutationUpdateInstanceSettingsArgs = {
  commandKey: Scalars["String"]["input"];
  settings: OpsInstanceSettingsInput;
};

export type OpsOperationsAssignment = {
  __typename?: "OperationsAssignment";
  activationError?: Maybe<Scalars["String"]["output"]>;
  active: Scalars["Boolean"]["output"];
  code: Scalars["String"]["output"];
  overrides: Array<OpsOperationsOverride>;
  scheduled: Array<OpsOperationsSwitch>;
  version: Scalars["Int"]["output"];
};

export type OpsOperationsDelivery = {
  __typename?: "OperationsDelivery";
  confirmedAt?: Maybe<Scalars["String"]["output"]>;
  desired: OpsOperationsSnapshot;
  effective?: Maybe<OpsOperationsSnapshot>;
  error?: Maybe<Scalars["String"]["output"]>;
  installed?: Maybe<OpsOperationsSnapshot>;
  lag: Scalars["Float"]["output"];
  observations: Array<OpsOperationsObservation>;
  unavailableKeys: Array<Scalars["String"]["output"]>;
  updatedAt: Scalars["String"]["output"];
};

export type OpsOperationsLimit = {
  __typename?: "OperationsLimit";
  available: Scalars["Boolean"]["output"];
  ceiling?: Maybe<Scalars["Float"]["output"]>;
  countedAs?: Maybe<Scalars["String"]["output"]>;
  defaultTerm?: Maybe<OpsOperationsTerm>;
  key: Scalars["String"]["output"];
  kind: OperationsLimitKind;
  max?: Maybe<Scalars["Float"]["output"]>;
  min?: Maybe<Scalars["Float"]["output"]>;
  modes: Array<OperationsMode>;
  scope: OperationsScope;
  unit?: Maybe<OperationsUnit>;
};

export type OperationsLimitKind = "GATE" | "GAUGE" | "MAX";

export type OperationsMode = "HARD" | "UNLIMITED";

export type OpsOperationsObservation = {
  __typename?: "OperationsObservation";
  available: Scalars["Boolean"]["output"];
  key: Scalars["String"]["output"];
  observedAt?: Maybe<Scalars["String"]["output"]>;
  projectId?: Maybe<Scalars["ID"]["output"]>;
  reserved?: Maybe<Scalars["Float"]["output"]>;
  stale: Scalars["Boolean"]["output"];
  target: Scalars["String"]["output"];
  value?: Maybe<Scalars["Float"]["output"]>;
};

export type OpsOperationsOverride = {
  __typename?: "OperationsOverride";
  expiresAt?: Maybe<Scalars["String"]["output"]>;
  projectId?: Maybe<Scalars["ID"]["output"]>;
  term: OpsOperationsTerm;
};

export type OpsOperationsOverrideInput = {
  expiresAt?: InputMaybe<Scalars["String"]["input"]>;
  projectId?: InputMaybe<Scalars["ID"]["input"]>;
  term: OpsOperationsTermInput;
};

export type OpsOperationsProfile = {
  __typename?: "OperationsProfile";
  code: Scalars["String"]["output"];
  draft: Array<OpsOperationsTerm>;
  id: Scalars["ID"]["output"];
  published: Scalars["Int"]["output"];
  versions: Array<OpsOperationsVersion>;
};

export type OperationsScope = "instance" | "organization" | "project";

export type OpsOperationsSnapshot = {
  __typename?: "OperationsSnapshot";
  limits: Array<OpsOperationsTerm>;
  projects: Array<OpsOperationsOverride>;
  revision: Scalars["Float"]["output"];
  service: Scalars["String"]["output"];
};

export type OpsOperationsState = {
  __typename?: "OperationsState";
  catalog: Array<OpsOperationsLimit>;
  profile?: Maybe<OpsOperationsAssignment>;
  services: Array<OpsOperationsDelivery>;
};

export type OpsOperationsSwitch = {
  __typename?: "OperationsSwitch";
  effectiveAt: Scalars["String"]["output"];
  overrides: Array<OpsOperationsOverride>;
  profileCode?: Maybe<Scalars["String"]["output"]>;
  version?: Maybe<Scalars["Int"]["output"]>;
};

export type OpsOperationsTerm = {
  __typename?: "OperationsTerm";
  enabled?: Maybe<Scalars["Boolean"]["output"]>;
  key: Scalars["String"]["output"];
  kind: OperationsLimitKind;
  mode?: Maybe<OperationsMode>;
  unit?: Maybe<OperationsUnit>;
  value?: Maybe<Scalars["Float"]["output"]>;
};

export type OpsOperationsTermInput = {
  enabled?: InputMaybe<Scalars["Boolean"]["input"]>;
  key: Scalars["String"]["input"];
  kind: OperationsLimitKind;
  mode?: InputMaybe<OperationsMode>;
  unit?: InputMaybe<OperationsUnit>;
  value?: InputMaybe<Scalars["Float"]["input"]>;
};

export type OperationsUnit = "bytes" | "count";

export type OpsOperationsVersion = {
  __typename?: "OperationsVersion";
  id: Scalars["ID"]["output"];
  terms: Array<OpsOperationsTerm>;
  version: Scalars["Int"]["output"];
};

export type OpsOperator = {
  __typename?: "Operator";
  capabilities: Array<Scalars["String"]["output"]>;
  role: Scalars["String"]["output"];
  userId: Scalars["ID"]["output"];
};

export type OpsOperatorExtension = {
  __typename?: "OperatorExtension";
  description: Scalars["String"]["output"];
  displayName: Scalars["String"]["output"];
  key: Scalars["String"]["output"];
  locales: Array<Scalars["String"]["output"]>;
  module: Scalars["String"]["output"];
  remote: OpsOperatorExtensionRemote;
  sdkVersionRange: Scalars["String"]["output"];
  service: Scalars["String"]["output"];
  slots: Array<OpsOperatorExtensionSlot>;
  version: Scalars["String"]["output"];
};

export type OpsOperatorExtensionRemote = {
  __typename?: "OperatorExtensionRemote";
  contentHash: Scalars["String"]["output"];
  manifestUrl: Scalars["String"]["output"];
  name: Scalars["String"]["output"];
};

export type OpsOperatorExtensionSlot = {
  __typename?: "OperatorExtensionSlot";
  id: Scalars["String"]["output"];
  label?: Maybe<Scalars["String"]["output"]>;
  module: Scalars["String"]["output"];
  order: Scalars["Int"]["output"];
  slot: Scalars["String"]["output"];
};

export type OpsQuery = {
  __typename?: "Query";
  auditedPayload?: Maybe<OpsRedactedPayload>;
  currentOperator: OpsOperator;
  dependencyHealth: Array<OpsDependencyObservation>;
  entitlementProfiles: Array<OpsOperationsProfile>;
  entitlementState: OpsOperationsState;
  executors: Array<OpsExecutorHeartbeat>;
  instanceNotices: Array<OpsInstanceNoticeState>;
  instanceSettings: OpsInstanceSettingsState;
  operatorBillingAccount?: Maybe<OpsBillingAccount>;
  operatorExtensions: Array<OpsOperatorExtension>;
  operators: Array<OpsAssignment>;
  organizationDirectory: Array<OpsDirectoryEntry>;
  organizationStates: OpsTenantStates;
  projectStates: OpsTenantStates;
  runs: OpsRetainedRuns;
  topology: Array<OpsRuntimePlacement>;
};

export type OpsQueryAuditedPayloadArgs = {
  id: Scalars["ID"]["input"];
  reason: Scalars["String"]["input"];
};

export type OpsQueryEntitlementStateArgs = {
  organizationId?: InputMaybe<Scalars["ID"]["input"]>;
};

export type OpsQueryOperatorsArgs = {
  after?: InputMaybe<Scalars["ID"]["input"]>;
};

export type OpsQueryOrganizationDirectoryArgs = {
  search?: InputMaybe<Scalars["String"]["input"]>;
};

export type OpsQueryOrganizationStatesArgs = {
  cursor?: InputMaybe<Scalars["ID"]["input"]>;
  limit?: InputMaybe<Scalars["Int"]["input"]>;
  organizationId?: InputMaybe<Scalars["ID"]["input"]>;
};

export type OpsQueryProjectStatesArgs = {
  cursor?: InputMaybe<Scalars["ID"]["input"]>;
  limit?: InputMaybe<Scalars["Int"]["input"]>;
  organizationId?: InputMaybe<Scalars["ID"]["input"]>;
};

export type OpsQueryRunsArgs = {
  cursor?: InputMaybe<Scalars["ID"]["input"]>;
  id?: InputMaybe<Scalars["ID"]["input"]>;
  limit?: InputMaybe<Scalars["Int"]["input"]>;
  operation?: InputMaybe<Scalars["String"]["input"]>;
  status?: InputMaybe<Scalars["String"]["input"]>;
};

export type OpsRedactedPayload = {
  __typename?: "RedactedPayload";
  failed: Scalars["Boolean"]["output"];
  id: Scalars["ID"]["output"];
  input?: Maybe<Scalars["String"]["output"]>;
  output?: Maybe<Scalars["String"]["output"]>;
};

export type RegistrationPolicy = "CLOSED" | "INVITE_ONLY" | "OPEN";

export type OpsRetainedRun = {
  __typename?: "RetainedRun";
  application: Scalars["String"]["output"];
  attempts: Scalars["Int"]["output"];
  id: Scalars["ID"]["output"];
  operation: Scalars["String"]["output"];
  queue?: Maybe<Scalars["String"]["output"]>;
  startedAt: Scalars["String"]["output"];
  status: Scalars["String"]["output"];
  updatedAt: Scalars["String"]["output"];
};

export type OpsRetainedRuns = {
  __typename?: "RetainedRuns";
  items: Array<OpsRetainedRun>;
  nextCursor?: Maybe<Scalars["ID"]["output"]>;
};

export type OpsRuntimePlacement = {
  __typename?: "RuntimePlacement";
  application?: Maybe<Scalars["String"]["output"]>;
  name: Scalars["String"]["output"];
  roles: Array<Scalars["String"]["output"]>;
  services: Array<Scalars["String"]["output"]>;
  workerGroups: Array<Scalars["String"]["output"]>;
};

export type OpsTenantChange = {
  __typename?: "TenantChange";
  active?: Maybe<Scalars["Boolean"]["output"]>;
  cutoffAt?: Maybe<Scalars["String"]["output"]>;
  effectiveSuspended?: Maybe<Scalars["Boolean"]["output"]>;
  error?: Maybe<Scalars["String"]["output"]>;
  generation?: Maybe<Scalars["Int"]["output"]>;
  lifecycleGeneration?: Maybe<Scalars["Int"]["output"]>;
  purgeDeadlineAt?: Maybe<Scalars["String"]["output"]>;
  requestId?: Maybe<Scalars["ID"]["output"]>;
  source?: Maybe<Scalars["String"]["output"]>;
  state?: Maybe<Scalars["String"]["output"]>;
};

export type OpsTenantDeletion = {
  __typename?: "TenantDeletion";
  cutoffAt: Scalars["String"]["output"];
  purgeDeadlineAt: Scalars["String"]["output"];
  requestId: Scalars["ID"]["output"];
  withinRecovery: Scalars["Boolean"]["output"];
};

export type OpsTenantHold = {
  __typename?: "TenantHold";
  active: Scalars["Boolean"]["output"];
  changedAt: Scalars["String"]["output"];
  generation: Scalars["Int"]["output"];
  reason: Scalars["String"]["output"];
  source: Scalars["String"]["output"];
};

export type OpsTenantState = {
  __typename?: "TenantState";
  deletionRequest?: Maybe<OpsTenantDeletion>;
  effectiveState: Scalars["String"]["output"];
  effectiveSuspended: Scalars["Boolean"]["output"];
  handle: Scalars["String"]["output"];
  holds: Array<OpsTenantHold>;
  inheritedSuspension?: Maybe<Scalars["Boolean"]["output"]>;
  lifecycle: Scalars["String"]["output"];
  lifecycleGeneration: Scalars["Int"]["output"];
  organizationId: Scalars["ID"]["output"];
  ownerUserId?: Maybe<Scalars["ID"]["output"]>;
  parentLifecycle?: Maybe<Scalars["String"]["output"]>;
  projectId?: Maybe<Scalars["ID"]["output"]>;
  status?: Maybe<Scalars["String"]["output"]>;
};

export type OpsTenantStates = {
  __typename?: "TenantStates";
  items: Array<OpsTenantState>;
  nextCursor?: Maybe<Scalars["ID"]["output"]>;
};
