# Durable workflows

Every admin write is a workflow. The path is resolver → command use case → workflow: the use case
reads the trusted scope and starts the workflow with
`this.workflows.<name>(input, { idempotency })`. The launcher forwards the caller's `adminContext`,
so the workflow's `@Policy` is checked against the signed-in user. Per aggregate:
`<aggregate>Create`, one `<aggregate>Update` with an `operations` input covering field changes,
status changes and owned children, and `<aggregate>Delete`. Other mutation names need a written
justification in an ADR in `specs/docs/adrs/`.

Keep each command in its own directory (BR-4b7b). The workflow sequences durable steps. The
workflow-local use case validates the command and owns access to the repository (BR-9225, BR-9d28).
The service runtime restores the tenant and subject for the workflow on replay.

```ts
// src/workflows/monitor-create/dto/MonitorCreate.ts
export type MonitorCreateInput = Readonly<{
  organizationId: string;
  projectId: string;
  name: string;
  url: string;
}>;
export type MonitorCreateOutput = Readonly<{
  monitorId: string | null;
  userErrors: readonly Readonly<{ code: string; message: string; field: readonly string[] }>[];
}>;
export type InsertResult = Readonly<{
  output: MonitorCreateOutput;
  created: Readonly<{ id: string; name: string }> | null;
}>;
```

```ts
// src/workflows/monitor-create/scripts/InsertMonitor.ts
import { UseCase } from "#service";
import type { MonitorCreateInput, InsertResult } from "../dto/MonitorCreate.js";

type Input = MonitorCreateInput & { readonly id: string };
export class InsertMonitor extends UseCase<Input, InsertResult> {
  async execute(input: Input): Promise<InsertResult> {
    const { organizationId, projectId } = this.ctx.scope;
    if (organizationId !== input.organizationId || projectId !== input.projectId) {
      throw new Error("Workflow scope mismatch");
    }
    const url = URL.parse(input.url);
    if (!url || !["http:", "https:"].includes(url.protocol)) {
      return {
        created: null,
        output: {
          monitorId: null,
          userErrors: [{ code: "INVALID_URL", message: "URL must be http(s)", field: ["url"] }],
        },
      };
    }
    const { row, created } = await this.repos.monitor.insertOrFind({
      id: input.id,
      organizationId,
      projectId,
      name: input.name,
      url: input.url,
    });
    if (!created && row.url !== input.url) {
      return {
        created: null,
        output: {
          monitorId: null,
          userErrors: [{ code: "NAME_TAKEN", message: "Name already in use", field: ["name"] }],
        },
      };
    }
    return {
      created: created ? { id: row.id, name: row.name } : null,
      output: { monitorId: row.id, userErrors: [] },
    };
  }
}
```

```ts
// src/workflows/monitor-create/MonitorCreateWorkflow.ts
import { randomUUID } from "node:crypto";
import { aggregateMutationAudit } from "zaytra/events";
import { ChildWorkflowStep, DBOS, emitEvent, Policy, Workflow, WorkflowStep } from "zaytra/runtime";
import { ServiceWorkflow, TransactionalStep } from "#service";
import "../../contracts/events.js";
import type { MonitorCreateInput, MonitorCreateOutput, InsertResult } from "./dto/MonitorCreate.js";
import { InsertMonitor } from "./scripts/InsertMonitor.js";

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
    const id = await this.allocateId();
    const result = await this.insert(input, id);
    if (result.created) {
      await this.emitMonitorCreated(input, result.created);
    }
    return result.output;
  }

  @WorkflowStep()
  private async allocateId(): Promise<string> {
    return randomUUID();
  }

  @TransactionalStep()
  private async insert(input: MonitorCreateInput, id: string): Promise<InsertResult> {
    return this.useCase(InsertMonitor, { ...input, id });
  }

  @ChildWorkflowStep()
  private async emitMonitorCreated(
    input: MonitorCreateInput,
    row: NonNullable<InsertResult["created"]>,
  ) {
    await emitEvent(
      this.broker,
      {
        eventType: "monitorCreated",
        payload: { projectId: input.projectId, monitorId: row.id },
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
        context: { organizationId: input.organizationId, userId: this.ctx.user!.id },
        actor: { type: "user", id: this.ctx.user!.id },
        subject: { type: "Monitor", id: row.id },
        emitKey: `monitorCreated:${row.id}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitMonitorCreated",
        callId: row.id,
        organizationId: input.organizationId,
      },
    );
  }
}
```

This example treats the name as unique within the project and an identical create as a retry. The
`insertOrFind` method in section 2 of `zaytra-service` uses the unique constraint on
`(project_id, name)` to arbitrate concurrent inserts. The transaction returns the existing ID on
replay, so only the creator emits `monitorCreated`. The generated row ID is independent of the
command identity.

If names or URLs can change, or a retry must survive deletion, store a durable command receipt
instead. Claim a stable client command key scoped to tenant and operation in the same transaction as
the insert. Store the input hash and outcome, reject reuse with different input and return the
stored outcome on replay. Keep the receipt after workflow history is deleted (BR-b529).

The command use case that starts it:

```ts
// src/use-cases/CreateMonitor.ts
import { UseCase } from "#service";
import type { MonitorCreateOutput } from "../workflows/monitor-create/dto/MonitorCreate.js";

export class CreateMonitor extends UseCase<{ name: string; url: string }, MonitorCreateOutput> {
  static readOnly = true; // the workflow owns the transaction, not the use case
  async execute(input: { name: string; url: string }): Promise<MonitorCreateOutput> {
    const { organizationId, projectId } = this.ctx.scope;
    if (!organizationId || !projectId) throw new Error("A project is required");
    return (await this.workflows.monitorCreate(
      { organizationId, projectId, name: input.name, url: input.url },
      {
        idempotency: {
          source: "time-window",
          requestTimestamp: this.ctx.requestTimestamp,
          windowMs: 5_000,
          organizationId,
          resourceId: projectId,
          operation: "monitorCreate",
          content: { name: input.name, url: input.url },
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
- Use `@WorkflowStep()` for clocks, random values and generated IDs. Inside a `@TransactionalStep()`
  call the local scenario with `this.useCase()`. A failed write must throw to roll back the entire
  group and its checkpoint.
- Direct external effects use `@SideEffectStep()` after commit, with bounded retries, a timeout and
  a stable provider key. Start children, including event emission, directly from the workflow body
  through `@ChildWorkflowStep()` with the parent workflow ID, step ID and call ID. Never start a
  child from another durable step.
- Start workflows from a use case (`this.workflows`), not from `context.workflows` in a resolver: on
  the GraphQL context that property is not available.
- Read the service's own `zaytra.yml` settings (`services.<name>.<key>`) with `this.config.<key>` in
  workflows, use cases, actions, handlers and schedules; plugins get `runtime.config`.
- A workflow with no `@Policy` is allowed: use it only for system or anonymous writes (schedules,
  public routes) and write the reason in an ADR.

### Audit envelope

List every audited event in `contributions.auditedEvents` and pass `emitEvent` an `audit` next to
the `payload`, built with `aggregateMutationAudit()`. Subscribers do not receive it.
`aggregate.type` (and `operations[].target.type`) is a Global ID type the platform knows: a platform
type or one declared in some service's `contributions.globalIdTypes` (section 5 of
`zaytra-service`). Describe each applied operation with its field changes (`SET` / `ADD` / `REMOVE`
/ `MOVE`, values `VISIBLE`, `MASKED` for secrets, or `OMITTED`); an empty `operations` list is
accepted but leaves the audit entry without detail.

`aggregateMutationAudit()` validates the envelope when you call it and throws
`Invalid audit envelope for <event>: <path>: <issue>`: the workflow fails on the spot, so fix the
envelope, never catch the error. After the first write, check `audit.audit_entries` and the dev log
for `Event handler reported delivery failure`.

### Update with operations

Pass the root ID separately from the required operations object. Map it to ordered internal
operations and use `ServiceAggregateUpdateWorkflow` from `#service`. See
`references/update-operations.md`.

### Update and delete on the aggregate queue

Create runs directly (the default above). Update and delete of an existing root aggregate run on the
shared `aggregate_mutations` queue (platform contract 5085, BR-q7n2): one partition per aggregate,
so two commands on the same object never run at the same time. The queue takes an explicit key, so
declare the queue and its group without `partition`. Pass the key from the command use case.

Apply these decorators to the update workflow's `run` method:

```ts
@Workflow("monitorUpdate", {
  execution: "queued",
  queue: "aggregate_mutations",
  group: "mutations",
})
@Policy({
  resource: "project.monitors",
  action: "write",
  organizationPath: "organizationId",
  projectPath: "projectId",
})
```

```ts
// In the command use case: the same key for update and delete of one aggregate.
return (await this.workflows.monitorUpdate(input, {
  idempotency: {
    source: "time-window",
    requestTimestamp: this.ctx.requestTimestamp,
    windowMs: 5_000,
    organizationId,
    resourceId: input.monitorId,
    operation: "monitorUpdate",
    content: input.operations,
  },
  enqueueOptions: { queuePartitionKey: `${projectId}:Monitor:${input.monitorId}` },
})) as MonitorUpdateOutput;
```

- Admin create, update and delete use a five-second window and the trusted request timestamp. Use
  the project ID for a create with an allocated ID, and the decoded root ID for update/delete. Only
  normalized command parameters belong in `content`. The queue key controls concurrency and does not
  contribute to the workflow ID.
- The key is `<projectId>:<AggregateType>:<id>`; the runtime prefixes it with the service name, so
  services never share a partition. Without it the start fails with
  `Workflow <name> requires a queue partition key`.
- The same use case starts update and delete; child entities changed inside the root command use the
  root's key.
- The platform documentation of queues and keys: `specs/system/docs/patterns/workflow-queues.md`.
- Other shared queues (`background_operations`, `bulk_operations`, `background_maintenance`) take a
  workflow-scoped key instead: declare `partition: "project"` (or `"organization"`, `"global"`)
  there and pass no key. A service-owned queue is declared under `queues` in `service.ts`.
