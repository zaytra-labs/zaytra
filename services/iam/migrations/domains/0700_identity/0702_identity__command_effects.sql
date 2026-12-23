-- Up Migration
ALTER TABLE iam.organization ADD COLUMN logo_attachment_id text,
  ADD CONSTRAINT organization_logo_pair CHECK ((logo_id IS NULL) = (logo_attachment_id IS NULL));
ALTER TABLE iam.organization_update_result
  ADD COLUMN media_settled_at timestamptz,
  ADD COLUMN event_accepted_at timestamptz;
CREATE TABLE iam.command_result (
  created_at timestamptz NOT NULL DEFAULT now(),
  command_id text NOT NULL,
  operation text NOT NULL,
  input_hash text NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (command_id, operation)
);

-- An intent is durable before Media is contacted. Cancellation fences late writers.
CREATE TABLE iam.organization_logo_preparation (
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL,
  actor_id text NOT NULL,
  command_id text NOT NULL,
  input_hash text NOT NULL,
  file_id uuid NOT NULL,
  attachment_id text NOT NULL UNIQUE,
  cancelled_at timestamptz,
  released_at timestamptz,
  PRIMARY KEY (organization_id,actor_id,command_id),
  CHECK (released_at IS NULL OR cancelled_at IS NOT NULL)
);
