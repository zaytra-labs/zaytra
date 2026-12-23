import type { UserError } from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../../../kernel/types.js";
import type { MutationPermission } from "../../mutationAuthorization.js";
import { z } from "zod";
import { projectIdentitySchema } from "../../../services/project/projectIdentity.js";

export const projectCreateSchema = projectIdentitySchema.extend({
  status: z.enum(["active", "inactive"]).default("active"),
});

export interface ProjectCreateWorkflowInput extends Omit<IamRunScriptContext, "projectId"> {
  readonly identity: Readonly<z.output<typeof projectCreateSchema>>;
}

export interface ProjectCreateParams {
  readonly context: IamRunScriptContext;
  readonly identity: ProjectCreateWorkflowInput["identity"];
  readonly access: MutationPermission;
}

export type ProjectProvisioningParams = Pick<IamRunScriptContext, "organizationId" | "projectId">;

export interface ProjectCreateResult {
  readonly projectId: string | null;
  readonly applied: boolean;
  readonly userErrors: readonly UserError[];
}
