import { BaseScript } from "../../../kernel/BaseScript.js";
import type {
  UrlUploadJobCreateInput,
  UrlUploadAdmissionInput,
  UrlUploadAdmissionResult,
} from "../dto/index.js";
export class UrlUploadJobCreateScript extends BaseScript<UrlUploadJobCreateInput, boolean> {
  protected async execute(input: UrlUploadJobCreateInput) {
    await this.getOrCreateProjectAssetGroup();
    return this.repository.urlUploadJob.create(
      { organizationId: this.context.project.organizationId, projectId: this.projectId },
      input.jobId,
      input.urls,
      input.workflowId,
    );
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}
export class UrlUploadAdmissionCommitScript extends BaseScript<UrlUploadAdmissionInput, void> {
  protected execute(input: UrlUploadAdmissionInput) {
    return this.repository.urlUploadJob.markAdmitted(
      { organizationId: this.context.project.organizationId, projectId: this.projectId },
      input.jobId,
    );
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}
export class UrlUploadAdmissionReadScript extends BaseScript<
  UrlUploadAdmissionInput,
  UrlUploadAdmissionResult | null
> {
  protected async execute(input: UrlUploadAdmissionInput) {
    const job = await this.repository.urlUploadJob.read(
      { organizationId: this.context.project.organizationId, projectId: this.projectId },
      input.jobId,
    );
    return job ? { admitted: job.admitted } : null;
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}
