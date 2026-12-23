import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { AppsWorkflowContext } from "../../AppsWorkflowKernel.js";

export interface AppInstallationUpdateUserError {
  readonly message: string;
  readonly field?: readonly string[] | null;
  readonly code: string;
}

export type AppInstallationUpdateOperation =
  | {
      /**
       * RECEIVER_TOKEN_ROTATE is the planned rotation that honours leases; RECEIVER_TOKEN_REVOKE is
       * the emergency revocation that ends them and has capability owners reconcile the
       * installation.
       */
      readonly type: "RECEIVER_TOKEN_ROTATE" | "RECEIVER_TOKEN_REVOKE";
      readonly fieldPath: readonly string[];
    }
  | {
      readonly type: "CONFIGURATION_UPDATE";
      readonly configuration: Readonly<Record<string, unknown>>;
      readonly fieldPath: readonly string[];
    }
  | {
      readonly type: "VERSION_UPGRADE" | "STATUS_SUSPEND" | "STATUS_RESUME";
      readonly fieldPath: readonly string[];
    }
  | {
      readonly type: "SCOPES_REPLACE";
      readonly grantedScopes: readonly string[];
      readonly fieldPath: readonly string[];
    }
  | {
      /**
       * Applies a platform-managed secret staged by the authorized Admin ingress. The durable
       * input carries only the handle and a keyed fingerprint, never the value.
       */
      readonly type: "SECRET_SET";
      readonly name: string;
      readonly secretHandle: string;
      readonly fingerprint: string;
      /** Actor the ingress bound the ciphertext to. */
      readonly ingressActorId: string;
      readonly fieldPath: readonly string[];
    }
  | {
      readonly type: "CAPABILITY_ASSIGN";
      readonly capability: string;
      readonly target: {
        readonly aggregate: string;
        readonly aggregateId: string;
        readonly domain: string;
      };
      readonly precedence: number;
      readonly fieldPath: readonly string[];
    }
  | {
      readonly type: "CAPABILITY_UNASSIGN";
      readonly capability: string;
      readonly target: {
        readonly aggregate: string;
        readonly aggregateId: string;
        readonly domain: string;
      };
      readonly fieldPath: readonly string[];
    };

export interface AppInstallationUpdateWorkflowInput {
  readonly appInstallationId: string;
  readonly operations: readonly AppInstallationUpdateOperation[];
  readonly context: AppsWorkflowContext;
}

export interface AppInstallationOperationResult {
  readonly type: AppInstallationUpdateOperation["type"];
  readonly applied: boolean;
  readonly entityId?: string;
  readonly assignmentIds?: readonly string[];
  readonly removed?: number;
  readonly errors: readonly AppInstallationUpdateUserError[];
}

export interface AppInstallationUpdateWorkflowResult {
  readonly appInstallation: { readonly id: string } | null;
  readonly operation: { readonly id: string } | null;
  readonly operationResults: readonly AppInstallationOperationResult[];
  readonly userErrors: readonly AppInstallationUpdateUserError[];
}

export interface AppInstallationAuditOperation {
  readonly position: number;
  readonly type: AppInstallationUpdateOperation["type"];
  readonly action: "UPDATE";
  readonly target: { readonly type: GlobalIdEntity.AppInstallation; readonly id: string };
  readonly changes: readonly {
    readonly path: string;
    readonly kind: "SET" | "ADD" | "REMOVE";
  }[];
}

export interface AppInstallationUpdateChanges {
  applications?: import("@zaytra/event-contracts").CommandApplicationFact[];
  readonly operations: AppInstallationAuditOperation[];
  readonly lifecycleOperationId?: string;
  readonly lifecycleOperationType?: "UPDATE" | "SUSPEND" | "RESUME";
}
