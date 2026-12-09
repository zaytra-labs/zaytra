/**
 * Default retention period of completed DBOS history. Configured via
 * `services.workflow-control.control_plane.retention_seconds` and the application policy; service
 * code must not depend on its value: an outcome needed after completion is stored in a domain
 * table.
 */
export const DEFAULT_HISTORY_RETENTION_SECONDS = 3_600;

/**
 * Completed history is kept for at least this period under any policy. Callers waiting for the
 * result of a queued workflow poll its record about once a second; earlier deletion would lose the
 * result between completion and the next poll (WORKFLOW_RESULT_UNAVAILABLE).
 */
export const MIN_COMPLETED_HISTORY_MS = 60_000;

/**
 * Deletion boundary of completed history for the policy period, taking the minimum window into
 * account.
 */
export function historyRetentionCutoff(nowEpochMs: number, retentionSeconds: number): number {
  return nowEpochMs - Math.max(retentionSeconds * 1000, MIN_COMPLETED_HISTORY_MS);
}
