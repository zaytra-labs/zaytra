-- Up Migration
-- The workflow registry owns command IDs. Results outlive membership, access and DBOS history.
CREATE TABLE iam.organization_update_result (
  organization_id uuid NOT NULL,
  actor_id text NOT NULL,
  command_id text NOT NULL,
  input_hash text NOT NULL,
  outcome jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (organization_id, actor_id, command_id)
);
