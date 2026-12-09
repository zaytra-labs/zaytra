import { BaseScript } from "../../../kernel/BaseScript.js";
import type { OrganizationUpdateReadResult } from "../dto/index.js";

export class OrganizationUpdateReadScript extends BaseScript<
  { readonly organizationId: string },
  OrganizationUpdateReadResult
> {
  protected async execute(input: {
    readonly organizationId: string;
  }): Promise<OrganizationUpdateReadResult> {
    const organization = await this.repository.organization.findById(input.organizationId);
    return {
      found: organization !== null,
      name: organization?.name ?? null,
      displayName: organization?.displayName ?? null,
      logoId: organization?.logoId ?? null,
    };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
