import { BaseScript } from "../../../kernel/BaseScript.js";
import { ManagedUpload } from "../../../repositories/ManagedUpload.js";

import type { UrlUploadImageCommitInput, UrlUploadImageCommitResult } from "../dto/index.js";

export class UrlUploadImageCommitScript extends BaseScript<
  UrlUploadImageCommitInput,
  UrlUploadImageCommitResult
> {
  protected async execute(input: UrlUploadImageCommitInput): Promise<UrlUploadImageCommitResult> {
    const { file, reused } = await new ManagedUpload(
      this.repository,
      this.services.storage,
    ).register(
      {
        ownerType: "project",
        ownerId: this.projectId,
        organizationId: this.context.project.organizationId,
      },
      input,
      {
        origin: "IMPORT",
        mimeType: input.mimeType,
        ext: input.ext,
        originalName: input.originalName,
        width: input.width,
        height: input.height,
        sourceUrl: input.sourceUrl,
      },
    );
    if (reused) {
      return {
        fileId: file.id,
        contentHash: file.contentHash ?? input.contentHash,
        reused: true,
        auditChanges: [],
      };
    }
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
