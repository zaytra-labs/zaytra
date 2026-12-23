import { requireAdminContext } from "./adminReadContext.js";
import { decodeProjectArgument } from "./projectArguments.js";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { authorizeAdminContext } from "@zaytra/request-context";
import { InvalidCursorError } from "@zaytra/drizzle-query";
import { GraphQLError } from "graphql";
import { IAMType } from "./IAMType.js";
import type { QueryProjectsArgs } from "../../api/graphql-admin/generated/types.js";
import {
  validateProjectRelayInput,
  validateProjectRelayScope,
  type ProjectConnectionScope,
  type ProjectRelayInput,
} from "../../repositories/project/ProjectRepository.js";

/**
 * ProjectQuery field owner.
 * Handles all project-related queries.
 */
export class ProjectQueryResolver extends IAMType<Record<string, never>> {
  /**
   * Get all projects in the organization that the user has access to.
   */
  projects(args: QueryProjectsArgs) {
    const adminContext = requireAdminContext(this.$ctx);
    const pagination: ProjectRelayInput = {
      first: args.first ?? undefined,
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

    const organizationId = decodeProjectArgument(args.organizationId, GlobalIdEntity.Organization);
    if (!organizationId) {
      throw new GraphQLError("Invalid organization ID", { extensions: { code: "INVALID_ID" } });
    }

    const selectedProject = adminContext?.project;
    const subject = adminContext?.user.id;
    const hasOrganizationAccess = authorizeAdminContext(adminContext, {
      subject,
      organizationId,
      domain: "org",
      resource: "org.projects",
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

  currentProject() {
    const ctx = requireAdminContext(this.$ctx);
    if (!ctx?.project || !ctx.organizationId) {
      return null;
    }
    const { id, organizationId } = ctx.project;
    const input = { id, organizationId };
    if (
      authorizeAdminContext(ctx, {
        organizationId,
        domain: "org",
        resource: "org.projects",
        action: "read",
      })
    ) {
      return this.resolvers.projectFromOrganization(input);
    }
    return this.resolvers.project(input);
  }
}
