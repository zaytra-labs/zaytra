import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";

export class OrganizationCreateCompensateScript extends BaseScript<
  { readonly organizationId: string },
  void
> {
  @Transactional()
  protected async execute(input: { readonly organizationId: string }): Promise<void> {
    await this.repository.organization.delete(input.organizationId);
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
