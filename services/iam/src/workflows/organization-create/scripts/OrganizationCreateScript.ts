import {
  currentSettings,
  registrationFailure,
} from "../../../repositories/organization/instance.js";
import { ownerCapacity } from "../../../repositories/organization/capacity.js";
import { sql } from "drizzle-orm";
import {
  BaseScript,
  ZodSchema,
  Transactional,
  ValidationError,
  AuthorizationError,
} from "../../../kernel/BaseScript.js";
import {
  organizationCreateScriptInputSchema,
  type OrganizationCreateScriptParams,
  type OrganizationCreateResult,
} from "../dto/OrganizationCreateDto.js";
import { RolesMeta, snapshotRbacCatalog } from "@zaytra/rbac";

export class OrganizationCreateScript extends BaseScript<
  OrganizationCreateScriptParams,
  OrganizationCreateResult
> {
  @Transactional()
  @ZodSchema(organizationCreateScriptInputSchema)
  protected async execute(
    params: OrganizationCreateScriptParams,
  ): Promise<OrganizationCreateResult> {
    const { organizationId, name, displayName } = params;
    const userId = this.currentUser.id;

    const db = this.repository.txManager.getConnection();
    const failure = (code: string): OrganizationCreateResult => ({
      organization: null,
      userErrors: [{ code, message: "Organization admission failed", field: null }],
    });
    const auth = this.context.workflowAuthorization;
    if (
      !auth ||
      auth.kind !== "account" ||
      auth.subject !== userId ||
      !(await this.repository.user.lockPlatformAccount(userId)) ||
      !(await this.services.applicationTokenValidation.verifyWorkflowGrant(auth))
    ) {
      return {
        organization: null,
        userErrors: [
          { code: "UNAUTHENTICATED", message: "Verified platform user is required", field: null },
        ],
      };
    }
    const error = await ownerCapacity(db, params.instanceId!, userId);
    const { settings } = await currentSettings(db, params.instanceId!);
    const refusal = registrationFailure(settings, !!params.invitationId);
    if (refusal) {
      return failure(refusal);
    }
    if (error) {
      return failure(error);
    }
    let profileCode = "free";
    if (params.invitationId) {
      const row = (
        await db.execute<{ profile_code: string }>(
          sql`select i.profile_code from iam.owner_invitation i join iam.platform_identity u on lower(u.email)=lower(i.email) where i.id=${params.invitationId} and i.handle=${name} and i.display_name=${displayName} and i.expires_at>clock_timestamp() and i.accepted_by is null and u.id=${userId} and u.email_verified and u.status='active' and not u.synthetic_email for update of i`,
        )
      ).rows[0];
      if (!row) {
        return failure("INVALID_INVITATION");
      }
      profileCode = row.profile_code;
    }
    const catalog = snapshotRbacCatalog();

    // Create organization in database
    const result = await this.repository.organization.create({
      id: organizationId,
      profileCode,
      provisionId: params.provisionId,
      name,
      displayName,
    });

    if (!result.success || !result.organization) {
      return {
        organization: null,
        userErrors: [
          {
            code: "ORGANIZATION_CREATE_FAILED",
            message: result.error || "Failed to create organization",
            field: null,
          },
        ],
      };
    }

    const org = result.organization;
    if (params.invitationId) {
      await db.execute(
        sql`update iam.owner_invitation set accepted_by=${userId},accepted_provision_id=${org.provisionId} where id=${params.invitationId}`,
      );
    }

    const roleInputs = catalog.roleNames("organization").map((roleName) => {
      const meta = RolesMeta.organization[roleName as keyof typeof RolesMeta.organization];
      return {
        name: roleName,
        displayName: meta?.displayName ?? roleName,
        description: meta?.description,
      };
    });
    await this.repository.role.initializeOrganizationAccess(org.id, userId, roleInputs, catalog);

    // Media asset group is created by OrganizationCreateWorkflow
    // after this transaction commits successfully

    return {
      organization: org,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): OrganizationCreateResult {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      return { organization: null, userErrors: error.errors };
    }
    throw error;
  }
}
