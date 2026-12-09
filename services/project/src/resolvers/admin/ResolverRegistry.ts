import { ProjectConnectionResolver } from "./ProjectConnectionResolver.js";
import { ProjectMutationResolver } from "./ProjectMutationResolver.js";
import { ProjectQueryResolver } from "./ProjectQueryResolver.js";
import { ProjectOrganizationResolver, ProjectResolver } from "./ProjectResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export interface ResolverRegistry {
  projectMutation(value: unknown): Promise<object>;
  projectQuery(value: unknown): Promise<object>;
  projectConnection(value: unknown): Promise<object>;
  project(value: unknown): Promise<object>;
  projectFromOrganization(value: unknown): Promise<object>;
}

export const getResolverRegistry: (ctx: ServiceContext) => ResolverRegistry =
  createResolverRegistry<ServiceContext>()({
    projectMutation: ProjectMutationResolver,
    projectQuery: ProjectQueryResolver,
    projectConnection: ProjectConnectionResolver,
    project: ProjectResolver,
    projectFromOrganization: ProjectOrganizationResolver,
  }) as unknown as (ctx: ServiceContext) => ResolverRegistry;
