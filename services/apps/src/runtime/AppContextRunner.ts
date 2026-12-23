import { appAdminContext } from "@zaytra/app-graphql-runtime";
import type { BrokerWorkflowStartOptions, WorkflowExecutionContext } from "@zaytra/service-runtime";
import { AsyncLocalStorage } from "node:async_hooks";
import type { AppExecutionContext, AppExecutionContextAccessor } from "@zaytra/app-sdk";

export class AppContextRunner implements AppExecutionContextAccessor {
  private readonly storage = new AsyncLocalStorage<Readonly<AppExecutionContext>>();

  run<TResult>(context: Readonly<AppExecutionContext>, callback: () => TResult): TResult {
    return this.storage.run(Object.freeze(context), callback);
  }

  current(): Readonly<AppExecutionContext> {
    const context = this.storage.getStore();
    if (!context) {
      throw new Error("App execution context is not available");
    }
    return context;
  }
}

// Host-only binding. The SDK context manager exposes only current() and run().
const workflowParents = new WeakMap<Readonly<AppExecutionContext>, WorkflowExecutionContext>();

export function bindAppWorkflow(
  context: Readonly<AppExecutionContext>,
  execution: WorkflowExecutionContext,
) {
  const { scope, authorization } = execution;
  if (
    scope.kind !== "organization" ||
    scope.organizationId !== context.organizationId ||
    scope.projectId !== context.projectId ||
    (authorization && context.actor?.type === "USER" && context.actor.id !== authorization.subject)
  ) {
    throw new Error("App workflow does not match the admitted installation");
  }
  workflowParents.set(context, execution);
}

export function appWorkflowAuthority(
  context: Readonly<AppExecutionContext>,
): BrokerWorkflowStartOptions {
  const parent = workflowParents.get(context);
  if (parent) {
    return { workflowContext: parent };
  }
  const adminContext = appAdminContext(context);
  if (adminContext) {
    return { adminContext };
  }
  return {
    workflowContext: {
      scope: {
        kind: "organization",
        organizationId: context.organizationId,
        projectId: context.projectId,
      },
    },
  };
}
