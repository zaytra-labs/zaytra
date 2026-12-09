import { ZodResolver } from "@zaytra/graphql-resolver";
import { AuthorizationError, type UserError } from "@zaytra/service-runtime";
import { authorizeAdminContext } from "@zaytra/request-context";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
  type GlobalIdType,
} from "@zaytra/graphql-global-id";
import { BaseResolver } from "./BaseResolver.js";
import type {
  ProjectCreateWorkflowInput,
  ProjectCreateWorkflowOutput,
  ProjectDeleteWorkflowInput,
  ProjectDeleteWorkflowOutput,
  ProjectUpdateOperation,
  ProjectUpdateWorkflowInput,
  ProjectUpdateWorkflowOutput,
} from "../../workflows/index.js";
import type { ProjectStatus } from "@src/repositories/models/index.js";
import type {
  ProjectCreateInput,
  ProjectUpdateInput,
  ProjectMutationProjectDeleteArgs,
  ProjectMutationProjectUpdateArgs,
} from "../../api/graphql-admin/generated/types.js";
import { ProjectLocaleOperationAction as ApiProjectLocaleOperationAction } from "../../api/graphql-admin/generated/types.js";
import { ProjectCreateInputSchema } from "../../api/graphql-admin/generated/schemas.js";
import { GetProjectByIdScript } from "../../scripts/project/GetProjectByIdScript.js";

interface ProjectUpdateMappedEntry {
  type: ProjectUpdateOperation["type"];
  operation?: ProjectUpdateOperation;
  errors: UserError[];
}

interface ProjectUpdateMappingResult {
  operations: ProjectUpdateOperation[];
  entries: ProjectUpdateMappedEntry[];
  errors: UserError[];
}

function mapProjectUpdateInput(input?: ProjectUpdateInput | null): ProjectUpdateMappingResult {
  const entries: ProjectUpdateMappedEntry[] = [];
  const operations: ProjectUpdateOperation[] = [];
  const errors: UserError[] = [];

  const add = (
    type: ProjectUpdateOperation["type"],
    operation: ProjectUpdateOperation | undefined,
    operationErrors: UserError[] = [],
  ) => {
    entries.push({ type, operation, errors: operationErrors });
    if (operation) {
      operations.push(operation);
    }
    errors.push(...operationErrors);
  };

  if (input?.contactDetails) {
    add("contactDetailsUpdate", {
      type: "contactDetailsUpdate",
      params: {
        name: input.contactDetails.name,
        slug: input.contactDetails.slug,
        email: input.contactDetails.email ?? null,
        phoneNumbers: input.contactDetails.phoneNumbers,
      },
      meta: { fieldPrefix: ["operations", "contactDetails"] },
    });
  }

  if (input?.address) {
    add("addressUpdate", {
      type: "addressUpdate",
      params: {
        companyName: input.address.companyName ?? null,
        countryCode: input.address.countryCode,
        addressLine1: input.address.addressLine1 ?? null,
        addressLine2: input.address.addressLine2 ?? null,
        city: input.address.city ?? null,
        administrativeArea: input.address.administrativeArea ?? null,
        postalCode: input.address.postalCode ?? null,
      },
      meta: { fieldPrefix: ["operations", "address"] },
    });
  }

  if (input?.brand) {
    const brandErrors: UserError[] = [];
    const defaultLogoMediaId = decodeOptionalFileId(
      input.brand.defaultLogoId,
      ["operations", "brand", "defaultLogoId"],
      brandErrors,
    );
    const squareLogoMediaId = decodeOptionalFileId(
      input.brand.squareLogoId,
      ["operations", "brand", "squareLogoId"],
      brandErrors,
    );
    const coverImageMediaId = decodeOptionalFileId(
      input.brand.coverImageId,
      ["operations", "brand", "coverImageId"],
      brandErrors,
    );
    const operation =
      brandErrors.length === 0
        ? ({
            type: "brandUpdate",
            params: {
              defaultLogoMediaId,
              squareLogoMediaId,
              coverImageMediaId,
              primaryColor: input.brand.primaryColor,
              secondaryColor: input.brand.secondaryColor,
              slogan: input.brand.slogan ?? null,
              shortDescription: input.brand.shortDescription ?? null,
              socialLinks: input.brand.socialLinks.map(({ platform, url }) => ({
                platform,
                url,
              })),
            },
            meta: { fieldPrefix: ["operations", "brand"] },
          } satisfies ProjectUpdateOperation)
        : undefined;
    add("brandUpdate", operation, brandErrors);
  }

  if (input?.defaults) {
    add("defaultsUpdate", {
      type: "defaultsUpdate",
      params: {
        timezone: input.defaults.timezone,
      },
      meta: { fieldPrefix: ["operations", "defaults"] },
    });
  }

  if (input?.locales && input.locales.length === 0) {
    errors.push({
      message: "At least one locale operation is required when locales is provided",
      code: "REQUIRED",
      field: ["operations", "locales"],
    });
  }

  input?.locales?.forEach((locale, index) => {
    const meta = { fieldPrefix: ["operations", "locales", String(index)] };
    switch (locale.action) {
      case ApiProjectLocaleOperationAction.Create:
        if (locale.isActive === null || locale.isActive === undefined) {
          add("localeCreate", undefined, [
            {
              message: "isActive is required for CREATE",
              code: "REQUIRED",
              field: [...meta.fieldPrefix, "isActive"],
            },
          ]);
        } else {
          add("localeCreate", {
            type: "localeCreate",
            params: { code: locale.code, isActive: locale.isActive },
            meta,
          });
        }
        break;
      case ApiProjectLocaleOperationAction.Delete:
        add("localeDelete", {
          type: "localeDelete",
          params: { code: locale.code },
          meta,
        });
        break;
      case ApiProjectLocaleOperationAction.SetActive:
        if (locale.isActive === null || locale.isActive === undefined) {
          add("localeSetActive", undefined, [
            {
              message: "isActive is required for SET_ACTIVE",
              code: "REQUIRED",
              field: [...meta.fieldPrefix, "isActive"],
            },
          ]);
        } else {
          add("localeSetActive", {
            type: "localeSetActive",
            params: { code: locale.code, isActive: locale.isActive },
            meta,
          });
        }
        break;
      case ApiProjectLocaleOperationAction.SetDefault:
        add("localeSetDefault", {
          type: "localeSetDefault",
          params: { code: locale.code },
          meta,
        });
        break;
    }
  });

  return { operations, entries, errors };
}

function safeDecodeGlobalId(value: string, expectedType: GlobalIdType): string | null {
  try {
    return decodeGlobalIdByType(value, expectedType);
  } catch {
    return null;
  }
}

function decodeOptionalFileId(
  value: string | null | undefined,
  field: string[],
  errors: UserError[],
): string | null {
  if (!value) {
    return null;
  }
  const decoded = safeDecodeGlobalId(value, GlobalIdEntity.File);
  if (!decoded) {
    errors.push(invalidIdError(field));
  }
  return decoded;
}

function invalidIdError(field: string[]): UserError {
  return { message: "Invalid ID format", field, code: "INVALID_ID" };
}

function toGraphqlOperationType(type: ProjectUpdateOperation["type"]): string {
  switch (type) {
    case "contactDetailsUpdate":
      return "CONTACT_DETAILS_UPDATE";
    case "addressUpdate":
      return "ADDRESS_UPDATE";
    case "brandUpdate":
      return "BRAND_UPDATE";
    case "defaultsUpdate":
      return "DEFAULTS_UPDATE";
    case "localeCreate":
    case "localeDelete":
    case "localeSetDefault":
    case "localeSetActive":
      return "LOCALE";
  }
}

/**
 * ProjectMutation namespace resolver.
 * Handles all project-related mutations.
 */
export class ProjectMutationResolver extends BaseResolver<Record<string, never>> {
  // ==================== Project Mutations ====================

  @ZodResolver(ProjectCreateInputSchema())
  async projectCreate(args: { input: ProjectCreateInput }) {
    const { input } = args;
    const organizationId = decodeGlobalIdByType(input.organizationId, GlobalIdEntity.Organization);
    const userId = this.$ctx.user?.id;
    if (!userId) {
      return {
        project: null,
        userErrors: [{ message: "User must be authenticated", code: "UNAUTHORIZED", field: null }],
      };
    }
    const workflowInput: ProjectCreateWorkflowInput = {
      organizationId,
      name: input.name,
      displayName: input.displayName,
      locales: input.locales,
      status: (input.status?.toLowerCase() as ProjectStatus) ?? undefined,
      timezone: input.timezone ?? undefined,
      email: input.email ?? undefined,
      userId,
      context: {
        organizationId,
        projectId: organizationId,
        locale: input.locales[0]!,
        requestId: this.$ctx.requestId,
        userId,
      },
    };
    let result: ProjectCreateWorkflowOutput;
    try {
      result = await this.$ctx.kernel
        .getServices()
        .broker.runWorkflow<ProjectCreateWorkflowOutput, ProjectCreateWorkflowInput>(
          "project.projectCreate",
          workflowInput,
          {
            source: "time-window",
            organizationId,
            actorId: userId,
            resourceId: organizationId,
            operation: "projectCreate",
            content: {
              name: workflowInput.name,
              displayName: workflowInput.displayName,
              locales: workflowInput.locales,
              status: workflowInput.status ?? "active",
              timezone: workflowInput.timezone ?? "UTC",
              email: workflowInput.email ?? null,
            },
            requestTimestamp: this.$ctx.requestTimestamp,
            windowMs: 5_000,
          },
          { adminContext: this.$ctx.adminContext },
        );
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }
      return { project: null, userErrors: error.errors };
    }

    if (!result.projectId) {
      return {
        project: null,
        userErrors: result.userErrors,
      };
    }

    const { project } = await this.$ctx.kernel.runScript(GetProjectByIdScript, {
      id: result.projectId,
      organizationId,
    });
    if (project) {
      this.$ctx.loaders.project.clear(project.id).prime(project.id, project);
    }

    // Return payload with ProjectResolver - executor will resolve it
    return {
      project: project
        ? this.resolvers.projectFromOrganization({
            id: project.id,
            organizationId: project.organizationId,
            authorizationDomain: "org",
          })
        : null,
      userErrors: result.userErrors,
    };
  }

  async projectUpdate(args: ProjectMutationProjectUpdateArgs) {
    const projectId = safeDecodeGlobalId(args.projectId, GlobalIdEntity.Project);
    if (!projectId) {
      const error = invalidIdError(["projectId"]);
      return { project: null, operationResults: [], userErrors: [error] };
    }

    const organizationId = this.$ctx.adminContext?.organizationId;
    if (!organizationId) {
      const error = {
        message: "Organization context is required",
        field: null,
        code: "FORBIDDEN",
      };
      return { project: null, operationResults: [], userErrors: [error] };
    }

    const mapped = mapProjectUpdateInput(args.operations);
    if (mapped.errors.length > 0) {
      const operationResults = mapped.entries.map((entry) => ({
        type: toGraphqlOperationType(entry.type),
        applied: false,
        errors:
          entry.errors.length > 0
            ? entry.errors
            : [
                {
                  message: "Batch validation failed",
                  code: "BATCH_VALIDATION_FAILED",
                  field: entry.operation ? [...entry.operation.meta.fieldPrefix] : ["operations"],
                },
              ],
      }));
      return {
        project: null,
        operationResults,
        userErrors: uniqueErrors([
          ...mapped.errors,
          ...operationResults.flatMap(({ errors }) => errors),
        ]),
      };
    }
    if (mapped.operations.length === 0) {
      const error = {
        message: "At least one operation is required",
        code: "REQUIRED",
        field: ["operations"],
      };
      return { project: null, operationResults: [], userErrors: [error] };
    }

    if (
      authorizeAdminContext(this.$ctx.adminContext, {
        subject: this.$ctx.user?.id ?? "",
        organizationId,
        domain: "org",
        resource: "org.projects",
        action: "read",
      })
    ) {
      const { project } = await this.$ctx.kernel.runScript(GetProjectByIdScript, {
        id: projectId,
        organizationId,
      });
      if (!project) {
        const error = { message: "Project not found", code: "NOT_FOUND", field: ["projectId"] };
        return {
          project: null,
          operationResults: mapped.entries.map((entry) => ({
            type: toGraphqlOperationType(entry.type),
            applied: false,
            errors: [error],
          })),
          userErrors: [error],
        };
      }
    }

    const workflowInput: ProjectUpdateWorkflowInput = {
      projectId,
      operations: mapped.operations,
      context: {
        organizationId,
        projectId,
        locale: this.$ctx.locale ?? "en",
        requestId: this.$ctx.requestId,
        userId: this.$ctx.user?.id,
      },
    };
    let workflowResult;
    try {
      workflowResult = await this.$ctx.kernel
        .getServices()
        .broker.runWorkflow<ProjectUpdateWorkflowOutput, ProjectUpdateWorkflowInput>(
          "project.projectUpdate",
          workflowInput,
          {
            source: "time-window",
            organizationId,
            actorId: this.$ctx.user?.id,
            resourceId: projectId,
            operation: "projectUpdate",
            content: workflowInput.operations,
            requestTimestamp: this.$ctx.requestTimestamp,
            windowMs: 5_000,
          },
          {
            adminContext: this.$ctx.adminContext,
            queueName: "aggregate_mutations",
            enqueueOptions: { queuePartitionKey: `${projectId}:project:${projectId}` },
          },
        );
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }

      return {
        project: null,
        operationResults: mapped.entries.map((entry) => ({
          type: toGraphqlOperationType(entry.type),
          applied: false,
          errors: error.errors,
        })),
        userErrors: error.errors,
      };
    }

    const updatedProject = workflowResult.projectId
      ? (
          await this.$ctx.kernel.runScript(GetProjectByIdScript, {
            id: workflowResult.projectId,
            organizationId,
          })
        ).project
      : null;
    if (updatedProject) {
      this.$ctx.loaders.project.clear(updatedProject.id).prime(updatedProject.id, updatedProject);
    }
    return {
      project: updatedProject
        ? this.resolvers.project({
            id: updatedProject.id,
            organizationId: updatedProject.organizationId,
          })
        : null,
      operationResults: workflowResult.operationResults.map((result) => ({
        type: toGraphqlOperationType(result.type),
        applied: result.applied,
        errors: result.errors,
      })),
      userErrors: workflowResult.userErrors,
    };
  }

  async projectDelete(args: ProjectMutationProjectDeleteArgs) {
    const projectId = safeDecodeGlobalId(args.projectId, GlobalIdEntity.Project);
    if (!projectId) {
      return { deletedProjectId: null, userErrors: [invalidIdError(["projectId"])] };
    }
    const organizationId = this.$ctx.adminContext?.organizationId;
    if (!organizationId) {
      return {
        deletedProjectId: null,
        userErrors: [
          { message: "Organization context is required", code: "FORBIDDEN", field: null },
        ],
      };
    }
    const workflowInput: ProjectDeleteWorkflowInput = {
      projectId,
      organizationId,
      userId: this.$ctx.user?.id,
      context: {
        organizationId,
        projectId,
        locale: this.$ctx.locale ?? "en",
        requestId: this.$ctx.requestId,
        userId: this.$ctx.user?.id,
      },
    };
    let result: ProjectDeleteWorkflowOutput;
    try {
      result = await this.$ctx.kernel
        .getServices()
        .broker.runWorkflow<ProjectDeleteWorkflowOutput, ProjectDeleteWorkflowInput>(
          "project.projectDelete",
          workflowInput,
          {
            source: "time-window",
            organizationId,
            actorId: this.$ctx.user?.id,
            resourceId: projectId,
            operation: "projectDelete",
            content: { projectId },
            requestTimestamp: this.$ctx.requestTimestamp,
            windowMs: 5_000,
          },
          {
            adminContext: this.$ctx.adminContext,
            queueName: "aggregate_mutations",
            enqueueOptions: { queuePartitionKey: `${projectId}:project:${projectId}` },
          },
        );
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }
      return { deletedProjectId: null, userErrors: error.errors };
    }

    return {
      deletedProjectId: result.deletedProjectId
        ? encodeGlobalIdByType(result.deletedProjectId, GlobalIdEntity.Project)
        : null,
      userErrors: result.userErrors,
    };
  }
}

function uniqueErrors(errors: readonly UserError[]): UserError[] {
  const unique = new Map<string, UserError>();
  for (const error of errors) {
    unique.set(JSON.stringify([error.code, error.message, error.field]), error);
  }
  return [...unique.values()];
}
