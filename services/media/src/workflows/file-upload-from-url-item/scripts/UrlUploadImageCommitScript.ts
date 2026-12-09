import { BaseScript } from "../../../kernel/BaseScript.js";
import { buildPublicUrl, getBucketName } from "../../../infrastructure/s3/index.js";

import type { UrlUploadImageCommitInput, UrlUploadImageCommitResult } from "../dto/index.js";

export class UrlUploadImageCommitScript extends BaseScript<
  UrlUploadImageCommitInput,
  UrlUploadImageCommitResult
> {
  protected async execute(input: UrlUploadImageCommitInput): Promise<UrlUploadImageCommitResult> {
    const assetGroup = await this.repository.assetGroup.getOrCreate({
      ownerType: "project",
      ownerId: this.projectId,
    });
    await this.repository.file.lockContentIdentity(assetGroup.id, `source-url:${input.sourceUrl}`);
    const existing = await this.repository.file.findBySourceUrl(assetGroup.id, input.sourceUrl);
    if (existing) {
      return {
        fileId: existing.id,
        contentHash: existing.contentHash ?? input.contentHash,
        reused: true,
        auditChanges: [],
      };
    }
    const bucket = await this.repository.bucket.getDefault(getBucketName());
    const file = await this.repository.file.create(assetGroup.id, {
      provider: "S3",
      url: buildPublicUrl(input.objectKey),
      mimeType: input.mimeType,
      ext: input.ext,
      sizeBytes: input.sizeBytes,
      originalName: input.originalName,
      width: input.width ?? null,
      height: input.height ?? null,
      sourceUrl: input.sourceUrl,
      contentHash: input.contentHash,
      idempotencyKey: null,
      isProcessed: true,
    });
    await this.repository.s3Object.create(assetGroup.id, {
      fileId: file.id,
      bucketId: bucket.id,
      objectKey: input.objectKey,
      etag: input.etag,
      storageClass: "STANDARD",
    });
    await this.repository.fileDeletionState.create(file.id);
    return {
      fileId: file.id,
      contentHash: input.contentHash,
      reused: false,
      auditChanges: [
        { path: "provider", kind: "SET", after: { state: "VISIBLE", value: "S3" } },
        { path: "mimeType", kind: "SET", after: { state: "VISIBLE", value: input.mimeType } },
        { path: "sizeBytes", kind: "SET", after: { state: "VISIBLE", value: input.sizeBytes } },
      ],
    };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
