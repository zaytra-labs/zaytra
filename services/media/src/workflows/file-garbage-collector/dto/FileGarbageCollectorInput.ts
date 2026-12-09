import type { ScheduledTaskRun } from "@zaytra/service-runtime";

/** The hourly bucket occupied by the scheduler; the workflow marks it as done in its last step. */
export interface FileGarbageCollectorInput {
  readonly run: ScheduledTaskRun;
}
