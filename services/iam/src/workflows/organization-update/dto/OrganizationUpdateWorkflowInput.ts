import type { IamOrganizationScriptContext } from "../../../kernel/types.js";
import type { OrganizationUpdateParams } from "./OrganizationUpdateDto.js";

export interface OrganizationUpdateWorkflowInput extends OrganizationUpdateParams {
  readonly context: IamOrganizationScriptContext;
}
