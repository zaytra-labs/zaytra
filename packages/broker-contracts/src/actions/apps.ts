/**
 * Apps service broker action types
 */

export type AppInstallationStatus =
  | "PENDING_CONSENT"
  | "INSTALLING"
  | "ACTIVE"
  | "INSTALL_FAILED"
  | "SUSPENDING"
  | "SUSPENDED"
  | "RESUMING"
  | "UPDATING"
  | "UPDATE_FAILED"
  | "UNINSTALLING"
  | "UNINSTALLED"
  | "UNINSTALL_FAILED";

export interface AppLifecycleAcceptedResult {
  installationId: string;
  operationId: string;
  workflowId: string;
  status: AppInstallationStatus;
  duplicate: boolean;
}

export interface InstallAppParams {
  appCode: string;
  organizationId: string;
  projectId: string;
  configuration?: Record<string, unknown>;
  grantedScopes?: string[];
  secrets?: Record<string, string>;
  installedByUserId?: string;
  idempotencyKey: string;
  correlationId?: string;
}

export interface UpdateAppParams {
  installationId: string;
  projectId: string;
  configuration?: Record<string, unknown>;
  grantedScopes?: string[];
  secrets?: Record<string, string>;
  idempotencyKey: string;
  userId?: string;
  correlationId?: string;
}

export interface SuspendAppParams {
  installationId: string;
  projectId: string;
  idempotencyKey: string;
  userId?: string;
  correlationId?: string;
}

export interface ResumeAppParams {
  installationId: string;
  projectId: string;
  idempotencyKey: string;
  userId?: string;
  correlationId?: string;
}

export interface UninstallAppParams {
  installationId: string;
  projectId: string;
  idempotencyKey: string;
  userId?: string;
  correlationId?: string;
}

/**
 * Purpose of a capability call (see AppServingPolicy in Apps). ADMISSION (default) needs an ACTIVE
 * installation; SERVICING and CONFIGURATION require a pinned installationId and an operation the
 * capability allows for that purpose.
 */
export type CapabilityServingPurpose = "ADMISSION" | "SERVICING" | "CONFIGURATION";

export interface ExecuteCapabilityParams {
  projectId: string;
  capability: string;
  operation: string;
  installationId?: string;
  purpose?: CapabilityServingPurpose;
  target?: CapabilityTarget;
  input?: unknown;
  correlationId?: string;
}

export interface ListCapabilityRoutesParams {
  projectId: string;
  capability: string;
  operation: string;
  /** With a purpose other than ADMISSION, lists only this installation's route. */
  installationId?: string;
  purpose?: CapabilityServingPurpose;
}

export interface CapabilityRoute {
  capabilityRouteId: string;
  installationId: string;
  appCode: string;
  appVersion: string;
  routeRevision: string;
}

export interface ListCapabilityRoutesResult {
  routes: CapabilityRoute[];
}

export interface CapabilityTarget {
  aggregate: string;
  aggregateId: string;
  domain: string;
}

export interface ExecuteCapabilityResult<TData = unknown> {
  capabilityRouteId: string;
  installationId: string;
  appCode: string;
  appVersion: string;
  routeRevision: string;
  data: TData;
}

/**
 * Platform codes of a failed `apps.executeCapability` call .
 * They travel as `KernelError.code` with `CapabilityFailureDetails`; callers never parse messages.
 */
export const AppsCapabilityErrorCodes = {
  /** The installation declares the operation, but its route is not serving right now. */
  routeUnavailable: "APP_ROUTE_UNAVAILABLE",
  /** The installation has no binding for the operation: the capability is absent. */
  operationUndeclared: "APP_OPERATION_UNDECLARED",
  /** Route lookup failed because of a temporary infrastructure error. */
  routeResolutionFailed: "APP_ROUTE_RESOLUTION_FAILED",
  runtimeUnavailable: "APP_RUNTIME_UNAVAILABLE",
  /** The App handler failed without a structured error code. */
  implementationException: "APP_IMPLEMENTATION_EXCEPTION",
  /**
   * The public URL lease the App requested cannot be issued (validUntil beyond the platform
   * ceiling). Raised before the App reaches the provider, so nothing was created.
   */
  httpLeaseUnavailable: "APP_HTTP_LEASE_UNAVAILABLE",
  /** The installation's public HTTP surface is not serving; no lease was issued. */
  httpSurfaceNotActive: "APP_HTTP_SURFACE_NOT_ACTIVE",
} as const;

export type AppsCapabilityErrorCode =
  (typeof AppsCapabilityErrorCodes)[keyof typeof AppsCapabilityErrorCodes];

/**
 * `KernelError.details` of a failed capability call. With `source: "APP"` the error code is the
 * structured code the App declared; with
 * `source: "PLATFORM"` it is one of `AppsCapabilityErrorCodes`.
 */
export interface CapabilityFailureDetails {
  readonly source: "PLATFORM" | "APP";
  readonly effect: "NOT_APPLIED" | "UNKNOWN";
  readonly installationId: string | null;
}

export interface AssignCapabilityParams {
  organizationId: string;
  projectId: string;
  installationId: string;
  capability: string;
  target: CapabilityTarget;
  precedence?: number;
  requestId: string;
  locale: string;
  requestTimestamp: number;
}

export interface AssignCapabilityResult {
  assignmentIds: string[];
}

export interface UnassignCapabilityParams {
  organizationId: string;
  projectId: string;
  installationId: string;
  capability: string;
  target: CapabilityTarget;
  requestId: string;
  locale: string;
  requestTimestamp: number;
}

export interface UnassignCapabilityResult {
  removed: number;
}

export interface CapabilityReadiness {
  capability: string | null;
  status: "NOT_CONFIGURED" | "CHECKING" | "READY" | "INVALID" | "UNAVAILABLE";
  reasonCode: string | null;
  mode: string | null;
  configurationRevision: string;
  checkedAt: string | null;
}
export interface GetCapabilityReadinessParams {
  installationId: string;
  organizationId: string;
  projectId: string;
  capability: string | null;
}
