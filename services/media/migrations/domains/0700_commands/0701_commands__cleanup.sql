-- Up Migration
-- Keep the acknowledgement independently of the deleted file and group.
CREATE TABLE media.deletion_receipt (
  file_id uuid PRIMARY KEY,
  generation uuid NOT NULL,
  asset_group_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  owner_type text NOT NULL,
  owner_id text NOT NULL,
  workflow_id text NOT NULL,
  application_sequence bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  accepted_at timestamptz
);
CREATE INDEX pending_media_cleanup ON media.deletion_receipt(asset_group_id,created_at)
  WHERE accepted_at IS NULL;

-- An operator can acknowledge a repaired failure on a closed owner without
-- reopening admission. The timestamp prevents clearing a later rejection.
CREATE FUNCTION media.clear_closed_failure(
  target_group uuid, target_file uuid, expected_generation uuid, expected_failure timestamptz
) RETURNS boolean LANGUAGE sql AS $$
  WITH cleared AS (
    UPDATE media.file_deletion_states d SET deletion_error_code=NULL, last_deletion_error=NULL, failed_at=NULL
    FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
    WHERE g.id=target_group AND g.closing AND f.id=target_file AND f.deleted_at IS NOT NULL
      AND d.file_id=f.id AND d.generation=expected_generation AND d.failed_at=expected_failure
      AND d.deletion_state='SOFT_DELETED' AND d.deletion_error_code='FATAL' AND NOT d.storage_pending
    RETURNING d.file_id
  ) SELECT EXISTS (SELECT FROM cleared);
$$;
REVOKE EXECUTE ON FUNCTION media.clear_closed_failure(uuid,uuid,uuid,timestamptz) FROM PUBLIC;

CREATE TABLE media.profile_deletion_receipt (
  file_id uuid PRIMARY KEY,
  generation uuid NOT NULL,
  asset_group_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
