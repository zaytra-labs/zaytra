/**
 * Broker event types - organized by service
 *
 * Events are returned from workflows and emitted via runWorkflow.
 */

// ============================================================================
// Media Events
// ============================================================================

export namespace MediaEvents {
  /** Emitted when a file is soft-deleted */
  export interface FileSoftDeleted {
    fileId: string;
    assetGroupId: string;
    deletedAt: string;
  }

  /** Emitted when a file is hard-deleted */
  export interface FileHardDeleted {
    fileId: string;
  }
}

// ============================================================================
// IAM Events
// ============================================================================

export namespace IAMEvents {
  /** Emitted when an organization is created */
  export interface OrganizationCreated {
    organizationId: string;
    userId: string;
  }

  /** Emitted when an organization is deleted */
  export interface OrganizationDeleted {
    organizationId: string;
  }
}

// ============================================================================
// Project Events
// ============================================================================

export namespace ProjectEvents {
  /** Emitted when a project is created */
  export interface ProjectCreated {
    projectId: string;
    organizationId: string;
    name: string;
    displayName: string;
    defaultLocale: string;
  }

  /** Emitted when a project is deleted */
  export interface ProjectDeleted {
    projectId: string;
    organizationId: string;
  }
}
