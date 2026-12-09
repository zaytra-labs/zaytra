-- Up Migration Occupied scheduled task buckets of all services. Starting a bucket's workflow is
-- allowed only to the one whose insert succeeded: a repeated tick, a process restart or a second
-- scheduler do not repeat the bucket's work even after DBOS history is deleted. Rows are written by
-- `ScheduledTaskRuns` from workflow-runtime.
CREATE TABLE workflow_control.scheduled_task_run (
  task text NOT NULL,
  scope text NOT NULL,
  bucket text NOT NULL,
  state text NOT NULL CHECK (state IN ('RUNNING', 'DONE')),
  attempt integer NOT NULL DEFAULT 1 CHECK (attempt >= 0),
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz NOT NULL,
  completed_at timestamptz,
  PRIMARY KEY (task, scope, bucket)
);
CREATE INDEX scheduled_task_run_retention_idx ON workflow_control.scheduled_task_run(task, claimed_at);
