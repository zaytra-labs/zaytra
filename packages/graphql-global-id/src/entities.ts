/**
 * Global ID types owned by the platform services and the built-in Apps shipped with the platform.
 * Services and Apps built on the platform register their own types with `registerGlobalIdTypes`
 * instead of editing this enum, so the registered code range stays free for them.
 */
export enum GlobalIdEntity {
  // IAM
  User = "User",
  Organization = "Organization",
  Application = "Application",
  ApplicationOAuthClient = "ApplicationOAuthClient",
  ApplicationUser = "ApplicationUser",
  ApplicationUserLinkedAccount = "ApplicationUserLinkedAccount",
  Role = "Role",
  Member = "Member",
  ApiKey = "ApiKey",
  Session = "Session",
  // Media
  File = "File",
  MediaAssetGroup = "MediaAssetGroup",
  Bucket = "Bucket",
  CdnConfiguration = "CdnConfiguration",
  CdnRoutingRule = "CdnRoutingRule",
  FileUploadFromUrlJob = "FileUploadFromUrlJob",
  // Apps
  AppInstallation = "AppInstallation",
  AppCapabilityBinding = "AppCapabilityBinding",
  AppLifecycleOperation = "AppLifecycleOperation",
  AppManifestSnapshot = "AppManifestSnapshot",
  AppInstallationIncident = "AppInstallationIncident",
  // Workflow control
  DbosApplication = "DbosApplication",
  DbosWorkflow = "DbosWorkflow",
  DbosExecutor = "DbosExecutor",
  // Audit
  AuditEntry = "AuditEntry",
  AuditComment = "AuditComment",
  AuditServiceActor = "AuditServiceActor",
  AuditSystemActor = "AuditSystemActor",
  // Project
  Project = "Project",
  ProjectLocale = "ProjectLocale",
  // Built-in Apps
  SmtpConnection = "SmtpConnection",
}

/**
 * Global ID types registered by services and Apps. Extend it through declaration merging next to
 * the matching `registerGlobalIdTypes` call. A client project augments `zaytra/graphql`; platform
 * code inside the monorepo augments `@zaytra/graphql-global-id`:
 *
 * ```typescript
 * declare module "zaytra/graphql" {
 *   interface GlobalIdTypeRegistry {
 *     Invoice: true;
 *   }
 * }
 * registerGlobalIdTypes({ Invoice: 1000 });
 * ```
 */
// oxlint-disable-next-line no-empty-interface
export interface GlobalIdTypeRegistry {}

/**
 * Type representing any valid Global ID entity type
 */
export type GlobalIdType =
  | (typeof GlobalIdEntity)[keyof typeof GlobalIdEntity]
  | Extract<keyof GlobalIdTypeRegistry, string>;
