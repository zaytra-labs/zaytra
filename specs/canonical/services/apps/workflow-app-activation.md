---
id: "3bta"
type: feature
title: Workflow `appActivation`
status: draft
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
implementation:
  - services/apps/src/runtime/AppWorkflowActivation.ts
  - services/apps/src/runtime/AppScheduleDispatcher.ts
  - services/apps/src/runtime/AppScheduleOutcomeStore.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-k7s2 — The outcome of a scheduled run is recorded by the wrapper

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
