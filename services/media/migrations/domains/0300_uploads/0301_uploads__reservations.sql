-- Up Migration
-- Reservations outlive interrupted puts. Registration consumes the row in the file transaction.
CREATE TABLE media.upload_attempt (
  id uuid PRIMARY KEY,
  asset_group_id uuid NOT NULL REFERENCES media.asset_groups(id) ON DELETE RESTRICT,
  bucket_id uuid NOT NULL REFERENCES media.buckets(id) ON DELETE RESTRICT,
  object_key text NOT NULL,
  workflow_id text,
  content_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  abandoned boolean NOT NULL DEFAULT false,
  UNIQUE(bucket_id,object_key)
);
CREATE INDEX upload_attempt_expiry ON media.upload_attempt(expires_at,id);
CREATE INDEX upload_attempt_group ON media.upload_attempt(asset_group_id);

CREATE UNIQUE INDEX upload_attempt_worker ON media.upload_attempt(workflow_id) WHERE workflow_id IS NOT NULL AND NOT abandoned;

CREATE TABLE media.generated_upload (
  asset_group_id uuid NOT NULL REFERENCES media.asset_groups(id) ON DELETE CASCADE,
  command_key text NOT NULL,
  fingerprint text NOT NULL,
  service text NOT NULL, entity_type text NOT NULL, entity_id text NOT NULL, role text NOT NULL,
  file_id uuid NOT NULL,
  PRIMARY KEY(asset_group_id,command_key)
);
