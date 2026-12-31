---
id: "3bta"
type: feature
title: Workflow `appActivation`
status: verified
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
implementation:
  - services/apps/migrations/domains/0100_app_installations/0108_app_installations__schedule_skips.sql
  - services/apps/src/runtime/AppContextRunner.ts
  - services/apps/src/runtime/AppsRuntimeRouter.ts
  - services/apps/src/runtime-declaration.ts
  - services/apps/src/runtime/AppWorkflowActivation.ts
  - services/apps/src/runtime/AppScheduleDispatcher.ts
  - services/apps/src/runtime/AppScheduleOutcomeStore.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
related:
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-k7s2 — The outcome of a scheduled run is recorded by the wrapper

When live IAM admission rejects a new occurrence with `TENANT_SUSPENDED`, the scheduler
must record the skipped instant, reason and skip count separately from accepted outcomes.
Only the matching lease may release the occurrence. The next eligible tick must advance
without replaying time missed during suspension, even after a scheduler restart.

The `appActivation` wrapper, not the App code, must record the outcome of a scheduled run in the
installation's schedule row as a separate durable step: on successful completion, the success time;
on an App error, the code `APP_SCHEDULE_WORKFLOW_FAILED`; in both cases the schedule is released for
the next period. A scheduled run is identified by the identifier issued by the scheduler. The
outcome is recorded only in a row that still references this run. The scheduler must not read the
status or result of a completed workflow from the DBOS history.

#### SC-k7s2 — DBOS history deleted right after completion

An App schedule run completes successfully, and its record in the DBOS history is immediately
deleted. The schedule has already been released by the wrapper: the success time is recorded in it,
and the next period starts on time. If the App throws an error, the schedule is also released, with
the code `APP_SCHEDULE_WORKFLOW_FAILED`.

### BR-v3h8 — An accepted run without an outcome is considered lost after a deadline

A skipped occurrence must never be treated as a lost accepted run. A retry after a lost
launch acknowledgement must first reattach to an already accepted identical run. Later
suspension must not reclassify that run or prevent its outcome from being recorded.

An accepted run that has not recorded an outcome within three schedule periods (but no less than
five minutes) must be considered lost: the schedule is released with the code
`APP_SCHEDULE_OUTCOME_MISSING`, and the event goes to the log and to the metric
`zaytra.apps.schedule.outcome_missing`. Before this deadline, the scheduler must not touch the
accepted run and must not start the next period. A late outcome of a lost run must not change the
schedule.

#### SC-v3h8 — Process died before recording the outcome

A run is accepted, but the executor dies before recording the outcome, and there is no recovery.
After three periods, the scheduler releases the schedule with the code
`APP_SCHEDULE_OUTCOME_MISSING` and starts the next period. If the old run completes later, its
outcome does not change the schedule.

### BR-ts11 — An occurrence has one admission result

Each installation, schedule generation and due instant must identify a single occurrence.
Suspension must skip an unaccepted occurrence without starting an App. An admitted occurrence
must retain its original identity through acknowledgement loss and later holds.

#### SC-ts11 — Hold between acceptance and acknowledgement

A scheduler loses a launch reply and the organization is suspended. The next scheduler recovers
the accepted run without another launch. A later occurrence during the hold is recorded as
skipped. After release the next due period runs once.

### BR-tm15 — One installation activation has one schedule identity

Schedule synchronization must identify activation by the suspension instant when present, otherwise
by the installation instant. Two missing instants must share one empty marker. A database timezone
change must preserve the marker, generation and next scheduled time. An actual change of the
selected instant must advance the generation once. A launch retry must preserve the original
generation, workflow identifier and six-digit UTC `scheduledFor`.

#### SC-tm15 — Synchronization retains sub-millisecond activation changes

Two schedulers read the same active installation in UTC and Europe/Kyiv. Neither resets its
schedule. Its installation instant moves by one microsecond. Two more synchronizations advance the
generation once. After a suspension and resume the chosen instant is the suspension time.
