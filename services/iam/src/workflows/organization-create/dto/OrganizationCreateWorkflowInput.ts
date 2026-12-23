import type { IamRequestContext } from "../../../kernel/types.js";
import type { OrganizationCreateParams } from "./OrganizationCreateDto.js";

export interface OrganizationCreateWorkflowInput extends OrganizationCreateParams {
  readonly context: IamRequestContext;
}
