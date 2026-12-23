import { applyOrganizationPosition } from "../../../services/organizationCommand.js";
import {
  BaseScript,
  ZodSchema,
  Transactional,
  ValidationError,
} from "../../../kernel/BaseScript.js";
import { AuthorizationError } from "@zaytra/service-runtime";
import { z } from "zod";
import {
  memberRoleChangeInputSchema,
  type MemberRoleChangeParams,
  type MemberRoleChangeResult,
} from "../dto/MemberRoleChangeDto.js";

export interface MemberAccessGrantScriptParams extends MemberRoleChangeParams {
  readonly actorId: string;
}

const memberRoleChangeScriptInputSchema = memberRoleChangeInputSchema.extend({
  actorId: z.string().min(1, "Actor ID is required"),
});

export class MemberAccessGrantScript extends BaseScript<
  MemberAccessGrantScriptParams,
  MemberRoleChangeResult
> {
  @Transactional()
  @ZodSchema(memberRoleChangeScriptInputSchema)
  protected async execute(params: MemberAccessGrantScriptParams): Promise<MemberRoleChangeResult> {
    const decision = await applyOrganizationPosition(this.repository, params.actorId, {
      type: "memberAccessGrant",
      command: params,
    });
    if (decision.kind === "rejected") {
      return { member: null, userErrors: [decision.error] };
    }
    if (!decision.result.member) {
      throw new Error("Missing grant result");
    }
    return { member: decision.result.member, userErrors: [] };
  }

  protected handleError(error: unknown): MemberRoleChangeResult {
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
