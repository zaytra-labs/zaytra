import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";
import { ApplicationResolver } from "./ApplicationResolver.js";
import {
  ApplicationConnectionResolver,
  ExecutorConnectionResolver,
  WorkflowConnectionResolver,
  WorkflowDefinitionConnectionResolver,
} from "./ConnectionResolvers.js";
import { ExecutorResolver } from "./ExecutorResolver.js";
import { WorkflowControlMutationResolver } from "./MutationResolver.js";
import { ProjectResolver, WorkflowControlQueryResolver } from "./QueryResolver.js";
import { WorkflowDefinitionResolver } from "./WorkflowDefinitionResolver.js";
import { WorkflowResolver } from "./WorkflowResolver.js";
import { WorkflowStepConnectionResolver } from "./WorkflowStepConnectionResolver.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  workflowControlQuery: WorkflowControlQueryResolver,
  workflowControlMutation: WorkflowControlMutationResolver,
  application: ApplicationResolver,
  applicationConnection: ApplicationConnectionResolver,
  workflowDefinition: WorkflowDefinitionResolver,
  workflowDefinitionConnection: WorkflowDefinitionConnectionResolver,
  executor: ExecutorResolver,
  executorConnection: ExecutorConnectionResolver,
  workflow: WorkflowResolver,
  workflowConnection: WorkflowConnectionResolver,
  workflowStepConnection: WorkflowStepConnectionResolver,
  project: ProjectResolver,
});

export type WorkflowControlResolverRegistry = ReturnType<typeof getResolverRegistry>;
