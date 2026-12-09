import { BaseScript } from "../../kernel/BaseScript.js";
import type {
  GetCurrentProjectParams,
  GetCurrentProjectResult,
} from "./dto/GetCurrentProjectDto.js";

export class GetCurrentProjectScript extends BaseScript<
  GetCurrentProjectParams,
  GetCurrentProjectResult
> {
  static readonly readOnly = true;
  protected async execute(params: GetCurrentProjectParams): Promise<GetCurrentProjectResult> {
    const { name } = params;

    // 1. Find project by name (includes active locales)
    const project = await this.repository.project.findByName(name);

    if (!project) {
      return {
        project: null,
        userErrors: [
          {
            code: "PROJECT_NOT_FOUND",
            message: `Project with name "${name}" not found`,
            field: ["name"],
          },
        ],
      };
    }

    return {
      project,
      userErrors: [],
    };
  }

  protected handleError(_error: unknown): GetCurrentProjectResult {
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
