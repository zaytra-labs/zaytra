import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";
import type { Organization } from "../../../repositories/models/authorization.js";
import type { OrganizationProvisioningParams } from "../dto/index.js";

export class OrganizationFinishProvisioningScript extends BaseScript<
  OrganizationProvisioningParams,
  Organization | null
> {
  @Transactional()
  protected execute({
    organizationId,
  }: OrganizationProvisioningParams): Promise<Organization | null> {
    return this.repository.organization.finishProvisioning(organizationId);
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
