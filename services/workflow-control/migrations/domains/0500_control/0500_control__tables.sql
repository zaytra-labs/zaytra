-- Up Migration
-- The name unambiguously addresses the application in the SDK WebSocket URL.
CREATE UNIQUE INDEX application_wire_name_idx ON workflow_control.application(name);
CREATE TABLE workflow_control.credential (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES workflow_control.application(id),
  digest text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz
);
CREATE TABLE workflow_control.control_node (
  id uuid PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
ALTER TABLE workflow_control.executor ADD COLUMN owner_node_id uuid REFERENCES workflow_control.control_node(id);
-- Bounded transport: data is not logged, processing starts only on NOTIFY.
-- Records are not scanned for redelivery and are deleted by deadline.
CREATE UNLOGGED TABLE workflow_control.transport_request (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL,
  command jsonb NOT NULL,
  executor_incarnation_id uuid NOT NULL,
  owner_node_id uuid NOT NULL,
  requester_node_id uuid NOT NULL,
  deadline timestamptz NOT NULL,
  taken boolean NOT NULL DEFAULT false,
  completed boolean NOT NULL DEFAULT false,
  response jsonb,
  error text
);
CREATE INDEX transport_request_deadline_idx ON workflow_control.transport_request(deadline);
-- Audit is not an execution log; a missing result proves nothing.
CREATE TABLE workflow_control.request_audit (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES workflow_control.application(id),
  actor text NOT NULL,
  project_id text,
  command jsonb NOT NULL,
  comment text,
  response jsonb,
  transport_error text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz
);
CREATE INDEX request_audit_application_idx ON workflow_control.request_audit(application_id,id);
CREATE INDEX request_audit_retention_idx ON workflow_control.request_audit(created_at);
CREATE TABLE workflow_control.application_policy (
  application_id uuid PRIMARY KEY REFERENCES workflow_control.application(id),
  retention_seconds integer CHECK (retention_seconds > 0),
  retention_batch_size integer NOT NULL DEFAULT 500 CHECK (retention_batch_size BETWEEN 1 AND 10000),
  workflow_timeout_seconds integer CHECK (workflow_timeout_seconds > 0),
  interval_seconds integer NOT NULL DEFAULT 300 CHECK (interval_seconds >= 10),
  next_run_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  alert_pending_threshold integer CHECK (alert_pending_threshold >= 0),
  target_queue_depth integer CHECK (target_queue_depth > 0),
  min_executors integer NOT NULL DEFAULT 1 CHECK (min_executors >= 0),
  max_executors integer NOT NULL DEFAULT 10 CHECK (max_executors >= min_executors),
  observation jsonb NOT NULL DEFAULT '{}'::jsonb
);
