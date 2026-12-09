-- Up Migration Heartbeat changes only last_heartbeat_at. While the column is part of an index, each
-- update writes new entries into all indexes of the table; without it, and with free space on the
-- page, it becomes a HOT update. There are few live executors per application, so sorting by
-- heartbeat is cheap.
DROP INDEX "workflow_control"."executor_heartbeat_idx";

CREATE INDEX "executor_live_state_idx" ON "workflow_control"."executor" ("application_id") WHERE state IN ('CONNECTED', 'DISCONNECTED');

ALTER TABLE "workflow_control"."executor" SET (fillfactor = 80);
