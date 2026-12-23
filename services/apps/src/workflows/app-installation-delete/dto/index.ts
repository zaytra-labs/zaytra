import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { AppsWorkflowContext } from "../../AppsWorkflowKernel.js";

export interface AppInstallationDeleteUserError {
  readonly message: string;
  readonly field?: readonly string[] | null;
  readonly code: string;
}

export interface AppInstallationDeleteWorkflowInput {
  readonly appInstallationId: string;
  readonly context: AppsWorkflowContext;
}

export interface AppInstallationDeleteWorkflowResult {
  readonly deletedAppInstallationId: string | null;
  readonly operation: { readonly id: string } | null;
  readonly userErrors: readonly AppInstallationDeleteUserError[];
}

export interface AppInstallationDeleteScriptResult {
  readonly operationId: string | null;
  readonly userErrors: readonly AppInstallationDeleteUserError[];
}

export interface AppInstallationDeletePrevalidationResult {
  readonly valid: boolean;
  readonly targetVersion: string | null;
  readonly userErrors: readonly AppInstallationDeleteUserError[];
}

export interface AppInstallationDeleteScriptInput extends AppInstallationDeleteWorkflowInput {
  readonly idempotencyKey: string;
  readonly targetVersion: string;
}

export interface AppInstallationDeleteAuditOperation {
  readonly position: 0;
  readonly type: "appInstallationDelete";
  readonly action: "DELETE";
  readonly target: { readonly type: GlobalIdEntity.AppInstallation; readonly id: string };
  readonly changes: readonly {
    readonly path: string;
    readonly kind: "SET" | "REMOVE";
    readonly before?: { readonly state: "VISIBLE"; readonly value: string };
    readonly after?: { readonly state: "VISIBLE"; readonly value: string };
  }[];
}

export interface AppInstallationDeleteLifecycleResult {
  readonly installationId: string;
  readonly status: string;
  readonly application?: import("@zaytra/event-contracts").CommandApplicationFact;
  readonly deleteAuditOperation?: AppInstallationDeleteAuditOperation;
}
