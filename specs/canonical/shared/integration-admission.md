---
id: "b4ad"
type: shared
title: Integration mutation admission
status: verified
owners:
  - service-runtime
  - operations
  - iam
related:
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
  - "[[specs/canonical/shared/runtime-horizontal-scaling]]"
implementation:
  - packages/workflow-runtime/src/registry/IntegrationAdmission.ts
  - packages/workflow-runtime/src/registry/WorkflowRegistry.ts
  - packages/workflow-runtime/src/module/runtimeStorage.ts
  - packages/workflow-runtime/src/module/initializeWorkflowDatabase.ts
  - packages/workflow-runtime/src/core/types.ts
  - packages/service-config/src/schema.ts
  - packages/service-runtime/src/broker/dispatchIntegrationMutation.ts
  - packages/service-runtime/src/platform.ts
  - services/bootstrap/src/main.ts
  - services/iam/src/workflows/lifecycle/DispatchHoldGlobalWorkflow.ts
  - services/operations/src/workflows/dispatch-assignment-global/DispatchAssignmentGlobalWorkflow.ts
  - services/iam/src/services/lifecycle/commands.ts
  - services/operations/src/actions.ts
---

## Requirements

### BR-b4pr — One admission budget across replicas

All configured service callers of `operations.applyEntitlements`, `iam.setHold` and `iam.clearHold`
must share one limit across organizations and replicas. Pending dispatch, queued and running
mutations must consume one durable permit each. A full budget must keep the next action on a durable
background retry with backoff, without a database transaction or an aggregate worker. The budget
must not reserve idle slots or change the shared queue limits.

A process that dispatches these actions must refuse to start when its workflow admission secret is
missing, shorter than 32 characters or an unresolved placeholder.

#### SC-b4pr — A shared budget fills

In a deployment without an operator web server, concurrent requests to IAM and Operations through
two replicas fill eight permits. Built-in Billing and project integrations draw from this same
budget. A ninth waits. Enabling the Ops host and recording an operator sign-in in Audit leave the
eight permits unchanged.

Repeating an admitted request reuses its permit. Changing its payload fails immediately. One
confirmed outcome allows exactly one further admission.

### BR-b4re — Interrupted dispatch and settlement

A permit must bind its authenticated command identity and digest to one deterministic workflow.
Dispatch recovery must resume an interrupted start under that identity and join an accepted child
after acknowledgement loss. Timeouts and restarts must not free a permit. Confirmed completion or
definitive rejection must settle it exactly once. Recovery must reconcile terminal children even if
the original worker stopped before recording completion.

#### SC-b4re — Dispatcher restart

A worker stops after claiming a permit. Another resumes its enqueue and loses the reply. The
dispatcher retrieves the same child and waits for completion. Two settlement attempts leave no
pending permit and execute the mutation once.
