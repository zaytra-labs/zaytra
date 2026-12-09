import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { authorizeAdminContext } from "@zaytra/request-context";
import { InvalidCursorError } from "@zaytra/drizzle-query";
import { GraphQLError } from "graphql";
import { BaseResolver } from "./BaseResolver.js";
import type { ProjectQueryProjectsArgs } from "../../api/graphql-admin/generated/types.js";
import {
  validateProjectRelayInput,
  validateProjectRelayScope,
  type ProjectConnectionScope,
  type ProjectRelayInput,
} from "../../repositories/project/ProjectRepository.js";

/**
 * ProjectQuery namespace resolver.
 * Handles all project-related queries.
 */
export class ProjectQueryResolver extends BaseResolver<Record<string, never>> {
  /**
   * Get all projects in the organization that the user has access to.
   */
  projects(args: ProjectQueryProjectsArgs) {
    const pagination: ProjectRelayInput = {
      first: args.first == null && args.last == null ? 20 : args.first,
      after: args.after ?? undefined,
      last: args.last ?? undefined,
      before: args.before ?? undefined,
    };
    try {
      validateProjectRelayInput(pagination);
    } catch (error) {
      if (!(error instanceof InvalidCursorError)) {
        throw error;
      }
      throw new GraphQLError(error.message, { extensions: { code: "BAD_USER_INPUT" } });
    }

    let organizationId: string;
    try {
      organizationId = decodeGlobalIdByType(args.organizationId, GlobalIdEntity.Organization);
    } catch {
      throw new GraphQLError("Invalid organization ID", { extensions: { code: "INVALID_ID" } });
    }

    // User must be authenticated
    if (!this.$ctx.user?.id) {
      return this.projectConnection(organizationId, { kind: "none" }, "org", pagination);
    }

    const adminContext = this.$ctx.adminContext;
    const selectedProject = adminContext?.project;
    const subject = this.$ctx.user.id;
    const hasOrganizationAccess = authorizeAdminContext(adminContext, {
      subject,
      organizationId,
      domain: "org",
      resource: "project.profile",
      action: "read",
    });
    const hasSelectedProjectAccess = selectedProject
      ? authorizeAdminContext(adminContext, {
          subject,
          organizationId,
          domain: `project:${selectedProject.id}`,
          resource: "project.profile",
          action: "read",
        })
      : false;

    if (!hasOrganizationAccess && !hasSelectedProjectAccess) {
      return this.projectConnection(organizationId, { kind: "none" }, "org", pagination);
    }

    // The query already authorized the collection at either organization or
    // selected-project scope. Preserve that exact scope for item TypePolicy
    // instead of re-authorizing every organization-visible item as though it
    // were the selected project.
    const scope: ProjectConnectionScope = hasOrganizationAccess
      ? { kind: "organization" }
      : { kind: "project", projectId: selectedProject!.id };
    return this.projectConnection(
      organizationId,
      scope,
      hasOrganizationAccess ? "org" : `project:${selectedProject!.id}`,
      pagination,
    );
  }

  private projectConnection(
    organizationId: string,
    scope: ProjectConnectionScope,
    authorizationDomain: "org" | `project:${string}`,
    pagination: ProjectRelayInput,
  ) {
    try {
      validateProjectRelayScope(organizationId, scope, pagination);
    } catch (error) {
      if (!(error instanceof InvalidCursorError)) {
        throw error;
      }
      throw new GraphQLError(error.message, { extensions: { code: "BAD_USER_INPUT" } });
    }
    return this.resolvers.projectConnection({
      organizationId,
      scope,
      authorizationDomain,
      ...pagination,
    });
  }

  /**
   * Get current project by projectName from header.
   */
  async currentProject() {
    // Need projectName from header and authenticated user
    if (!this.$ctx.user || !this.$ctx.projectName) {
      return null;
    }

    const project = await this.$ctx.kernel
      .getServices()
      .repository.project.findByName(this.$ctx.projectName);

    if (!project) {
      return null;
    }

    return this.resolvers.project({
      id: project.id,
      organizationId: project.organizationId,
    });
  }
}
