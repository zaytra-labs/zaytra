import { BaseScript } from "../../kernel/BaseScript.js";
import type { ProjectPayload } from "./dto/shared.js";

export interface GetProjectByIdParams {
  id: string;
  organizationId?: string;
}

export type GetProjectByIdResult = ProjectPayload;

export class GetProjectByIdScript extends BaseScript<GetProjectByIdParams, GetProjectByIdResult> {
  static readonly readOnly = true;
  protected async execute(params: GetProjectByIdParams): Promise<GetProjectByIdResult> {
    const { id, organizationId } = params;

    const project = await this.repository.project.findById(id, organizationId);

    if (!project) {
      return {
        project: null,
        userErrors: [
          {
            code: "PROJECT_NOT_FOUND",
            message: `Project with id "${id}" not found`,
            field: null,
          },
        ],
      };
    }

    return {
      project,
      userErrors: [],
    };
  }

  protected handleError(_error: unknown): GetProjectByIdResult {
    return {
      project: null,
      userErrors: [
        {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred",
          field: null,
        },
      ],
    };
  }
}
