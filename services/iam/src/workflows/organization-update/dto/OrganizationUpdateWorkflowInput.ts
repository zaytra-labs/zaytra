import type { IamRunScriptContext } from "../../../kernel/types.js";
import type { OrganizationUpdateParams } from "./OrganizationUpdateDto.js";

export interface OrganizationUpdateWorkflowInput extends OrganizationUpdateParams {
  readonly nextLogoId?: string | null;
  readonly context: IamRunScriptContext;
}
