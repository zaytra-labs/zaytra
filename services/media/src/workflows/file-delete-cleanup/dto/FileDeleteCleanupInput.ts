export interface FileDeleteCleanupInput {
  readonly fileId: string;
  /** Organization owning the deleted asset. */
  readonly organizationId: string;
  /** Owner type from the asset group. */
  readonly ownerType: string;
}
