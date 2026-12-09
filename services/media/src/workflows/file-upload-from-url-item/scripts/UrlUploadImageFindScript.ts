import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UrlUploadImageFindInput, UrlUploadIngestResult } from "../dto/index.js";

export class UrlUploadImageFindScript extends BaseScript<
  UrlUploadImageFindInput,
  UrlUploadIngestResult | null
> {
  protected async execute(input: UrlUploadImageFindInput): Promise<UrlUploadIngestResult | null> {
    const group = await this.repository.assetGroup.findByOwner("project", this.projectId);
    const file = group
      ? await this.repository.file.findBySourceUrl(group.id, input.sourceUrl)
      : null;
    return file ? { fileId: file.id, contentHash: file.contentHash ?? "", reused: true } : null;
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}
