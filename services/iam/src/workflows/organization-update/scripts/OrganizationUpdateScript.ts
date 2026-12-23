import { z } from "zod";
import { verifiedRoleActor } from "../../../services/RolePermissionPolicy.js";
import { applyOrganizationPosition } from "../../../services/organizationCommand.js";
import {
  BaseScript,
  ZodSchema,
  Transactional,
  ValidationError,
} from "../../../kernel/BaseScript.js";
import { AuthorizationError } from "@zaytra/service-runtime";
import {
  organizationUpdateInputSchema,
  type OrganizationUpdateResult,
} from "../dto/OrganizationUpdateDto.js";

// This is an internal step input. The workflow supplies the previous logo from its own read.
const scriptInput = organizationUpdateInputSchema.extend({
  preparedLogo: z.strictObject({ previous: z.string().min(1).nullable() }).optional(),
});
export type OrganizationUpdateScriptInput = z.infer<typeof scriptInput>;
export type OrganizationUpdateStepResult = OrganizationUpdateResult;

/** Apply a single profile position through the shared transaction writer. */
export class OrganizationUpdateScript extends BaseScript<
  OrganizationUpdateScriptInput,
  OrganizationUpdateStepResult
> {
  @Transactional()
  @ZodSchema(scriptInput)
  protected async execute({
    preparedLogo,
    ...params
  }: OrganizationUpdateScriptInput): Promise<OrganizationUpdateStepResult> {
    const actorId = verifiedRoleActor(this.context, params.organizationId);
    const outcome = await applyOrganizationPosition(
      this.repository,
      actorId,
      {
        type: "fields",
        command: params,
      },
      preparedLogo,
    );
    if (outcome.kind === "rejected") {
      return {
        organization: null,
        userErrors: [outcome.error],
      };
    }
    const organization =
      outcome.result.organization ??
      (await this.repository.organization.findById(params.organizationId));
    if (!organization) {
      throw new Error("Missing locked organization");
    }
    return { organization, userErrors: [] };
  }

  protected handleError(error: unknown): OrganizationUpdateResult {
    if (error instanceof ValidationError) {
      return {
        organization: null,
        userErrors: error.errors,
      };
    }

    if (error instanceof AuthorizationError) {
      return {
        organization: null,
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
