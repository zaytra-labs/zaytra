---
id: "qpc1"
type: shared
title: Workflow queue admission
implementation:
  - packages/workflow-runtime/src/workflow/decorators.ts
owners:
  - service-runtime
related:
  - "[[specs/canonical/shared/durable-workflow]]"
  - "[[specs/canonical/services/workflow-control/control-storage]]"
---

## Requirements

### BR-qp10 — Verify the execution route

The runtime must verify the physical queue against the signed admission before the workflow
body runs. A direct workflow may execute on the internal DBOS recovery queue. A queued workflow
must match the signed queue.

#### SC-qp10 — Recovery preserves admission

The internal recovery queue accepts a direct command. The same queue cannot execute a command
signed for a named worker queue. A different worker queue is also rejected.
