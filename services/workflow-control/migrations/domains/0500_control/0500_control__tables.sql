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
