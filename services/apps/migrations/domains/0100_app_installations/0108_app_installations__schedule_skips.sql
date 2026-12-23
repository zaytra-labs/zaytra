-- Up Migration
ALTER TABLE apps.app_installation_schedules
  ADD COLUMN last_skipped_for timestamptz,
  ADD COLUMN last_skip_reason text,
  ADD COLUMN skipped_count bigint NOT NULL DEFAULT 0;
-- Down Migration
ALTER TABLE apps.app_installation_schedules DROP COLUMN last_skipped_for,
  DROP COLUMN last_skip_reason, DROP COLUMN skipped_count;
