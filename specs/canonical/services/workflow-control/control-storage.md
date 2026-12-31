---
id: "wfc2"
type: feature
title: Executor observations and native recovery
service: workflow-control
implementation:
  - packages/workflow-runtime/src/module/runtimeStorage.ts
  - packages/workflow-runtime/src/registry/WorkflowRegistry.ts
  - services/workflow-control/src/repositories/InspectionRepository.ts
owners:
  - workflow-control
---

## Requirements

### BR-wfca — Executor identity and recovery

Each concurrent replica of a runtime must have a distinct executor ID. A replacement must reuse
the same ID and application version to recover interrupted work through DBOS startup. Executor
observations must never trigger recovery or transfer ownership to a different replica.

#### SC-wfck — Restart after a crash

An executor stops after a durable step. A replacement with the same ID and application version
starts. DBOS resumes the pending workflow and reuses the recorded step result.

#### SC-wfcl — Stale observation

An executor stops reporting observations. After one minute its observation is stale. An operator
can see that state without issuing a recovery command.
