import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { AuthorizationError, ValidationError, ZodSchema } from "@zaytra/service-runtime";
import { z } from "zod";
import { BaseScript } from "../../../kernel/BaseScript.js";
import { LocaleCodeEnum } from "../../../repositories/models/index.js";
import { timezoneSchema } from "../../../scripts/shared/timezoneSchema.js";
import { projectNameSchema } from "../../../scripts/project/dto/ProjectCreateDto.js";
import type { ProjectCreateStepResult, ProjectCreateWorkflowInput } from "../dto/index.js";

const schema = z.object({
  projectId: z.string().uuid(),
  organizationId: z.string().uuid(),
  name: projectNameSchema,
  displayName: z.string().min(1).max(255),
  locales: z.array(z.nativeEnum(LocaleCodeEnum)).min(1),
  status: z.enum(["active", "inactive"]).optional(),
  timezone: timezoneSchema.optional(),
  email: z.string().email().optional(),
});

export class ProjectCreateScript extends BaseScript<
  ProjectCreateWorkflowInput & { readonly projectId: string },
  ProjectCreateStepResult
> {
  @ZodSchema(schema)
  protected async execute(
    input: ProjectCreateWorkflowInput & { readonly projectId: string },
  ): Promise<ProjectCreateStepResult> {
    await this.repository.project.create({
      id: input.projectId,
      organizationId: input.organizationId,
      name: input.name,
      displayName: input.displayName,
      locales: [...input.locales],
      status: input.status,
      timezone: input.timezone,
      email: input.email,
    });
    return {
      projectId: input.projectId,
      userErrors: [],
      auditOperation: {
        position: 0,
        type: "projectCreate",
        action: "CREATE",
        target: { type: GlobalIdEntity.Project, id: input.projectId },
        changes: [
          { path: "name", kind: "SET", after: visible(input.name) },
          { path: "displayName", kind: "SET", after: { state: "OMITTED" } },
          { path: "locales", kind: "SET", after: visible(input.locales) },
          { path: "status", kind: "SET", after: visible(input.status ?? "active") },
          { path: "timezone", kind: "SET", after: visible(input.timezone ?? "UTC") },
          ...(input.email !== undefined
            ? [
                {
                  path: "email",
                  kind: "SET" as const,
                  after: { state: "OMITTED" as const },
                },
              ]
            : []),
        ],
      },
    };
  }

  protected handleError(error: unknown): ProjectCreateStepResult {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      return { projectId: null, userErrors: error.errors, auditOperation: null };
    }
    // Constraint and infrastructure errors must abort the transactional step
    // so the domain write and DBOS checkpoint cannot diverge.
    throw error;
  }
}

function visible(value: unknown) {
  return { state: "VISIBLE" as const, value };
}
