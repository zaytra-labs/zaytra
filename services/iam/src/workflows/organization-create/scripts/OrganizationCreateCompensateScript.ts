import type { OrganizationProvisioningParams } from "../dto/index.js";
import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";

export class OrganizationCreateCompensateScript extends BaseScript<
  OrganizationProvisioningParams,
  void
> {
  @Transactional()
  protected async execute(input: OrganizationProvisioningParams): Promise<void> {
    await this.repository.organization.cancelProvisioning(input.organizationId);
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
