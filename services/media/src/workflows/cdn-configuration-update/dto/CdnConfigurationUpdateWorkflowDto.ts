import type { UserError } from "../../../kernel/BaseScript.js";
import type { CdnRoutingRule } from "../../../repositories/models/index.js";

export interface CdnConfigurationWorkflowContext {
  readonly projectId: string;
  readonly organizationId: string;
  readonly userId?: string;
  readonly requestId: string;
  readonly locale: string;
}

export type CdnConfigurationUpdateOperation =
  | {
      readonly type: "fields";
      readonly params: Record<string, unknown>;
      readonly meta: { readonly fieldPrefix: readonly string[] };
    }
  | {
      readonly type: "lifecycle";
      readonly action: "setDefault";
      readonly meta: { readonly fieldPrefix: readonly string[] };
    }
  | {
      readonly type: "routingRuleCreate" | "routingRuleUpdate" | "routingRuleDelete";
      readonly routingRuleId?: string;
      readonly params: Record<string, unknown>;
      readonly meta: { readonly fieldPrefix: readonly string[] };
    };

export interface CdnConfigurationOperationResult {
  readonly type: "fields" | "lifecycle" | "routingRule";
  readonly applied: boolean;
  readonly entityId?: string;
  readonly routingRule?: CdnRoutingRule | null;
  readonly errors: readonly UserError[];
}

export interface CdnConfigurationUpdateWorkflowInput {
  readonly cdnConfigurationId: string;
  readonly operations: readonly CdnConfigurationUpdateOperation[];
  readonly context: CdnConfigurationWorkflowContext;
}

export interface CdnConfigurationUpdateWorkflowResult {
  readonly configuration: { readonly id: string } | null;
  readonly operationResults: readonly CdnConfigurationOperationResult[];
  readonly userErrors: readonly UserError[];
}

export interface CdnConfigurationChanges {
  changed: boolean;
  changedOperationTypes: string[];
  applications?: import("@zaytra/event-contracts").CommandApplicationFact[];
  auditOperations: Array<{
    readonly position: number;
    readonly type: string;
    readonly action: "CREATE" | "UPDATE" | "DELETE" | "MOVE" | "LINK" | "UNLINK";
    readonly target?: { readonly type: string; readonly id: string };
    readonly changes: readonly {
      readonly path: string;
      readonly kind: "SET" | "ADD" | "REMOVE" | "MOVE";
    }[];
  }>;
}
