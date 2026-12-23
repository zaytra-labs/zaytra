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
  memberRemoveInputSchema,
  type MemberRemoveParams,
  type MemberRemoveResult,
} from "../dto/MemberRemoveDto.js";

export interface MemberRemoveScriptParams extends MemberRemoveParams {
  readonly actorId: string;
}

export class MemberRemoveScript extends BaseScript<MemberRemoveScriptParams, MemberRemoveResult> {
  @Transactional()
  @ZodSchema(memberRemoveInputSchema.extend({ actorId: z.string().min(1) }))
  protected async execute(params: MemberRemoveScriptParams): Promise<MemberRemoveResult> {
    const decision = await applyOrganizationPosition(this.repository, params.actorId, {
      type: "memberRemove",
      command: params,
    });
    if (decision.kind === "rejected") {
      return { removedMemberId: null, userErrors: [decision.error] };
    }
    if (!decision.result.entityId) {
      throw new Error("Missing removed membership");
    }
    return { removedMemberId: decision.result.entityId, userErrors: [] };
  }

  protected handleError(error: unknown): MemberRemoveResult {
    if (error instanceof ValidationError) {
      return {
        removedMemberId: null,
        userErrors: error.errors,
      };
    }

    if (error instanceof AuthorizationError) {
      return {
        removedMemberId: null,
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
