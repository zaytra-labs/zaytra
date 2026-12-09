import type { UserError } from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../../../kernel/types.js";

export interface RoleCreateWorkflowInput {
  readonly organizationId: string;
  readonly domain: string;
  readonly name: string;
  readonly displayName: string;
  readonly description?: string;
  readonly permissions: readonly {
    readonly resource: string;
    readonly action: "read" | "write" | "admin";
  }[];
  readonly context: IamRunScriptContext;
}

export interface RoleCreateResult {
  readonly role: {
    readonly id: string;
    readonly organizationId: string;
    readonly domain: string;
    readonly name: string;
  } | null;
  readonly userErrors: readonly UserError[];
}
