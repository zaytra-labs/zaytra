# Durable workflows

Every admin write is a workflow. The path is resolver → command use case → workflow: the use case
reads the trusted scope and starts the workflow with
`this.workflows.<name>(input, { idempotency })`. The launcher forwards the caller's `adminContext`,
so the workflow's `@Policy` is checked against the signed-in user. Per aggregate:
`<aggregate>Create`, one `<aggregate>Update` with an `operations` input covering field changes,
status changes and owned children, and `<aggregate>Delete`. Other mutation names need a written
justification in an ADR in `specs/docs/adrs/`.

```ts
import { randomUUID } from "node:crypto";
import { aggregateMutationAudit } from "zaytra/events";
import { DBOS, emitEvent, Policy, Workflow, WorkflowStep } from "zaytra/runtime";
import { ServiceWorkflow, TransactionalStep } from "#service";
import "../contracts/events.js";

export class MonitorCreateWorkflow extends ServiceWorkflow<
  MonitorCreateInput,
  MonitorCreateOutput
> {
  @Workflow("monitorCreate") // → "monitors.monitorCreate"
  @Policy({
    resource: "project.monitors",
    action: "write",
    organizationPath: "organizationId",
    projectPath: "projectId",
  })
  async run(input: MonitorCreateInput): Promise<MonitorCreateOutput> {
    if (!/^https?:\/\//.test(input.url)) {
      return {
        monitorId: null,
        userErrors: [{ code: "INVALID_URL", message: "URL must be http(s)", field: ["url"] }],
      };
    }
    const id = await this.allocateId();
    const row = await this.insert(input, id);
    await emitEvent(
      this.broker,
      {
        eventType: "monitorCreated",
        payload: {
          projectId: input.projectId,
          monitorId: row.id,
          audit: aggregateMutationAudit("monitorCreated", {
            projectId: input.projectId,
            action: "CREATE",
            command: "monitorCreate",
            aggregate: { type: "Monitor", id: row.id },
            operations: [
              {
                position: 0,
                type: "monitorCreate",
                action: "CREATE",
                changes: [
                  { path: "name", kind: "SET", after: { state: "VISIBLE", value: row.name } },
                ],
              },
            ],
          }),
        },
        context: { organizationId: input.organizationId },
        subject: { type: "Monitor", id: row.id },
        emitKey: `monitorCreated:${row.id}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitMonitorCreated",
        organizationId: input.organizationId,
      },
    );
    return { monitorId: row.id, userErrors: [] };
  }

  @WorkflowStep() // anything non-deterministic: ids, time, HTTP calls
  private async allocateId(): Promise<string> {
    return randomUUID();
  }

  @TransactionalStep() // DB writes, committed with the DBOS checkpoint
  private async insert(input: MonitorCreateInput, id: string) {
    return this.repos.monitor.insert({ id, ...input });
  }
}
```

The command use case that starts it:

```ts
// src/use-cases/CreateMonitor.ts
import { randomUUID } from "node:crypto";
import { UseCase } from "#service";
import type { MonitorCreateOutput } from "../workflows/MonitorCreateWorkflow.js";

export class CreateMonitor extends UseCase<{ name: string; url: string }, MonitorCreateOutput> {
  static readOnly = true; // the workflow owns the transaction, not the use case
  async execute(input: { name: string; url: string }): Promise<MonitorCreateOutput> {
    const { organizationId, projectId } = this.ctx.scope;
    if (!organizationId || !projectId) throw new Error("A project is required");
    return (await this.workflows.monitorCreate(
      { organizationId, projectId, name: input.name, url: input.url },
      {
        idempotency: {
          source: "content",
          organizationId,
          resourceId: projectId,
          operation: "monitorCreate",
          content: { ...input, requestId: this.ctx.requestId ?? randomUUID() },
        },
      },
    )) as MonitorCreateOutput;
  }
}
```

Rules:

- `@Workflow` and `@Policy` must be imported directly from `zaytra/runtime` and written as literals;
  the CLI reads them from the AST. `@Policy` takes data paths into the input (`organizationPath`,
  `projectPath`, `subjectPath`), never closures.
- The workflow input carries `organizationId` and `projectId` from the trusted scope (the command
  use case puts them there), never from the client's input object.
- Validation failures and business rejections are returned as `userErrors` (`code`, `message`,
  `field` path), not thrown. Throw only for system errors.
- Workflow bodies must be deterministic: put ids, clocks, random values and external calls in
  `@WorkflowStep()` methods; put DB writes in `@TransactionalStep()` methods.
- Start workflows from a use case (`this.workflows`), not from `context.workflows` in a resolver: on
  the GraphQL context that property is not available.
- Read the service's own `zaytra.yml` settings (`services.<name>.<key>`) with `this.config.<key>` in
  workflows, use cases, actions, handlers and schedules; plugins get `runtime.config`.
- A workflow with no `@Policy` is allowed: use it only for system or anonymous writes (schedules,
  public routes) and write the reason in an ADR.

### Audit payload

List every audited event in `contributions.auditedEvents` and give it an `audit` built with
`aggregateMutationAudit()`. `aggregate.type` (and `operations[].target.type`) is a Global ID type
the platform knows: a platform type or one declared in some service's `contributions.globalIdTypes`
(section 5 of `zaytra-service`). Describe each applied operation with its field changes (`SET` /
`ADD` / `REMOVE` / `MOVE`, values `VISIBLE`, `MASKED` for secrets, or `OMITTED`); an empty
`operations` list is accepted but leaves the audit entry without detail.

`aggregateMutationAudit()` validates the envelope when you call it and throws
`Invalid audit envelope for <event>: <path>: <issue>`: the workflow fails on the spot, so fix the
payload, never catch the error. After the first write, check `audit.audit_entries` and the dev log
for `Event handler reported delivery failure`.

### Update with operations

`<aggregate>Update` takes the id and an ordered list of operations, one field per operation;
validate all of them before the first write. Schema, planner and audit shape:
`references/update-operations.md`.

- Queued or partitioned execution: `@Workflow("name", { execution: "queued", queue, partition })`
  and declare the queue under `queues` in `service.ts` (see the platform `events` service for
  shapes).
