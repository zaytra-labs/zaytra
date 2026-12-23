export interface FileDeleteCleanupInput {
  readonly fileId: string;
  readonly generation: string;
  /** Organization owning the deleted asset. */
  readonly organizationId: string;
  /** Owner type from the asset group. */
  readonly ownerType: string;
  readonly ownerId: string;
}
