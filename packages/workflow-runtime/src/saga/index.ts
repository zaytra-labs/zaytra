/**
 * @file Workflow compatibility aliases
 */

export {
  Workflow as Saga,
  WorkflowStep as SagaStep,
  WORKFLOW_METADATA_KEY as SAGA_DEFINITION_KEY,
  WORKFLOW_STEP_METADATA_KEY as SAGA_STEP_KEY,
  BaseWorkflow as BaseSaga,
} from "../workflow/index.js";

export {
  SagaExecutionContext,
  sagaContextStorage,
  getSagaContext,
  commitWorkflowCompensations,
} from "./SagaExecutionContext.js";

export { WorkflowCompensationError, type CompensationFailure } from "./compensation.js";
