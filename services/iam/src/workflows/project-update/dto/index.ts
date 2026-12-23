import type { UserError } from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../../../kernel/types.js";
import type { MutationPermission } from "../../mutationAuthorization.js";
import type { AggregateMutationAuditChange } from "@zaytra/event-contracts";
import type { z } from "zod";
import type { projectIdentitySchema } from "../../../services/project/projectIdentity.js";

export interface ProjectUpdateWorkflowInput extends IamRunScriptContext {
  readonly identity: Readonly<z.output<typeof projectIdentitySchema>>;
}

export interface ProjectUpdateParams {
  readonly context: IamRunScriptContext;
  readonly identity: ProjectUpdateWorkflowInput["identity"];
  readonly access: MutationPermission;
}

export const identityPath = ["operations", "identity"] as const;

export interface ProjectUpdateResult {
  readonly projectId: string | null;
  readonly applied: boolean;
  readonly userErrors: readonly UserError[];
}

export interface ProjectUpdateStepResult {
  readonly result: ProjectUpdateResult;
  readonly changes: readonly AggregateMutationAuditChange[];
}
