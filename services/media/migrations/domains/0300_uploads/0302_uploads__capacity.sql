-- Up Migration
CREATE TABLE media.policy_snapshots (
  scope text NOT NULL CHECK (scope='organization'),
  target text NOT NULL,
  snapshot jsonb NOT NULL,
  PRIMARY KEY(scope,target)
);
CREATE SEQUENCE media.observation_revision;
-- A null hash is a stream with no possible object yet. The size is fixed before PUT.
ALTER TABLE media.upload_attempt
  ALTER COLUMN content_hash DROP NOT NULL,
  ADD COLUMN reserved_bytes bigint NOT NULL CHECK (reserved_bytes >= 0),
  ADD COLUMN size_bytes bigint CHECK (size_bytes > 0 AND size_bytes <= reserved_bytes);
ALTER TABLE media.s3_objects ADD COLUMN upload_attempt_id uuid UNIQUE;
CREATE INDEX asset_group_capacity ON media.asset_groups(organization_id,id);
CREATE INDEX managed_file_capacity ON media.files(asset_group_id) INCLUDE(size_bytes) WHERE provider='S3';

-- Down Migration
DROP INDEX media.managed_file_capacity, media.asset_group_capacity;
ALTER TABLE media.s3_objects DROP COLUMN upload_attempt_id;
ALTER TABLE media.upload_attempt DROP COLUMN size_bytes, DROP COLUMN reserved_bytes,
  ALTER COLUMN content_hash SET NOT NULL;
DROP SEQUENCE media.observation_revision;
DROP TABLE media.policy_snapshots;
