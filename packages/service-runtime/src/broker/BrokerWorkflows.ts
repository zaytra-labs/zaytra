/**
 * @file BrokerWorkflows
 * @description Workflow base class with broker integration
 */

import {
  BaseWorkflow,
  WORKFLOW_EXECUTION_SCOPE,
  type WorkflowTenantContext,
} from "@zaytra/workflow-runtime";
import type { ServiceBroker } from "./ServiceBroker.js";
import {
  attachServiceBinding,
  currentServiceBinding,
  serviceBindingOf,
} from "../ServiceBinding.js";

/**
 * Persisted tenant scope required by context-aware service workflows.
 *
 * This is a DBOS workflow argument, not an AsyncLocalStorage object. Services
 * construct their ephemeral runtime context from it inside the workflow so a
 * replay never depends on the original request.
 */
export interface DurableWorkflowContext extends WorkflowTenantContext {
  readonly locale: string;
  readonly requestId: string;
  readonly userId?: string;
}

/** A workflow input that carries persisted context for deterministic replay. */
export interface ContextualWorkflowInput<
  TContext extends DurableWorkflowContext = DurableWorkflowContext,
> {
  readonly context: TContext;
}

/**
 * Workflow base class with broker integration.
 *
 * Extends BaseWorkflow from @zaytra/workflow-runtime and adds:
 * - Access to ServiceBroker for inter-service calls
 * - Automatic service name resolution from broker
 *
 * @example
 * class FileCleanupWorkflow extends BrokerWorkflows<string, CleanupResult> {
 *   constructor(broker: ServiceBroker) {
 *     super(broker);
 *   }
 *
 *   @Workflow("fileCleanup")
 *   async run(fileId: string): Promise<CleanupResult> {
 *     await this.broker.call('notifications.send', { ... });
 *     return { cleaned: true };
 *   }
 * }
 */
export abstract class BrokerWorkflows<TInput = unknown, TOutput = unknown> extends BaseWorkflow<
  TInput,
  TOutput
> {
  public readonly broker: ServiceBroker;

  /**
   * The broker is passed explicitly in Nest services. A workflow of a service on `defineService` is created by
   * the platform, and the broker is taken from the service binding.
   */
  constructor(broker?: ServiceBroker, configuredInstanceName?: string) {
    const resolved = broker ?? currentServiceBinding()?.broker;
    if (!resolved) {
      throw new Error("Workflow requires a broker or a service binding");
    }
    super(resolved.getWorkflowRegistry(), resolved.serviceName, configuredInstanceName);
    this.broker = resolved;
    attachServiceBinding(this);
  }

  /** The workflow body runs in the service context if the workflow was created by the platform. */
  [WORKFLOW_EXECUTION_SCOPE]<T>(args: unknown[], work: () => Promise<T>): Promise<T> {
    const binding = serviceBindingOf(this);
    return binding?.workflowScope ? binding.workflowScope(this, args, work) : work();
  }

  /**
   * Access persisted workflow scope. Runtime ServiceContext/ALS must be
   * constructed by the service from this value inside its workflow entrypoint.
   */
  protected workflowContext<TContext extends DurableWorkflowContext>(
    input: TInput & ContextualWorkflowInput<TContext>,
  ): TContext {
    return input.context;
  }
}
