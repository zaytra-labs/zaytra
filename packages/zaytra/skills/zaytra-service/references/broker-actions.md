# Calls between services: broker actions

One service never reads another service's tables. The owner exposes a broker action, the caller
calls it from a `@SideEffectStep` (in a workflow) or directly (in a use case or plugin):

```ts
// services/monitoring/src/actions/MonitoringActions.ts
import { Action } from "zaytra/runtime";
import { ServiceActions } from "#service";

export class MonitoringActions extends ServiceActions {
  @Action("monitorsExist")                              // → "monitoring.monitorsExist"
  async monitorsExist(params: { projectId: string; monitorIds: string[] }): Promise<{ existing: string[] }> {
    return { existing: await this.repos.monitor.existingIds(params.projectId, params.monitorIds) };
  }
}
// in services/status-pages/src/workflows/incident-create/IncidentCreateWorkflow.ts
@SideEffectStep({
  timeoutMs: 10_000,
  retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 },
})
private async monitorsExist(projectId: string, monitorIds: string[]): Promise<boolean> {
  const { existing } = await this.broker.call<{ existing: string[] }>("monitoring.monitorsExist",
    { projectId, monitorIds });
  return existing.length === monitorIds.length;
}
```

- This pre-commit call is a read-only dependency check. Use a bounded retry policy, checkpoint the
  answer and recheck local invariants inside the write transaction. Put mutating external effects
  after commit in their own `@SideEffectStep()` with stable idempotency keys.
- Authorize the caller and derive `projectId` from trusted scope. Filter every query by it. Return
  only the fields the caller needs (no secrets, no URLs the public must not see).
- Plain params and results (JSON); run `npx zaytra codegen` after adding an actions file.
