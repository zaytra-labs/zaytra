import type { AggregateMutationAudit, DomainEvent, EventContext } from "./types.js";

// ---------------------------------------------------------------------------------------------
// Public events: a stable contract for handlers outside the publishing service.
// ---------------------------------------------------------------------------------------------

export interface ProjectCreatedEvent extends DomainEvent<
  "projectCreated",
  {
    projectId: string;
    organizationId: string;
    name: string;
    displayName: string;
  }
> {}

export interface ProjectUpdatedEvent extends DomainEvent<
  "projectUpdated",
  {
    projectId: string;
  }
> {}

export interface ProjectDeletedEvent extends DomainEvent<
  "projectDeleted",
  {
    projectId: string;
    organizationId: string;
  }
> {}

export interface OrganizationUpdatedEvent extends DomainEvent<
  "organizationUpdated",
  {
    affectedUserIds: readonly string[];
    organizationId: string;
  }
> {}

export interface ApplicationUserCreatedEvent extends DomainEvent<
  "applicationUserCreated",
  {
    applicationId: string;
    applicationUserId: string;
  }
> {}

export type ApplicationUserProjectionField =
  "email" | "emailVerified" | "firstName" | "lastName" | "phoneNumber" | "phoneNumberVerified";

/**
 * Signals that an application-local IAM identity projection changed.
 * Consumers hydrate the current IAM snapshot through the protected IAM action;
 * the event intentionally carries no personal data.
 */
export interface ApplicationUserUpdatedEvent extends DomainEvent<
  "applicationUserUpdated",
  {
    applicationId: string;
    applicationUserId: string;
    changedFields: readonly ApplicationUserProjectionField[];
    updatedAt: string;
  }
> {}

export interface ApplicationUserStatusChangedEvent extends DomainEvent<
  "applicationUserStatusChanged",
  {
    applicationId: string;
    applicationUserId: string;
    previousStatus: "active" | "blocked";
    status: "active" | "blocked";
    changedAt: string;
  }
> {}

export interface ApplicationUserDeletedEvent extends DomainEvent<
  "applicationUserDeleted",
  {
    applicationId: string;
    applicationUserId: string;
    deletedAt: string;
  }
> {}

export interface FileCreatedEvent extends DomainEvent<
  "fileCreated",
  {
    fileId: string;
    projectId: string;
  }
> {}

export interface FileUpdatedEvent extends DomainEvent<
  "fileUpdated",
  {
    fileId: string;
    projectId: string;
    /** Operation types of the update that changed the file. */
    changedOperationTypes: readonly string[];
  }
> {}

/** The file is soft-deleted; references to it must be released. */
export interface FileDeletedEvent extends DomainEvent<
  "fileDeleted",
  {
    fileId: string;
    projectId: string;
  }
> {}

/** The file and its objects are removed for good. */
export interface FileHardDeletedEvent extends DomainEvent<
  "fileHardDeleted",
  {
    fileId: string;
  }
> {}

export interface AppInstallationCreatedEvent extends DomainEvent<
  "appInstallationCreated",
  {
    projectId: string;
    appInstallationId: string;
  }
> {}

export interface AppInstallationUpdatedEvent extends DomainEvent<
  "appInstallationUpdated",
  {
    projectId: string;
    appInstallationId: string;
  }
> {}

export interface AppInstallationDeletedEvent extends DomainEvent<
  "appInstallationDeleted",
  {
    projectId: string;
    appInstallationId: string;
  }
> {}

/**
 * Public platform events by type. Every key is listed in
 * `specs/docs/architecture/event-dispatch.md`; changing a payload is a breaking change of the
 * framework API.
 */
export interface PublicEventMap {
  "organization.holdChanged": DomainEvent<
    "organization.holdChanged",
    {
      organizationId: string;
      source: "OPERATOR" | "BILLING";
      active: boolean;
      effectiveSuspended: boolean;
      reason: string;
      generation: number;
      changedAt: string;
    }
  >;
  "organization.deletionRequested": DomainEvent<
    "organization.deletionRequested",
    {
      organizationId: string;
      requestId: string;
      ownerUserId: string;
      cutoffAt: string;
      purgeDeadlineAt: string;
      lifecycleGeneration: number;
    }
  >;
  "organization.restored": DomainEvent<
    "organization.restored",
    {
      organizationId: string;
      requestId: string;
      restoredAt: string;
      lifecycleGeneration: number;
    }
  >;
  "organization.purged": DomainEvent<
    "organization.purged",
    {
      organizationId: string;
      requestId: string;
      purgedAt: string;
      lifecycleGeneration: number;
    }
  >;
  "organization.activated": DomainEvent<
    "organization.activated",
    {
      organizationId: string;
      handle: string;
      ownerUserId: string;
      activatedAt: string;
      initialProfileCode: string;
    }
  >;
  "organization.ownerChanged": DomainEvent<
    "organization.ownerChanged",
    {
      organizationId: string;
      previousOwnerUserId: string;
      newOwnerUserId: string;
      changedAt: string;
    }
  >;
  "operations.entitlementsApplied": DomainEvent<
    "operations.entitlementsApplied",
    {
      organizationId: string;
      commandKey: string;
      profileCode: string;
      profileVersion: string;
      externalRef: string | null;
      effectiveAt: string;
    }
  >;
  projectCreated: ProjectCreatedEvent;
  projectUpdated: ProjectUpdatedEvent;
  projectDeleted: ProjectDeletedEvent;
  organizationUpdated: OrganizationUpdatedEvent;
  applicationUserCreated: ApplicationUserCreatedEvent;
  applicationUserUpdated: ApplicationUserUpdatedEvent;
  applicationUserStatusChanged: ApplicationUserStatusChangedEvent;
  applicationUserDeleted: ApplicationUserDeletedEvent;
  fileCreated: FileCreatedEvent;
  fileUpdated: FileUpdatedEvent;
  fileDeleted: FileDeletedEvent;
  fileHardDeleted: FileHardDeletedEvent;
  appInstallationCreated: AppInstallationCreatedEvent;
  appInstallationUpdated: AppInstallationUpdatedEvent;
  appInstallationDeleted: AppInstallationDeletedEvent;
}

// ---------------------------------------------------------------------------------------------
// Type helpers
// ---------------------------------------------------------------------------------------------

/** Public event types: the only types `@EventHandler` and `emitEvent` accept. */
export type EventType = keyof PublicEventMap;

/** The event contract of a type; a union of contracts for a union of types. */
export type EventOf<T extends EventType> = PublicEventMap[T];

export type EventPayloadOf<T extends EventType> = EventOf<T>["payload"];

/** Any public event. */
export type ZaytraEvent = PublicEventMap[EventType];

/** Input of the `events.emit` workflow before the broker adds the trusted `source`. */
export interface EventEmitParams<TType extends string = string, TPayload = unknown> {
  /** Kept outside the integration payload. Events routes this only to Audit. */
  audit?: AggregateMutationAudit;
  eventType: TType;
  payload: TPayload;
  context: Omit<EventContext, "correlationId"> & { correlationId?: string };
  subject: { type: string; id: string };
  actor?: { type: "user" | "service" | "system"; id?: string };
  emitKey: string;
}

/**
 * Publication of a contracted event: a union with one member per type, so the payload is checked
 * against the contract of the `eventType` it is published with, also for a union of types.
 */
export type EventEmitInput<T extends EventType = EventType> = {
  [K in T]: EventEmitParams<K, EventPayloadOf<K>>;
}[T];
