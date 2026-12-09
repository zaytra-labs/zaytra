-- Up Migration
CREATE TABLE apps.app_installation_schedules (
  installation_id uuid NOT NULL REFERENCES apps.app_installations(id) ON DELETE CASCADE,
  name text NOT NULL,
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  workflow text NOT NULL,
  interval_ms bigint NOT NULL CHECK (interval_ms >= 60000),
  generation integer NOT NULL DEFAULT 1,
  activation_marker text NOT NULL,
  paused boolean NOT NULL DEFAULT false,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  in_flight_workflow_id text,
  scheduled_for timestamptz,
  launch_generation integer,
  launch_version text,
  launch_workflow text,
  accepted_at timestamptz,
  lease_until timestamptz,
  lease_token uuid,
  last_success_at timestamptz,
  last_error_code text,
  PRIMARY KEY (installation_id, name)
);
CREATE INDEX app_schedule_due ON apps.app_installation_schedules(next_run_at) WHERE NOT paused;
