/**
 * @file BrokerWorkflows
 * @description Workflow base class with broker integration
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { CacheSession } from "@zaytra/cache";
import {
  type WorkflowExecutionContext,
  BaseWorkflow,
  WORKFLOW_EXECUTION_SCOPE,
} from "@zaytra/workflow-runtime";
import type { ServiceBroker } from "./ServiceBroker.js";
import {
  attachServiceBinding,
  currentServiceBinding,
  serviceBindingOf,
} from "../ServiceBinding.js";

const executions = new AsyncLocalStorage<{
  host: { readonly broker: ServiceBroker };
  execution: WorkflowExecutionContext;
}>();

/**
 * Persisted tenant scope required by context-aware service workflows.
 *
 * This is a DBOS workflow argument, not an AsyncLocalStorage object. Services
 * construct their ephemeral runtime context from it inside the workflow so a
 * replay never depends on the original request.
 */
export interface DurableWorkflowContext {
  readonly organizationId: string;
  readonly projectId?: string;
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

  /** Nest kernels can restore only the execution of their own broker. */
  static executionFor(broker: ServiceBroker): WorkflowExecutionContext | undefined {
    const current = executions.getStore();
    return current && current.host.broker === broker ? current.execution : undefined;
  }

  /** The same immutable binding surrounds execution and compensation, including Nest workers. */
  protected get workflowExecution(): WorkflowExecutionContext | undefined {
    const current = executions.getStore();
    return current?.host === this ? current.execution : undefined;
  }

  /** Recreate the session from the admitted binding even when a request session is present. */
  async [WORKFLOW_EXECUTION_SCOPE]<T>(args: unknown[], work: () => Promise<T>): Promise<T> {
    const binding = serviceBindingOf(this);
    const execution = args[1] as WorkflowExecutionContext;
    if (!execution?.scope) {
      throw new Error("Missing verified workflow execution");
    }
    const { scope, authorization } = execution;
    const session = new CacheSession({
      instanceId: scope.instanceId,
      ...(scope.kind === "organization"
        ? { organizationId: scope.organizationId, projectId: scope.projectId }
        : {}),
      ...(authorization ? { user: authorization.subject } : {}),
    });
    return executions.run({ host: this, execution }, async () => {
      try {
        return await CacheSession.run(
          () => (binding?.workflowScope ? binding.workflowScope(this, args, work) : work()),
          session,
        );
      } finally {
        session.finish();
      }
    });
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
