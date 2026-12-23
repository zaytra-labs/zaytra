import { applyOrganizationPosition } from "../../../services/organizationCommand.js";
import {
  BaseScript,
  ZodSchema,
  Transactional,
  ValidationError,
} from "../../../kernel/BaseScript.js";
import { AuthorizationError } from "@zaytra/service-runtime";
import {
  memberInviteInputSchema,
  type MemberInviteParams,
  type MemberInviteResult,
} from "../dto/MemberInviteDto.js";

export class MemberInviteScript extends BaseScript<MemberInviteParams, MemberInviteResult> {
  @Transactional()
  @ZodSchema(memberInviteInputSchema)
  protected async execute(params: MemberInviteParams): Promise<MemberInviteResult> {
    const decision = await applyOrganizationPosition(this.repository, params.invitedBy, {
      type: "memberInvite",
      command: params,
    });
    if (decision.kind === "rejected") {
      return { member: null, userErrors: [decision.error] };
    }
    const { entityId, member, firstAssignment } = decision.result;
    if (!member || !entityId || !firstAssignment) {
      throw new Error("Missing invitation result");
    }
    return {
      membershipId: entityId,
      member: {
        ...member,
        grantedAt: firstAssignment.grantedAt,
        grantedBy: firstAssignment.grantedBy,
      },
      userErrors: [],
    };
  }

  protected handleError(error: unknown): MemberInviteResult {
    if (error instanceof ValidationError) {
      return {
        member: null,
        userErrors: error.errors,
      };
    }

    if (error instanceof AuthorizationError) {
      return {
        member: null,
        userErrors: [
          {
            code: "FORBIDDEN",
            message: error.message,
            field: [],
          },
        ],
      };
    }

    throw error;
  }
}
