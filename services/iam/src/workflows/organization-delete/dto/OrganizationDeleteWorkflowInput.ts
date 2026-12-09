import type { IamRunScriptContext } from "../../../kernel/types.js";
import type { OrganizationDeleteParams } from "./OrganizationDeleteDto.js";

export interface OrganizationDeleteWorkflowInput extends OrganizationDeleteParams {
  readonly context: IamRunScriptContext;
}
