---
tags:
  - pattern
  - dbos
  - workflow
  - retention
related:
  - specs/canonical/shared/durable-workflow
  - specs/canonical/services/workflow-control/control-storage
  - specs/docs/packages/workflow-runtime/registry
  - specs/docs/packages/workflow-runtime/idempotency
---

# A workflow's outcome is stored in a domain table

DBOS history (`dbos.workflow_status`, inputs, outputs, and steps) is needed only for execution and
recovery. After a workflow finishes, Workflow Control deletes it. The retention period is
configurable (`services.workflow-control.control_plane.retention_seconds` and the application
policy), one hour by default, but no less than a minute. Service code must not depend on this
period: the rule below holds for any value, including deletion immediately after completion.

Normative requirements: BR-r9w4, BR-b529, BR-f5e7, and BR-q4m0 in
[[specs/canonical/shared/durable-workflow]], BR-wfr5 in
[[specs/canonical/services/workflow-control/control-storage]].

## Rule

1. The DBOS status is read only to answer "is the process running right now". A missing record means
   "not running", not "has not started yet" or "the result is lost".
2. An outcome that anyone needs after completion (the caller, the scheduler, a command retry, the
   UI) is written by the workflow to its service's domain table as the last step. Readers take it
   from there.
3. Waiting for the result of an accepted workflow (`runWorkflow`, `getWorkflowResult`,
   `WorkflowHandle.getResult`) is allowed only while it is running. If the record is already gone,
   the wait fails with `WORKFLOW_RESULT_UNAVAILABLE` (`WorkflowResultUnavailableError`, not
   retryable) instead of polling DBOS until the request times out.
4. Retrying a command after its history has been deleted executes it again. A command with writes or
   external effects has a domain idempotency constraint: a receipt or unique key, an aggregate state
   check, or the provider's idempotency key.
5. Starting a child workflow from the parent's body without waiting (`broker.startWorkflow`) runs as
   the step `broker.startWorkflow:<name>`, so a recovered parent does not start a second time a
   child whose history has already been deleted.

## Scheduled tasks

A scheduled task does not decide "whether to start" based on the DBOS status. Before starting, it
claims a period bucket in `workflow_control.scheduled_task_run` (the workflows system DB, Workflow
Control migration `0700_scheduled_tasks`). The mechanism is the same for built-in Nest services and
services on `defineService`:

```ts
// Scheduler: Nest (@InjectBroker) or ServiceSchedule (this.broker).
await this.broker.startScheduledWorkflow<CleanupInput>("media.fileGarbageCollectorGlobal", {
  periodMs: 3_600_000, // bucket: start of the UTC hour
  leaseMs: 45 * 60_000, // longer than one pass
  scope: "global", // or a project ID
  input: (run) => ({ run }),
});

// Workflow: the last step.
await this.broker.completeScheduledTask(input.run);
```

- Only one scheduler claims a bucket. A completed bucket is not started again, even after the DBOS
  history has been deleted.
- If the start is not confirmed, the lease is released, and the next tick retries the start with the
  same workflow ID.
- An attempt not marked completed before the lease expires is replaced by the next one with a new
  ID.
- Marks older than 14 days are deleted when buckets of the same task are claimed.
- The scheduler does not wait for the workflow result.

## Waiting for the result

`runWorkflow` remains allowed when the caller waits for a process it has just accepted and reads the
result before the wait finishes. If the result is needed later (after the caller restarts, by
another runtime, in the UI), its source is the domain table.

## Inventory of system services

Places where zaytra code depends on the DBOS record after a workflow finishes. They are fixed in the
migration stages of the corresponding services.

| Service          | Location                                                                       | What to do                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| apps             | `AppScheduleDispatcher` read `getWorkflowStatus` of a scheduled run            | Migrated in stage 4: the `appActivation` wrapper writes the outcome (BR-k7s2), a run without an outcome is lost after three periods (BR-v3h8) |
| events           | `EventDispatchWorkflow`, `EventSettlePageWorkflow`                             | Migrated in stage 3: outcomes in `event_delivery_outcomes`, owner by `claimed` rows                                                           |
| notifications    | `NotificationDeliveryWorkflow` waits for the provider result via `runWorkflow` | Migrated in stage 7: an open attempt for the (delivery, installation) pair blocks resending (BR-d7p2)                                         |
| notifications    | `NotificationScheduler` started cleanup with a period ID                       | Moved to `startScheduledWorkflow` in stage 7                                                                                                  |
| media            | `FileGarbageCollectorScheduler`                                                | Moved to `startScheduledWorkflow` in stage 1                                                                                                  |
| workflow-control | `WorkflowRunRepository.cleanupTerminalBefore`                                  | Replaced by history cleanup with dependency protection (`retainWorkflowHistory` of the DBOS fork, stage 2)                                    |

Synchronous `runWorkflow` calls in admin resolvers and handlers (iam, project, media, apps) wait
only for a process they have just accepted and fall under rule 3 as allowed; retrying such commands
after the history has been deleted is protected by domain idempotency (rule 4), which is checked
when each service is migrated.
