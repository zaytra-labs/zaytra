import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Repository } from "../repositories/Repository.js";

/** Launch IDs minted by `AppScheduleDispatcher`; only such workflows own a schedule row. */
export const APP_SCHEDULE_WORKFLOW_ID_PREFIX = "app-schedule:";

export const APP_SCHEDULE_WORKFLOW_FAILED = "APP_SCHEDULE_WORKFLOW_FAILED";

export function isAppScheduleWorkflowId(workflowId: string | undefined): workflowId is string {
  return workflowId?.startsWith(APP_SCHEDULE_WORKFLOW_ID_PREFIX) ?? false;
}

export interface AppScheduleOutcomeRecorder {
  /**
   * Releases the schedule that launched `workflowId` and records how the launch ended. DBOS
   * history of a finished workflow is not kept, so this row is the only outcome the dispatcher
   * reads. The outcome lease set at acceptance is dropped too, so the next period is not held back
   * by it. A dispatcher still holding the claim keeps its lease token and finishes with its own
   * update. A launch that no longer owns the row (released as lost, superseded) changes nothing.
   */
  record(workflowId: string, errorCode: string | null): Promise<void>;
}

@Injectable()
export class AppScheduleOutcomeStore implements AppScheduleOutcomeRecorder {
  constructor(@Inject(Repository) private readonly repository: Repository) {}

  async record(workflowId: string, errorCode: string | null): Promise<void> {
    await this.repository.db.execute(sql`
      UPDATE apps.app_installation_schedules SET in_flight_workflow_id = NULL, accepted_at = NULL,
        lease_until = NULL,
        last_success_at = CASE WHEN ${errorCode}::text IS NULL THEN now() ELSE last_success_at END,
        last_error_code = ${errorCode}
      WHERE in_flight_workflow_id = ${workflowId}
    `);
  }
}
