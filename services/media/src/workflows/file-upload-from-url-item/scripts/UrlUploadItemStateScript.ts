import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UrlUploadItemStateInput } from "../dto/index.js";
export class UrlUploadItemStateScript extends BaseScript<UrlUploadItemStateInput, void> {
  protected execute(input: UrlUploadItemStateInput) {
    return this.repository.urlUploadJob.updateItem(
      { organizationId: this.context.project.organizationId, projectId: this.projectId },
      input.jobId,
      input.position,
      input.status,
      input.fileId,
      input.errorCode,
      input.workerId,
    );
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}
