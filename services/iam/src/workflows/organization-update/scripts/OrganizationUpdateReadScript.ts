import { organizationGate } from "../../../authorization/operationAccess.js";
import { commandAuthorization } from "../../../services/commandAuthorization.js";
import { verifiedRoleActor } from "../../../services/RolePermissionPolicy.js";
import { BaseScript } from "../../../kernel/BaseScript.js";
import type { OrganizationUpdateReadResult } from "../dto/index.js";

export class OrganizationUpdateReadScript extends BaseScript<
  { readonly organizationId: string },
  OrganizationUpdateReadResult
> {
  protected async execute(input: {
    readonly organizationId: string;
  }): Promise<OrganizationUpdateReadResult> {
    const { organizationId } = input;
    const actorId = verifiedRoleActor(this.context, organizationId);
    const decision = await commandAuthorization(
      this.repository,
      {
        actorId,
        organizationId,
        includeProfile: true,
        gates: [organizationGate(organizationId, "org.profile", "write")],
      },
      "preview",
    );
    if (decision.kind === "rejected") {
      return { found: false, name: null, displayName: null, logoId: null, error: decision.error };
    }
    const profile = decision.authorization.snapshot.profile;
    if (!profile) {
      throw new Error("Missing organization profile");
    }
    return { found: true, ...profile };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
