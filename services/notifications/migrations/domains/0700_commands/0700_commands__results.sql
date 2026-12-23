-- Up Migration
CREATE TABLE notifications.command_result (
  created_at timestamptz NOT NULL DEFAULT now(),
  command_id text NOT NULL,
  operation text NOT NULL,
  input_hash text NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (command_id, operation)
);
