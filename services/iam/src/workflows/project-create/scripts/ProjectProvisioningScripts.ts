import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";
import type { ProjectProvisioningParams } from "../dto/index.js";

export class ProjectProvisioningGuardScript extends BaseScript<ProjectProvisioningParams, void> {
  protected async execute({ organizationId, projectId }: ProjectProvisioningParams): Promise<void> {
    if (!(await this.repository.project.isPending(organizationId, projectId))) {
      throw new Error("Organization was deleted during Media provisioning");
    }
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}

export class ProjectConfirmScript extends BaseScript<ProjectProvisioningParams, void> {
  @Transactional()
  protected async execute({ organizationId, projectId }: ProjectProvisioningParams): Promise<void> {
    if (!(await this.repository.project.finishProvisioning(organizationId, projectId))) {
      throw new Error("Project was deleted during Media provisioning");
    }
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}

export class ProjectCreateCompensateScript extends BaseScript<ProjectProvisioningParams, void> {
  @Transactional()
  protected async execute({ organizationId, projectId }: ProjectProvisioningParams): Promise<void> {
    await this.repository.project.cancelProvisioning(organizationId, projectId);
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
