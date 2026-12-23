/**
 * Media service broker action types
 */
import type { EntityRef, UserError, AssetOwnerType } from "../shared.js";

// ============================================================================
// AssetGroup Actions
// ============================================================================

export interface CreateAssetGroupParams {
  provisionId?: string;
  ownerType: AssetOwnerType;
  ownerId: string;
}

export interface CreateAssetGroupResult {
  assetGroup: {
    id: string;
    ownerType: string;
    ownerId: string;
  } | null;
  userErrors: UserError[];
}

export interface DeleteAssetGroupParams {
  provisionId?: string;
  ownerType: AssetOwnerType;
  ownerId: string;
}

export interface DeleteAssetGroupResult {
  deletedAssetGroupId: string | null;
  userErrors: UserError[];
}

/** Trusted Project command for provisioning a project-owned asset group. */
export interface ProvisionProjectAssetGroupParams {
  provisionId?: string;
  projectId: string;
  organizationId: string;
  userId: string;
}

export type ProvisionProjectAssetGroupResult = CreateAssetGroupResult;

/** Idempotent compensation for ProvisionProjectAssetGroupParams. */
export interface RemoveProjectAssetGroupParams {
  provisionId?: string;
  projectId: string;
  organizationId: string;
  userId: string;
}

export type RemoveProjectAssetGroupResult = DeleteAssetGroupResult;

export interface GetAssetGroupParams {
  ownerType: AssetOwnerType;
  ownerId: string;
}

export interface GetAssetGroupResult {
  assetGroup: {
    id: string;
    ownerType: string;
    ownerId: string;
  } | null;
  userErrors: UserError[];
}

// ============================================================================
// File Link/Unlink Actions
// ============================================================================

export interface FileOwnerRef {
  type: AssetOwnerType;
  id: string;
}

export interface FileLinkParams {
  /** Identifies one attachment across retries and subsequent reuse of the same file. */
  attachmentId?: string;
  fileId: string;
  entityRef: EntityRef;
  owner: FileOwnerRef;
  role: string;
}

export interface FileLinkResult {
  success: boolean;
  code: "LINKED" | "FILE_NOT_FOUND" | "FILE_INACTIVE" | "OWNER_MISMATCH" | "LINK_FAILED";
  activeRefCount: number;
  fileExists: boolean;
  fileActive: boolean;
}

export interface ValidateOwnedFileParams {
  fileId: string;
  owner: FileOwnerRef;
  requiredAccess?: "PRIVATE";
  role?: string;
  entityRef?: EntityRef;
}

export interface ValidateOwnedFileResult {
  valid: boolean;
}

export interface GetPrivateOwnedFileUrlParams extends ValidateOwnedFileParams {
  role: string;
  entityRef: EntityRef;
}

export interface GetPrivateOwnedFileUrlResult {
  url: string | null;
}

/** Server-side read of an owned private file with the exact role and entity link. */
export type ReadPrivateOwnedFileParams = GetPrivateOwnedFileUrlParams;

export interface ReadPrivateOwnedFileResult {
  /** Null when the file is missing, not private, unlinked, expired or above 10 MiB. */
  contentBase64: string | null;
}

export interface ClaimPrivateEvidenceParams {
  fileId: string;
  owner: FileOwnerRef;
}

export interface ClaimPrivateEvidenceResult {
  claimed: boolean;
}

export interface FileUnlinkParams {
  /** Identifies one attachment across retries and subsequent reuse of the same file. */
  attachmentId?: string;
  fileId: string;
  entityRef: EntityRef;
  role: string;
}

export interface FileUnlinkResult {
  success: boolean;
  activeRefCount: number;
  fileExists: boolean;
  fileActive: boolean;
}

// ============================================================================
// Batch File Link/Unlink Actions
// ============================================================================

export interface FileLinkItem {
  fileId: string;
  role: string;
}

export interface FileLinkManyParams {
  items: FileLinkItem[];
  entityRef: EntityRef;
  owner: FileOwnerRef;
}

export interface FileLinkManyResult {
  linkedCount: number;
  skippedCount: number;
}

export interface FileUnlinkManyParams {
  items: FileLinkItem[];
  entityRef: EntityRef;
}

export interface FileUnlinkManyResult {
  unlinkedCount: number;
  skippedCount: number;
}

// ============================================================================
// Entity Deleted / Sync Actions
// ============================================================================

export interface EntityDeletedParams {
  entityRef: EntityRef;
}

export interface EntityDeletedResult {
  unlinkedCount: number;
}

export interface SyncEntityFilesParams {
  entityRef: EntityRef;
  owner: FileOwnerRef;
  fileIds: string[];
  role?: string;
}

export interface SyncEntityFilesResult {
  unlinkedCount: number;
  linkedCount: number;
  skippedCount: number;
}

export interface ResolveImportImageReferencesParams {
  sourceUrls: string[];
  context: { organizationId: string; projectId: string; userId: string };
}

export interface ResolveImportImageReferencesResultItem {
  sourceUrl: string;
  fileId: string;
}

// ============================================================================
// Trusted generated artifacts
// ============================================================================

interface UploadGeneratedFileCommonParams {
  owner: FileOwnerRef;
  entityRef: EntityRef;
  role: string;
  filename: string;
  mimeType: string;
  idempotencyKey: string;
  expiresAt?: string;
}

export type UploadGeneratedFileParams = UploadGeneratedFileCommonParams &
  (
    | { contentBase64: string; contentChunksBase64?: never }
    | { contentBase64?: never; contentChunksBase64: string[] }
  );

export interface UploadGeneratedFileResult {
  fileId: string | null;
  userErrors: UserError[];
}

export interface DeleteOwnedFilesParams {
  owner: FileOwnerRef;
  fileIds: string[];
  permanent?: boolean;
}

export interface DeleteOwnedFilesResult {
  acceptedIds: string[];
  errors: Array<{ fileId: string; code: string }>;
}

export type LogoAttachmentParams = {
  organizationId: string;
  fileId: string;
  attachmentId: string;
} & (
  | { operation: "prepare" | "inspect" }
  | { operation: "release"; effectId: string; fenceIfAbsent: boolean }
);
export type LogoAttachmentResult = {
  code: "LINKED" | "RELEASED" | "FILE_NOT_FOUND" | "FILE_INACTIVE" | "OWNER_MISMATCH";
  attachmentId: string;
};
