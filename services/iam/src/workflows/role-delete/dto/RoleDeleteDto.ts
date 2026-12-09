import type { UserError } from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../../../kernel/types.js";

export interface RoleDeleteWorkflowInput {
  readonly organizationId: string;
  readonly roleId: string;
  readonly context: IamRunScriptContext;
}

export interface RoleDeleteResult {
  readonly deletedRoleId: string | null;
  readonly deletedRoleName?: string;
  readonly affectedUserIds?: readonly string[];
  readonly userErrors: readonly UserError[];
}
