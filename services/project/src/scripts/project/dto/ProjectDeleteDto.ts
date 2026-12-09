import type { UserError } from "@zaytra/service-runtime";

export interface ProjectDeleteParams {
  id: string;
  organizationId: string;
}

export interface ProjectDeleteResult {
  deletedProjectId?: string;
  userErrors: UserError[];
}
