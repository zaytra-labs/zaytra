/**
 * Broker action types - organized by service
 */

// Shared types
export type { EntityRef, UserError, AssetOwnerType } from "../shared.js";

// Apps service actions
export * as Apps from "./apps.js";
export { AppsCapabilityErrorCodes } from "./apps.js";
export type { AppsCapabilityErrorCode, CapabilityFailureDetails } from "./apps.js";
export type {
  AppInstallationStatus,
  AppLifecycleAcceptedResult,
  InstallAppParams,
  UpdateAppParams,
  SuspendAppParams,
  ResumeAppParams,
  UninstallAppParams,
  ExecuteCapabilityParams,
  ExecuteCapabilityResult,
  ListCapabilityRoutesParams,
  ListCapabilityRoutesResult,
  CapabilityRoute,
  CapabilityTarget,
  AssignCapabilityParams,
  AssignCapabilityResult,
  UnassignCapabilityParams,
  UnassignCapabilityResult,
} from "./apps.js";

// Notifications service actions
export * as Notifications from "./notifications.js";
export type {
  NotificationDefinitionKey,
  NotificationChannel,
  NotificationAudience,
  NotificationPurpose,
  NotificationRecipientSnapshot,
  NotificationSnapshot,
  NotificationTemplateVariable,
  NotificationTemplateVariableType,
  NotificationDefinitionMetadata,
  EnqueueNotificationParams,
  EnqueueNotificationResult,
  NotificationDeliveryInputBase,
  EmailDeliveryInput,
  SmsDeliveryInput,
  NotificationDeliveryInput,
  NotificationDeliveryReceipt,
  SendTestNotificationParams,
  PreviewNotificationParams,
  PreviewNotificationResult,
  GetNotificationDefinitionParams,
  GetNotificationTemplateParams,
  GetNotificationDeliveryParams,
  ListNotificationDeliveryAttemptsParams,
} from "./notifications.js";

// Project service actions
export * as Project from "./project.js";
export { ProjectProfileActions } from "./project.js";
export type {
  GetProjectProfileParams,
  GetProjectProfileResult,
  ProjectProfile,
  ProjectProfileAddress,
  ProjectProfileBrand,
} from "./project.js";

// Media service actions
export * as Media from "./media.js";
export type {
  // AssetGroup
  CreateAssetGroupParams,
  CreateAssetGroupResult,
  DeleteAssetGroupParams,
  DeleteAssetGroupResult,
  ProvisionProjectAssetGroupParams,
  ProvisionProjectAssetGroupResult,
  RemoveProjectAssetGroupParams,
  RemoveProjectAssetGroupResult,
  GetAssetGroupParams,
  GetAssetGroupResult,
  // File Link/Unlink
  FileLinkParams,
  FileLinkResult,
  FileOwnerRef,
  FileUnlinkParams,
  FileUnlinkResult,
  FileLinkItem,
  FileLinkManyParams,
  FileLinkManyResult,
  FileUnlinkManyParams,
  FileUnlinkManyResult,
  // Entity operations
  EntityDeletedParams,
  EntityDeletedResult,
  SyncEntityFilesParams,
  SyncEntityFilesResult,
} from "./media.js";

// IAM service actions
export * as IAM from "./iam.js";
export type {
  // Roles
  Permission,
  RoleConfig,
  CreateRolesParams,
  CreateRolesResult,
  AssignRoleParams,
  AssignRoleResult,
  // Authorization
  AuthorizeParams,
  BrokerAuthorizeParams,
  AuthorizeResult,
  BatchAuthorizeRequest,
  BatchAuthorizeParams,
  BatchAuthorizeResult,
  // User
  GetCurrentUserParams,
  GetCurrentUserResult,
} from "./iam.js";
