import type { UserError } from "../../../kernel/BaseScript.js";
import type { CdnConfigurationInput } from "../../../repositories/CdnConfigurationRepository.js";

export interface CdnConfigurationCreateWorkflowInput {
  readonly params: CdnConfigurationInput;
  readonly context: {
    readonly projectId: string;
    readonly organizationId: string;
    readonly userId?: string;
    readonly requestId?: string;
    readonly locale?: string;
  };
}

export interface CdnConfigurationCreateWorkflowResult {
  readonly configuration: { readonly id: string } | null;
  readonly userErrors: readonly UserError[];
}
