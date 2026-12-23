import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { AppLifecycleOperationType } from "@zaytra/app-sdk";
import type { AppsWorkflowContext } from "../../AppsWorkflowKernel.js";
import type { PreparedAppWorkflowInvocation } from "../../../runtime/AppsRuntimeRouter.js";

export interface AppInstallationLifecycleWorkflowInput {
  readonly installationId: string;
  readonly operationId: string;
  readonly organizationId: string;
  readonly projectId: string;
  readonly operationType: AppLifecycleOperationType;
  readonly context: AppsWorkflowContext;
}

export interface AppInstallationLifecycleWorkflowResult {
  readonly installationId: string;
  readonly status: string;
  readonly application?: import("@zaytra/event-contracts").CommandApplicationFact;
  readonly deleteAuditOperation?: AppInstallationLifecycleDeleteAuditOperation;
}

export interface AppInstallationLifecycleDeleteAuditOperation {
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

export type PreparedAppLifecycleInvocation =
  | { readonly kind: "NONE" }
  | { readonly kind: "WORKFLOW"; readonly invocation: PreparedAppWorkflowInvocation }
  | {
      readonly kind: "ACTION";
      readonly appCode: string;
      readonly action: string;
      readonly input: { readonly installationId: string };
      readonly contextRef: {
        readonly installationId: string;
        readonly operationId: string;
        readonly correlationId?: string;
      };
    };

export type AppInstallationLifecycleStateCommand =
  | {
      readonly action: "MARK_RUNNING" | "COMPLETE";
      readonly operationId: string;
      readonly installationId: string;
      readonly projectId: string;
    }
  | {
      readonly action: "FAIL";
      readonly operationId: string;
      readonly installationId: string;
      readonly projectId: string;
      readonly error: { readonly name: string; readonly message: string };
    };

export type AppInstallationLifecycleStateResult =
  | { readonly action: "MARK_RUNNING" | "FAIL" }
  | {
      readonly action: "COMPLETE";
      readonly installationId: string;
      readonly status: string;
      readonly application?: import("@zaytra/event-contracts").CommandApplicationFact;
      readonly deleteAuditOperation?: AppInstallationLifecycleDeleteAuditOperation;
    };
