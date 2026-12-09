import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { LocaleCode, ProjectStatus } from "../../../repositories/models/index.js";
import type { UserError } from "@zaytra/service-runtime";

export interface ProjectCreateWorkflowInput {
  readonly name: string;
  readonly displayName: string;
  readonly locales: readonly LocaleCode[];
  readonly status?: ProjectStatus;
  readonly timezone?: string;
  readonly email?: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly context: {
    readonly organizationId: string;
    readonly projectId: string;
    readonly locale: string;
    readonly requestId: string;
    readonly userId: string;
  };
}

export interface ProjectCreateAuditChange {
  readonly path: string;
  readonly kind: "SET";
  readonly after:
    { readonly state: "VISIBLE"; readonly value: unknown } | { readonly state: "OMITTED" };
}

export interface ProjectCreateAuditOperation {
  readonly position: 0;
  readonly type: "projectCreate";
  readonly action: "CREATE";
  readonly target: { readonly type: GlobalIdEntity.Project; readonly id: string };
  readonly changes: readonly ProjectCreateAuditChange[];
}

export interface ProjectCreateWorkflowOutput {
  readonly projectId: string | null;
  readonly organizationId: string;
  readonly userErrors: readonly UserError[];
}

export interface ProjectCreateCompensateInput {
  readonly projectId: string;
  readonly organizationId: string;
}

export type ProjectCreateReadQuery =
  | { readonly type: "nameAvailable"; readonly name: string }
  | { readonly type: "projectExists"; readonly projectId: string; readonly organizationId: string };

export type ProjectCreateReadResult =
  | { readonly type: "nameAvailable"; readonly available: boolean }
  | { readonly type: "projectExists"; readonly exists: boolean };

export interface ProjectCreateStepResult {
  readonly projectId: string | null;
  readonly userErrors: readonly UserError[];
  readonly auditOperation: ProjectCreateAuditOperation | null;
}
