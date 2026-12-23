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
  ownershipTransferInputSchema,
  type OwnershipTransferParams,
  type OwnershipTransferResult,
} from "../dto/OwnershipTransferDto.js";

export interface OwnershipTransferScriptParams extends OwnershipTransferParams {
  readonly actorId: string;
}

export class OwnershipTransferScript extends BaseScript<
  OwnershipTransferScriptParams,
  OwnershipTransferResult
> {
  @Transactional()
  @ZodSchema(ownershipTransferInputSchema.extend({ actorId: z.string().min(1) }))
  protected async execute(params: OwnershipTransferScriptParams): Promise<OwnershipTransferResult> {
    const decision = await applyOrganizationPosition(this.repository, params.actorId, {
      type: "ownership",
      command: params,
    });
    if (decision.kind === "rejected") {
      return { success: false, userErrors: [decision.error] };
    }
    return { success: true, userErrors: [] };
  }

  protected handleError(error: unknown): OwnershipTransferResult {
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
            field: ["organizationId"],
          },
        ],
      };
    }

    throw error;
  }
}
