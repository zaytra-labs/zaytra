import { GlobalIdEntity } from "./entities";

/**
 * Codes below this value belong to the platform services and built-in Apps; types registered by
 * services and Apps built on the platform use the range from this value.
 */
export const GLOBAL_ID_REGISTERED_CODE_MIN = 1000;

// Permanent wire codes. Never renumber or reuse a code. The high bit marks UTF-8 IDs.
export const GLOBAL_ID_TYPE_CODES = {
  [GlobalIdEntity.User]: 1,
  [GlobalIdEntity.Organization]: 2,
  [GlobalIdEntity.Application]: 3,
  [GlobalIdEntity.ApplicationOAuthClient]: 4,
  [GlobalIdEntity.ApplicationUser]: 5,
  [GlobalIdEntity.ApplicationUserLinkedAccount]: 6,
  [GlobalIdEntity.Role]: 7,
  [GlobalIdEntity.Member]: 8,
  [GlobalIdEntity.ApiKey]: 9,
  [GlobalIdEntity.Session]: 10,
  [GlobalIdEntity.File]: 11,
  [GlobalIdEntity.MediaAssetGroup]: 12,
  [GlobalIdEntity.Bucket]: 13,
  [GlobalIdEntity.CdnConfiguration]: 14,
  [GlobalIdEntity.CdnRoutingRule]: 15,
  [GlobalIdEntity.FileUploadFromUrlJob]: 16,
  [GlobalIdEntity.AppInstallation]: 17,
  [GlobalIdEntity.AppCapabilityBinding]: 18,
  [GlobalIdEntity.AppLifecycleOperation]: 19,
  [GlobalIdEntity.AppManifestSnapshot]: 20,
  [GlobalIdEntity.AppInstallationIncident]: 21,
  [GlobalIdEntity.DbosApplication]: 22,
  [GlobalIdEntity.DbosWorkflow]: 23,
  [GlobalIdEntity.DbosExecutor]: 24,
  [GlobalIdEntity.AuditEntry]: 25,
  [GlobalIdEntity.AuditComment]: 26,
  [GlobalIdEntity.AuditServiceActor]: 27,
  [GlobalIdEntity.AuditSystemActor]: 28,
  [GlobalIdEntity.Project]: 29,
  [GlobalIdEntity.ProjectLocale]: 30,
  [GlobalIdEntity.SmtpConnection]: 31,
} as const satisfies Record<GlobalIdEntity, number>;
