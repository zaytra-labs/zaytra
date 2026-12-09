import { BaseScript } from "../../../kernel/BaseScript.js";

export interface OrganizationOwnerReadParams {
  readonly organizationId: string;
}

export interface OrganizationOwnerReadResult {
  readonly userId: string | null;
}

export class OrganizationOwnerReadScript extends BaseScript<
  OrganizationOwnerReadParams,
  OrganizationOwnerReadResult
> {
  protected async execute(
    params: OrganizationOwnerReadParams,
  ): Promise<OrganizationOwnerReadResult> {
    const owner = await this.repository.organization.findOwner(params.organizationId);
    return { userId: owner?.userId ?? null };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}

export interface OrganizationMemberRoleReadParams {
  readonly organizationId: string;
  readonly userId: string;
  readonly domain: string;
}

export interface OrganizationMemberRoleReadResult {
  readonly role: string | null;
}

export class OrganizationMemberRoleReadScript extends BaseScript<
  OrganizationMemberRoleReadParams,
  OrganizationMemberRoleReadResult
> {
  protected async execute(
    params: OrganizationMemberRoleReadParams,
  ): Promise<OrganizationMemberRoleReadResult> {
    const assignment = await this.repository.organization.findUserRole(
      params.organizationId,
      params.userId,
      params.domain,
    );
    if (!assignment) {
      return { role: null };
    }
    const role = await this.repository.organization.findRoleById(
      params.organizationId,
      assignment.roleId,
    );
    return { role: role?.name ?? null };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
