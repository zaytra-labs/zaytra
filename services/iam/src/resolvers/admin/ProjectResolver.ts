import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { Project } from "../../repositories/models/project.js";
import { IAMType } from "./IAMType.js";

export type ProjectAuthorizationDomain = "org" | `project:${string}`;

export interface ProjectResolverInput {
  id: string;
  organizationId: string;
  authorizationDomain?: ProjectAuthorizationDomain;
}

/**
 * Project type resolver - resolves Project GraphQL type from stable project identity.
 */
@TypePolicy<ProjectResolver>({
  organizationId: (resolver) => resolver.$props.organizationId,
  domain: (resolver) => resolver.$props.authorizationDomain ?? `project:${resolver.$props.id}`,
  resource: "project.profile",
  action: "read",
  onDeny: "null",
})
export class ProjectResolver extends IAMType<ProjectResolverInput, Project> {
  async $preload() {
    const project = await this.$ctx.loaders.project.load({
      id: this.$props.id,
      organizationId: this.$props.organizationId,
    });
    if (!project || project.organizationId !== this.$props.organizationId) {
      throw new PreloadNotFoundError(`Project with ID ${this.$props.id} not found`);
    }
    return project;
  }

  id() {
    return encodeGlobalIdByType(this.$props.id, GlobalIdEntity.Project);
  }

  async name() {
    return this.$get("name");
  }

  async organization() {
    const organizationId = await this.$get("organizationId");
    return this.resolvers.organization(organizationId);
  }
  async membership() {
    return this.resolvers.membership({
      domain: `project:${this.$props.id}`,
      organizationId: await this.$get("organizationId"),
    });
  }

  async displayName() {
    return this.$get("displayName");
  }

  async status() {
    const status = await this.$get("status");
    return status.toUpperCase();
  }

  async createdAt() {
    return new Date(await this.$get("createdAt"));
  }

  async updatedAt() {
    return this.$get("updatedAt");
  }
}

@TypePolicy<ProjectOrganizationResolver>({
  organizationId: (resolver) => resolver.$props.organizationId,
  domain: "org",
  resource: "org.projects",
  action: "read",
  onDeny: "null",
})
export class ProjectOrganizationResolver extends ProjectResolver {}
