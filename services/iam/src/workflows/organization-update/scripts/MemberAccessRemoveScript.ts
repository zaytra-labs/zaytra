import { applyOrganizationPosition } from "../../../services/organizationCommand.js";
import { z } from "zod";
import {
  BaseScript,
  ZodSchema,
  Transactional,
  ValidationError,
} from "../../../kernel/BaseScript.js";
import { AuthorizationError } from "@zaytra/service-runtime";
import {
  memberAccessRemoveInputSchema,
  type MemberAccessRemoveParams,
  type MemberAccessRemoveResult,
} from "../dto/MemberAccessRemoveDto.js";

export interface MemberAccessRemoveScriptParams extends MemberAccessRemoveParams {
  readonly actorId: string;
}

export class MemberAccessRemoveScript extends BaseScript<
  MemberAccessRemoveScriptParams,
  MemberAccessRemoveResult
> {
  @Transactional()
  @ZodSchema(memberAccessRemoveInputSchema.extend({ actorId: z.string().min(1) }))
  protected async execute(
    params: MemberAccessRemoveScriptParams,
  ): Promise<MemberAccessRemoveResult> {
    const decision = await applyOrganizationPosition(this.repository, params.actorId, {
      type: "memberAccessRemove",
      command: params,
    });
    if (decision.kind === "rejected") {
      return { success: false, userErrors: [decision.error] };
    }
    if (!decision.result.entityId) {
      throw new Error("Missing removed assignment");
    }
    return { success: true, removedAssignmentId: decision.result.entityId, userErrors: [] };
  }

  protected handleError(error: unknown): MemberAccessRemoveResult {
    if (error instanceof ValidationError) {
      return {
        success: false,
        userErrors: error.errors,
      };
    }

    if (error instanceof AuthorizationError) {
      return {
        success: false,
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
