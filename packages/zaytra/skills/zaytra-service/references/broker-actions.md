# Calls between services: broker actions

One service never reads another service's tables. The owner exposes a broker action, the caller
calls it from a `@WorkflowStep` (in a workflow) or directly (in a use case or plugin):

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
// in services/status-pages/src/workflows/IncidentCreateWorkflow.ts
@WorkflowStep()
private async monitorsExist(projectId: string, monitorIds: string[]): Promise<boolean> {
  const { existing } = await this.broker.call<{ existing: string[] }>("monitoring.monitorsExist",
    { projectId, monitorIds });
  return existing.length === monitorIds.length;
}
```

- Actions are internal (no admin user, no `@Policy`); always take `projectId` explicitly and filter
  by it. Return only the fields the caller needs (no secrets, no URLs the public must not see).
- Plain params and results (JSON); run `npx zaytra codegen` after adding an actions file.
