/**
 * Platform-only event contracts: internal events, their owners and the helpers over public and
 * internal events together. Platform services import them from `@zaytra/event-contracts/platform`;
 * the public `zaytra/events` subpath does not expose them.
 */
import type { EventEmitParams, EventType, PublicEventMap } from "./events.js";
import type { DomainEvent } from "./types.js";

/** Schema of the audit envelope; Audit validates delivered events with it. */
export { projectAuditFact, auditRecordDigest } from "./audit-receipt.js";
export { aggregateMutationAuditSchema } from "./audit-schema.js";
export type { AggregateMutationAuditOperation, CommandApplicationFact } from "./types.js";

// ---------------------------------------------------------------------------------------------
// Internal events: published and consumed by the platform only; they may change at any release.
// ---------------------------------------------------------------------------------------------

export interface AppInstallationSecretsChangedEvent extends DomainEvent<
  "app.installation.secrets_changed",
  {
    installationId: string;
    appCode: string;
    projectId: string;
    organizationId: string;
    operationId: string;
    secretNames: readonly string[];
  }
> {}

export interface ApplicationRegistrationCompletedEvent extends DomainEvent<
  "applicationRegistrationCompleted",
  {
    id: string;
    applicationId: string;
    applicationUserId: string;
    organizationId: string;
    policyRevision: number;
    completedAt: string;
  }
> {}

interface RoleLifecyclePayload {
  organizationId: string;
  roleId: string;
}

export interface RoleCreatedEvent extends DomainEvent<"roleCreated", RoleLifecyclePayload> {}

export interface RoleUpdatedEvent extends DomainEvent<"roleUpdated", RoleLifecyclePayload> {}

export interface RoleDeletedEvent extends DomainEvent<"roleDeleted", RoleLifecyclePayload> {}

export interface BucketCreatedEvent extends DomainEvent<
  "bucketCreated",
  {
    bucketId: string;
    projectId: string;
  }
> {}

export interface CdnConfigurationCreatedEvent extends DomainEvent<
  "cdnConfigurationCreated",
  {
    cdnConfigurationId: string;
    projectId: string;
  }
> {}

export interface CdnConfigurationUpdatedEvent extends DomainEvent<
  "cdnConfigurationUpdated",
  {
    cdnConfigurationId: string;
    projectId: string;
    changedOperationTypes: readonly string[];
  }
> {}

export interface CdnConfigurationDeletedEvent extends DomainEvent<
  "cdnConfigurationDeleted",
  {
    cdnConfigurationId: string;
    projectId: string;
  }
> {}

/** Internal platform events by type. Not available to `@EventHandler` and `emitEvent`. */
export const AUDIT_FACT = "auditFactRecorded" as const;

export interface AuditFactPayload {
  eventType: string;
  commandId: string;
  groupId: string;
  audit: import("./types.js").AggregateMutationAudit;
}

export interface InternalEventMap {
  projectLifecycleChanged: DomainEvent<"projectLifecycleChanged", Record<string, never>>;
  "operations.policyChanged": DomainEvent<"operations.policyChanged", Record<string, never>>;
  ownershipRequested: DomainEvent<"ownershipRequested", Record<string, never>>;
  operatorAccessChanged: DomainEvent<"operatorAccessChanged", Record<string, never>>;
  projectFilePurged: DomainEvent<"projectFilePurged", { projectId: string }>;
  installationSecretRevoked: DomainEvent<"installationSecretRevoked", { projectId: string }>;
  auditFactRecorded: DomainEvent<typeof AUDIT_FACT, AuditFactPayload>;
  "app.installation.secrets_changed": AppInstallationSecretsChangedEvent;
  applicationRegistrationCompleted: ApplicationRegistrationCompletedEvent;
  roleCreated: RoleCreatedEvent;
  roleUpdated: RoleUpdatedEvent;
  roleDeleted: RoleDeletedEvent;
  bucketCreated: BucketCreatedEvent;
  cdnConfigurationCreated: CdnConfigurationCreatedEvent;
  cdnConfigurationUpdated: CdnConfigurationUpdatedEvent;
  cdnConfigurationDeleted: CdnConfigurationDeletedEvent;
}

/** The platform service that publishes each public event. */
export const PUBLIC_EVENT_OWNERS = {
  "organization.activated": "iam",
  "organization.holdChanged": "iam",
  "organization.deletionRequested": "iam",
  "organization.restored": "iam",
  "organization.purged": "iam",
  "organization.ownerChanged": "iam",
  "operations.entitlementsApplied": "operations",
  projectCreated: "iam",
  projectUpdated: "iam",
  projectDeleted: "iam",
  organizationUpdated: "iam",
  applicationUserCreated: "iam",
  applicationUserUpdated: "iam",
  applicationUserStatusChanged: "iam",
  applicationUserDeleted: "iam",
  fileCreated: "media",
  fileUpdated: "media",
  fileDeleted: "media",
  fileHardDeleted: "media",
  appInstallationCreated: "apps",
  appInstallationUpdated: "apps",
  appInstallationDeleted: "apps",
} as const satisfies Record<keyof PublicEventMap, string>;

/**
 * The platform service that publishes each internal event. Only the owner may name an internal
 * type in its `contributions` (audited events, notification triggers), so no other service comes to
 * depend on its payload.
 */
export const INTERNAL_EVENT_OWNERS = {
  projectLifecycleChanged: "iam",
  "operations.policyChanged": "operations",
  ownershipRequested: "iam",
  operatorAccessChanged: "iam",
  auditFactRecorded: "events",
  projectFilePurged: "media",
  installationSecretRevoked: "apps",
  "app.installation.secrets_changed": "apps",
  applicationRegistrationCompleted: "iam",
  roleCreated: "iam",
  roleUpdated: "iam",
  roleDeleted: "iam",
  bucketCreated: "media",
  cdnConfigurationCreated: "media",
  cdnConfigurationUpdated: "media",
  cdnConfigurationDeleted: "media",
} as const satisfies Record<keyof InternalEventMap, string>;

/** The owner of a platform event type; `undefined` for a type the platform does not publish. */
export function platformEventOwner(
  eventType: string,
): { service: string; internal: boolean } | undefined {
  if (Object.hasOwn(INTERNAL_EVENT_OWNERS, eventType)) {
    return {
      service: INTERNAL_EVENT_OWNERS[eventType as keyof typeof INTERNAL_EVENT_OWNERS],
      internal: true,
    };
  }
  if (Object.hasOwn(PUBLIC_EVENT_OWNERS, eventType)) {
    return {
      service: PUBLIC_EVENT_OWNERS[eventType as keyof typeof PUBLIC_EVENT_OWNERS],
      internal: false,
    };
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Type helpers
// ---------------------------------------------------------------------------------------------

export type InternalEventType = keyof InternalEventMap;

/** Every event type the platform publishes, public and internal. */
export type PlatformEventType = EventType | InternalEventType;

export type PlatformEventMap = PublicEventMap & InternalEventMap;

/** The event contract of a public or internal type. */
export type PlatformEventOf<T extends PlatformEventType> = PlatformEventMap[T];

export type PlatformEventPayloadOf<T extends PlatformEventType> = PlatformEventOf<T>["payload"];

export type InternalEvent = InternalEventMap[InternalEventType];

/** Publication of a public or internal event, checked against the contract of its type. */
export type PlatformEventEmitInput<T extends PlatformEventType = PlatformEventType> = {
  [K in T]: EventEmitParams<K, PlatformEventPayloadOf<K>>;
}[T];
