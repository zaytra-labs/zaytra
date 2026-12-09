import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { DurableStepResult, UserError } from "@zaytra/service-runtime";
import type { LocaleCode } from "../../../repositories/models/index.js";
import type { Project } from "../../../repositories/index.js";
import type {
  ProjectAddressUpdateParams,
  ProjectBrandUpdateParams,
  ProjectContactDetailsUpdateParams,
  ProjectDefaultsUpdateParams,
} from "./ProjectSettingsUpdateDto.js";

type OperationParams<T> = Omit<T, "projectId" | "organizationId">;

export interface ProjectUpdateOperationMeta {
  readonly fieldPrefix: readonly string[];
}

export type ProjectUpdateOperation =
  | {
      readonly type: "contactDetailsUpdate";
      readonly params: OperationParams<ProjectContactDetailsUpdateParams>;
      readonly meta: ProjectUpdateOperationMeta;
    }
  | {
      readonly type: "addressUpdate";
      readonly params: OperationParams<ProjectAddressUpdateParams>;
      readonly meta: ProjectUpdateOperationMeta;
    }
  | {
      readonly type: "brandUpdate";
      readonly params: OperationParams<ProjectBrandUpdateParams>;
      readonly meta: ProjectUpdateOperationMeta;
    }
  | {
      readonly type: "defaultsUpdate";
      readonly params: OperationParams<ProjectDefaultsUpdateParams>;
      readonly meta: ProjectUpdateOperationMeta;
    }
  | {
      readonly type: "localeCreate";
      readonly params: { readonly code: LocaleCode; readonly isActive: boolean };
      readonly meta: ProjectUpdateOperationMeta;
    }
  | {
      readonly type: "localeDelete";
      readonly params: { readonly code: LocaleCode };
      readonly meta: ProjectUpdateOperationMeta;
    }
  | {
      readonly type: "localeSetDefault";
      readonly params: { readonly code: LocaleCode };
      readonly meta: ProjectUpdateOperationMeta;
    }
  | {
      readonly type: "localeSetActive";
      readonly params: { readonly code: LocaleCode; readonly isActive: boolean };
      readonly meta: ProjectUpdateOperationMeta;
    };

export interface ProjectUpdateWorkflowInput {
  readonly projectId: string;
  readonly operations: readonly ProjectUpdateOperation[];
  readonly context: {
    readonly organizationId: string;
    readonly projectId: string;
    readonly locale: string;
    readonly requestId: string;
    readonly userId?: string;
  };
}

export interface ProjectUpdateOperationResult {
  readonly type: ProjectUpdateOperation["type"];
  readonly applied: boolean;
  readonly errors: readonly UserError[];
}

export interface ProjectUpdateWorkflowOutput {
  readonly projectId: string | null;
  readonly operationResults: readonly ProjectUpdateOperationResult[];
  readonly userErrors: readonly UserError[];
}

export type ProjectUpdateStepResult = DurableStepResult<
  ProjectUpdateOperationResult,
  ProjectChanges
>;

export interface ProjectLocaleUpdateInput {
  readonly projectId: string;
  readonly organizationId: string;
  readonly operation: Extract<
    ProjectUpdateOperation,
    {
      readonly type: "localeCreate" | "localeDelete" | "localeSetDefault" | "localeSetActive";
    }
  >;
}

export interface ProjectUpdateReadInput {
  readonly projectId: string;
  readonly organizationId: string;
}

export interface ProjectUpdateSlugReadInput {
  readonly slug: string;
}

export type SanitizedProjectAuditValue =
  { readonly state: "VISIBLE"; readonly value: unknown } | { readonly state: "OMITTED" };

export interface ProjectUpdateAuditChange {
  readonly path: string;
  readonly kind: "SET" | "ADD" | "REMOVE";
  readonly before?: SanitizedProjectAuditValue;
  readonly after?: SanitizedProjectAuditValue;
}

export interface ProjectUpdateAuditOperation {
  readonly position: number;
  readonly type: ProjectUpdateOperation["type"];
  readonly action: "CREATE" | "UPDATE" | "DELETE";
  readonly target: {
    readonly type: GlobalIdEntity.Project | GlobalIdEntity.ProjectLocale;
    readonly id: string;
  };
  readonly changes: readonly ProjectUpdateAuditChange[];
}

export interface ProjectChanges {
  readonly operations: ProjectUpdateAuditOperation[];
}

export interface ProjectSemanticSnapshot {
  readonly project: Pick<Project, "name" | "displayName" | "email" | "timezone" | "defaultLocale">;
  readonly phones: readonly string[];
  readonly address: Readonly<Record<string, unknown>> | null;
  readonly brand: Readonly<Record<string, unknown>> | null;
  readonly socialLinks: readonly Readonly<Record<string, unknown>>[];
  readonly locales: readonly { readonly code: LocaleCode; readonly isActive: boolean }[];
}
