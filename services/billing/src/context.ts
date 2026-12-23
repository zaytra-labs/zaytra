import type { ServiceRuntime } from "@zaytra/service-framework";
import { billing } from "./billing.js";
import { Store } from "./store.js";

export function store(runtime: ServiceRuntime) {
  return new Store(runtime.txManager.getConnection(), billing(runtime).scope);
}
export function local(runtime: ServiceRuntime, scope: string) {
  const b = billing(runtime);
  if (scope !== b.scope) {
    throw Error("Billing configuration changed during delivery");
  }
  return b;
}
export function orgContext(organizationId: string) {
  return { workflowContext: { scope: { kind: "organization" as const, organizationId } } };
}
export function identity(scope: string, operation: string, content: unknown) {
  return {
    source: "content" as const,
    operation,
    resourceId: scope,
    content,
    onFailed: "restart" as const,
  };
}
export async function enqueue(
  runtime: ServiceRuntime,
  org: string,
  cause: string,
  retry = false,
  receiptsOnly = false,
) {
  const scope = billing(runtime).scope;
  await runtime.broker.startWorkflow(
    "billing.reconcileGlobal",
    { org, scope, retry, receiptsOnly },
    identity(scope, "reconcile", { org, cause }),
  );
}
