import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { UserError } from "@zaytra/service-runtime";

export interface ProjectDeleteWorkflowInput {
  readonly projectId: string;
  readonly organizationId: string;
  readonly userId?: string;
  readonly context: {
    readonly organizationId: string;
    readonly projectId: string;
    readonly locale: string;
    readonly requestId: string;
    readonly userId?: string;
  };
}

export interface ProjectDeleteAuditOperation {
  readonly position: 0;
  readonly type: "projectDelete";
  readonly action: "DELETE";
  readonly target: { readonly type: GlobalIdEntity.Project; readonly id: string };
  readonly changes: readonly [
    {
      readonly path: "project";
      readonly kind: "REMOVE";
      readonly before: { readonly state: "OMITTED" };
    },
  ];
}

export interface ProjectDeleteWorkflowOutput {
  readonly deletedProjectId: string | null;
  readonly userErrors: readonly UserError[];
}

export interface ProjectDeleteReadInput {
  readonly projectId: string;
  readonly organizationId: string;
}

export interface ProjectDeleteScriptInput {
  readonly projectId: string;
  readonly organizationId: string;
}

export interface ProjectDeleteStepResult {
  readonly deletedProjectId: string | null;
  readonly auditOperation: ProjectDeleteAuditOperation | null;
}
