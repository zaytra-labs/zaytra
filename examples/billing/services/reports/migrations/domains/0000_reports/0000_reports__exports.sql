-- Up Migration
CREATE SCHEMA IF NOT EXISTS reports;
CREATE TABLE reports.policy_snapshots (
  scope text NOT NULL CHECK (scope = 'organization'), target text NOT NULL, snapshot jsonb NOT NULL,
  PRIMARY KEY (scope, target)
);
CREATE TABLE reports.export (
  organization_id uuid NOT NULL, actor text NOT NULL, command_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), csv text NOT NULL,
  PRIMARY KEY (organization_id, actor, command_key)
);

-- Down Migration
DROP TABLE reports.export, reports.policy_snapshots;
