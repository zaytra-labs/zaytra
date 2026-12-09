import { ProjectCreateWorkflow } from "./project-create/ProjectCreateWorkflow.js";
import type {
  ProjectCreateWorkflowInput,
  ProjectCreateWorkflowOutput,
} from "./project-create/dto/index.js";
import { ProjectDeleteWorkflow } from "./project-delete/ProjectDeleteWorkflow.js";
import type {
  ProjectDeleteWorkflowInput,
  ProjectDeleteWorkflowOutput,
} from "./project-delete/dto/index.js";
import { ProjectUpdateWorkflow } from "./project-update/ProjectUpdateWorkflow.js";
import type {
  ProjectUpdateOperation,
  ProjectUpdateOperationResult,
  ProjectUpdateWorkflowInput,
  ProjectUpdateWorkflowOutput,
} from "./project-update/dto/index.js";

export { ProjectCreateWorkflow, ProjectDeleteWorkflow, ProjectUpdateWorkflow };

export type {
  ProjectCreateWorkflowInput,
  ProjectCreateWorkflowOutput,
  ProjectDeleteWorkflowInput,
  ProjectDeleteWorkflowOutput,
  ProjectUpdateOperation,
  ProjectUpdateOperationResult,
  ProjectUpdateWorkflowInput,
  ProjectUpdateWorkflowOutput,
};

export const workflows = [ProjectCreateWorkflow, ProjectUpdateWorkflow, ProjectDeleteWorkflow];
