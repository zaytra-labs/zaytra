-- Up Migration

-- A rejection can reopen the trash only while it names the sole outstanding request.
-- Re-entry before a recorded outcome permanently invalidates that permission.
ALTER TABLE media.file_deletion_states
  ADD COLUMN storage_request_id uuid,
  ADD CONSTRAINT deletion_request_pending CHECK (storage_request_id IS NULL OR storage_pending),
  ADD CONSTRAINT deletion_owner CHECK (
    (deletion_state = 'DELETING' AND btrim(workflow_id) <> '' AND deleting_started_at IS NOT NULL)
    OR (deletion_state <> 'DELETING' AND deleting_started_at IS NULL)
  );

-- This is a keyset position. Its file may already have been deleted.
CREATE TABLE media.deletion_scan (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  after_started_at timestamptz,
  after_file_id uuid,
  revision bigint NOT NULL DEFAULT 0,
  CONSTRAINT deletion_scan_position CHECK ((after_started_at IS NULL) = (after_file_id IS NULL))
);

-- Down Migration

DROP TABLE media.deletion_scan;
ALTER TABLE media.file_deletion_states
  DROP CONSTRAINT deletion_owner,
  DROP CONSTRAINT deletion_request_pending,
  DROP COLUMN storage_request_id;
