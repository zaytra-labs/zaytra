import type { UserError } from "../../../kernel/BaseScript.js";

export interface CdnConfigurationDeleteWorkflowInput {
  readonly cdnConfigurationId: string;
  readonly context: {
    readonly projectId: string;
    readonly organizationId: string;
    readonly userId?: string;
    readonly requestId?: string;
    readonly locale?: string;
  };
}

export interface CdnConfigurationDeleteWorkflowResult {
  readonly deletedConfigurationId: string | null;
  readonly userErrors: readonly UserError[];
}
