import type { UserError } from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../../../kernel/types.js";

export type RoleUpdateOperation =
  | {
      readonly type: "fields";
      readonly displayName?: string;
      readonly description?: string;
      readonly meta: { readonly fieldPrefix: readonly string[] };
    }
  | {
      readonly type: "permissions";
      readonly permissions: readonly {
        readonly resource: string;
        readonly action: "read" | "write" | "admin";
      }[];
      readonly meta: { readonly fieldPrefix: readonly string[] };
    };

export interface RoleUpdateWorkflowInput {
  readonly organizationId: string;
  readonly roleId: string;
  readonly operations: readonly RoleUpdateOperation[];
  readonly context: IamRunScriptContext;
}

export interface RoleUpdateOperationResult {
  readonly type: RoleUpdateOperation["type"];
  readonly applied: boolean;
  readonly entityId?: string;
  readonly errors: readonly UserError[];
}

export interface RoleUpdateWorkflowResult {
  readonly role: {
    readonly organizationId: string;
    readonly domain: string;
    readonly name: string;
  } | null;
  readonly operationResults: readonly RoleUpdateOperationResult[];
  readonly userErrors: readonly UserError[];
}

export interface RoleUpdateChanges {
  readonly roleName?: string;
  readonly roleDomain?: string;
  readonly operations: readonly {
    readonly position: number;
    readonly type: RoleUpdateOperation["type"];
    readonly action: "UPDATE";
    readonly changes: readonly { readonly path: string; readonly kind: "SET" }[];
  }[];
}

export interface RoleUpdateScriptInput {
  readonly organizationId: string;
  readonly roleId: string;
  readonly operations: readonly RoleUpdateOperation[];
}

export interface RoleUpdateScriptResult {
  readonly role: {
    readonly organizationId: string;
    readonly domain: string;
    readonly name: string;
  } | null;
  readonly results: readonly RoleUpdateOperationResult[];
  readonly changes: RoleUpdateChanges;
}
