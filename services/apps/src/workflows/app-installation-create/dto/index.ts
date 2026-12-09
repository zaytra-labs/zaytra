import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { DurableWorkflowContext } from "@zaytra/service-runtime";

export interface AppInstallationUserError {
  readonly message: string;
  readonly field?: readonly string[] | null;
  readonly code: string;
}

export interface AppInstallationCreateWorkflowInput {
  readonly appCode: string;
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly grantedScopes?: readonly string[];
  /** Platform secrets staged by the Admin ingress; the input never carries their values. */
  readonly secrets?: readonly AppInstallationCreateSecret[];
  readonly context: DurableWorkflowContext;
}

export interface AppInstallationCreateSecret {
  readonly name: string;
  readonly secretHandle: string;
  readonly fingerprint: string;
  readonly ingressActorId: string;
}

export interface AppInstallationCreateWorkflowResult {
  readonly appInstallation: { readonly id: string } | null;
  readonly operation: { readonly id: string } | null;
  readonly userErrors: readonly AppInstallationUserError[];
}

export interface AppInstallationCreateScriptResult {
  readonly installationId: string | null;
  readonly operationId: string | null;
  readonly auditOperation: AppInstallationCreateAuditOperation | null;
  readonly userErrors: readonly AppInstallationUserError[];
}

export interface AppInstallationCreateAuditOperation {
  readonly position: 0;
  readonly type: "appInstallationCreate";
  readonly action: "CREATE";
  readonly target: { readonly type: GlobalIdEntity.AppInstallation; readonly id: string };
  readonly changes: readonly {
    readonly path: string;
    readonly kind: "SET" | "ADD";
    readonly after?: { readonly state: "VISIBLE"; readonly value: string };
  }[];
}
