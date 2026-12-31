import { runObservedWorkflow } from "../lifecycle/WorkflowObservers.js";
import { assertWorkflowAdmission } from "./admission.js";
/**
 * @file Workflow Decorators
 * @description Workflow decorators for durable workflow definitions
 */

import "reflect-metadata";
import { DBOS, DBOSWorkflowConflictError, Error as DBOSErrors } from "@dbos-inc/dbos-sdk";
import { Logger } from "@nestjs/common";
import {
  DEFAULT_COMPENSATION_RETRY,
  type OnCompensationExhausted,
  type RetryPolicy,
} from "../core/types.js";
import { isSideEffectNotAppliedError } from "../core/errors.js";
import {
  SagaExecutionContext,
  getSagaContext,
  sagaContextStorage,
} from "../saga/SagaExecutionContext.js";
import {
  executeCompensations,
  hasCompensationMethod,
  WorkflowCompensationError,
} from "../saga/compensation.js";
import { runStep, type StepOptions } from "../step/runStep.js";

// ============================================================================
// METADATA KEYS
// ============================================================================

export const WORKFLOW_METADATA_KEY = Symbol("dbos:workflow:definition");
export const WORKFLOW_STEP_METADATA_KEY = Symbol("dbos:workflow:step");
export const SIDE_EFFECT_STEP_METADATA_KEY = Symbol("dbos:workflow:side-effect-step");
export const CHILD_WORKFLOW_STEP_METADATA_KEY = Symbol("dbos:workflow:child-workflow-step");
/**
 * A workflow instance method that wraps the body and compensations: `(args, work) => work()`.
 * Through it the service base class restores the execution context on start and recovery.
 */
export const WORKFLOW_EXECUTION_SCOPE = Symbol.for("zaytra.workflow.execution-scope");

// ============================================================================
// TYPES
// ============================================================================

/**
 * Workflow declaration options. Values must be literals only: the CLI reads them statically and
 * builds `declaration.json`, and the runtime checks the service declaration against them.
 */
export interface WorkflowDeclarationOptions {
  authorization?: "account" | "tenant";
  serviceAccess?: import("@zaytra/service-config").WorkflowDeclaration["serviceAccess"];
  execution?: "direct" | "queued";
  queue?: string;
  group?: string;
  partition?: "global" | "organization" | "project";
  partitionDiscriminatorPath?: string;
  waitsFor?: readonly string[];
  configName?: string;
}

export interface WorkflowMetadata extends WorkflowDeclarationOptions {
  /** Workflow name for registration */
  name: string;
  /** Idempotency strategy hint */
  idempotencyStrategy?: "client" | "workflow" | "content" | "time-window";
  /** Retry policy used by automatic compensations. */
  compensationRetryPolicy?: RetryPolicy;
  /** Called after a compensation exhausts its retry policy. */
  onCompensationExhausted?: OnCompensationExhausted;
}

export type WorkflowStepMetadata = StepOptions;
export type SideEffectStepMetadata = WorkflowStepMetadata;

export interface ChildWorkflowStepMetadata {
  /** Method name used for discovery and architecture validation. */
  methodName: string;
}

const logger = new Logger("WorkflowEngine");
const WORKFLOW_ADMISSION_ERROR = Symbol.for("zaytra.dbos.workflow-admission-error");

// ============================================================================
// @Workflow DECORATOR
// ============================================================================

/**
 * Decorator that marks a method as a durable workflow.
 * Wraps DBOS.workflow() and adds registration metadata.
 *
 * IMPORTANT: The decorated method MUST be named `run` for WorkflowRegistry.start() to work.
 * This is because DBOS.startWorkflow(instance).run(params) convention is used internally.
 *
 * @param name - Workflow name (will be prefixed with service name)
 * @param options - Optional configuration
 *
 * @example
 * class ProjectCreateWorkflow extends BaseWorkflow {
 *   @Workflow("projectCreate")
 *   async run(input: ProjectCreateInput): Promise<ProjectCreateOutput> {
 *     const projectId = await this.generateProjectId();
 *     await this.createProject(projectId, input);
 *     return { projectId };
 *   }
 *
 *   @WorkflowStep()
 *   private async generateProjectId(): Promise<string> {
 *     return uuidv7();
 *   }
 * }
 */
export function Workflow(
  name: string,
  options?: Partial<Omit<WorkflowMetadata, "name">>,
): MethodDecorator {
  return function (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ): PropertyDescriptor {
    const originalMethod = descriptor.value as Function;
    const metadata: WorkflowMetadata = {
      ...options,
      name,
      idempotencyStrategy: options?.idempotencyStrategy,
      compensationRetryPolicy: options?.compensationRetryPolicy,
      onCompensationExhausted: options?.onCompensationExhausted,
    };

    Reflect.defineMetadata(WORKFLOW_METADATA_KEY, metadata, target, propertyKey);

    descriptor.value = async function (
      this: { name: string; serviceName?: string; constructor: { name: string } },
      ...args: unknown[]
    ) {
      const workflowId = DBOS.workflowID;
      if (!workflowId) {
        throw new Error("Workflow must be executed within a DBOS workflow context");
      }

      const route = assertWorkflowAdmission(workflowId, this.constructor.name, this.name, args);
      const status = await DBOS.getWorkflowStatus(workflowId);
      if (!status) {
        throw new Error("Missing execution status for signed workflow");
      }
      const executionQueue = status.queueName;
      // Direct execution after recovery uses the internal DBOS queue.
      const actualQueue = executionQueue?.startsWith("_dbos_") ? undefined : executionQueue;
      if (route.queueName !== actualQueue) {
        throw new Error("Workflow execution queue does not match its signed admission route");
      }
      const context = new SagaExecutionContext(workflowId);
      const scope = (this as Record<PropertyKey, unknown>)[WORKFLOW_EXECUTION_SCOPE];
      const scoped = <T>(work: () => Promise<T>): Promise<T> =>
        typeof scope === "function"
          ? (scope as (args: unknown[], work: () => Promise<T>) => Promise<T>).call(
              this,
              args,
              work,
            )
          : work();

      return runObservedWorkflow(
        name.includes(".") || !this.serviceName ? name : `${this.serviceName}.${name}`,
        async () => {
          try {
            return await sagaContextStorage.run(context, () =>
              scoped(() => originalMethod.apply(this, args)),
            );
          } catch (error) {
            if (
              error instanceof DBOSWorkflowConflictError ||
              error instanceof DBOSErrors.DBOSWorkflowCancelledError ||
              error instanceof DBOSErrors.DBOSAwaitedWorkflowCancelledError
            ) {
              throw error;
            }
            if (
              error &&
              typeof error === "object" &&
              (["DBOSWorkflowCancelledError", "DBOSAwaitedWorkflowCancelledError"].includes(
                String((error as Error).name),
              ) ||
                [24, 27].includes(Number((error as Record<string, unknown>).dbosErrorCode)) ||
                (error as Record<string, unknown>).NON_COMPENSABLE === true)
            ) {
              throw error;
            }
            if (
              typeof error === "object" &&
              error !== null &&
              (error as Record<PropertyKey, unknown>)[WORKFLOW_ADMISSION_ERROR] === true
            ) {
              throw error;
            }

            logger.error(`Workflow ${name} failed, starting compensation`, error as Error);

            const retryPolicy = options?.compensationRetryPolicy ?? DEFAULT_COMPENSATION_RETRY;
            const onCompensationExhausted =
              options?.onCompensationExhausted ??
              ((step, method, compensationError, compensationContext) => {
                logger.error(
                  {
                    workflowId: compensationContext.sagaId,
                    step,
                    method,
                    error: compensationError.message,
                  },
                  "Compensation exhausted - manual intervention required",
                );
              });

            const compensation = await sagaContextStorage.run(context, () =>
              scoped(() =>
                executeCompensations({
                  instance: this as Record<string, unknown>,
                  context,
                  retryPolicy,
                  onCompensationExhausted,
                  logger,
                }),
              ),
            );

            if (compensation.compensationFailed) {
              throw new WorkflowCompensationError(workflowId, error, compensation.failures);
            }

            throw error;
          }
        },
        workflowId,
      );
    };

    // DBOS.workflow expects string, but MethodDecorator provides string | symbol
    const key = typeof propertyKey === "symbol" ? propertyKey.toString() : propertyKey;
    return DBOS.workflow()(target, key, descriptor);
  };
}

// ============================================================================
// @WorkflowStep DECORATOR
// ============================================================================

/**
 * Decorator that marks a method as a workflow step.
 *
 * Uses DBOS.runStep() for fine-grained control over retry behavior:
 * - Timeout errors are non-retryable
 * - FatalError/non-retryable errors skip retry and fail immediately
 * - RetryableError/transient errors trigger DBOS automatic retry
 * - A matching compensate${PascalCase(methodName)} method enables automatic compensation
 *
 * @param options - Step configuration
 *
 * @example
 * // With aggressive retries
 * @WorkflowStep({
 *   retry: { maxAttempts: 10, intervalSeconds: 60, backoffRate: 2 }
 * })
 * private async notifySubscribers(fileId: string): Promise<void> { ... }
 *
 * @example
 * // Fire-and-forget (no retries)
 * @WorkflowStep({ retriesAllowed: false })
 * private async writeDiagnosticSnapshot(fileId: string): Promise<void> { ... }
 */
export function WorkflowStep(options?: WorkflowStepMetadata): MethodDecorator {
  return function (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ): PropertyDescriptor {
    const originalMethod = descriptor.value as Function;
    const methodName = typeof propertyKey === "symbol" ? propertyKey.toString() : propertyKey;
    const stepName = options?.name ?? methodName;
    const hasCompensation = hasCompensationMethod(target, methodName);

    if (options) {
      Reflect.defineMetadata(WORKFLOW_STEP_METADATA_KEY, options, target, propertyKey);
    }

    (descriptor as { value: (...args: unknown[]) => Promise<unknown> }).value = async function (
      ...args: unknown[]
    ) {
      const workflowId = DBOS.workflowID ?? "unknown";

      try {
        const result = await runStep(
          (_signal) => originalMethod.apply(this, args),
          { ...options, methodName },
          { workflowId },
        );

        if (hasCompensation) {
          getSagaContext().recordStep(methodName, stepName, args, { ...options, name: stepName });
        }

        return result;
      } catch (error) {
        if (
          hasCompensation &&
          options?.compensateOnFailure &&
          !isSideEffectNotAppliedError(error)
        ) {
          getSagaContext().recordStep(methodName, stepName, args, { ...options, name: stepName });
        }
        throw error;
      }
    };

    return descriptor;
  };
}

// ============================================================================
// @SideEffectStep DECORATOR
// ============================================================================

/**
 * Marks a direct external side effect as a durable DBOS step.
 *
 * Use for broker calls, HTTP APIs, S3, email, webhooks, and similar external
 * I/O. It has the same runtime behavior and options as @WorkflowStep(), while
 * carrying distinct metadata so architecture tooling can distinguish external
 * effects from reads and pure durable computations.
 */
export function SideEffectStep(options?: SideEffectStepMetadata): MethodDecorator {
  return function (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ): PropertyDescriptor {
    Reflect.defineMetadata(SIDE_EFFECT_STEP_METADATA_KEY, options ?? {}, target, propertyKey);
    WorkflowStep(options)(target, propertyKey, descriptor);
    return descriptor;
  };
}

// ============================================================================
// @ChildWorkflowStep DECORATOR
// ============================================================================

/**
 * Marks a semantic child workflow or saga invocation boundary.
 *
 * This decorator intentionally does not create a DBOS step and does not wrap
 * the method. The decorated method must be called directly from the parent
 * workflow body and use a deterministic child idempotency context. Do not
 * combine it with @WorkflowStep(), @SideEffectStep(), or @TransactionalStep().
 */
export function ChildWorkflowStep(): MethodDecorator {
  return function (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ): PropertyDescriptor {
    const methodName = typeof propertyKey === "symbol" ? propertyKey.toString() : propertyKey;

    if (typeof descriptor.value !== "function") {
      throw new TypeError(
        `@ChildWorkflowStep cannot decorate "${methodName}" because it is not a method`,
      );
    }

    const metadata: ChildWorkflowStepMetadata = { methodName };
    Reflect.defineMetadata(CHILD_WORKFLOW_STEP_METADATA_KEY, metadata, target, propertyKey);
    return descriptor;
  };
}
