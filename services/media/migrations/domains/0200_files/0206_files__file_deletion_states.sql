-- Up Migration

CREATE TABLE "media"."file_deletion_states" (
  "file_id" uuid PRIMARY KEY NOT NULL,
  "deletion_state" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
  "deletion_error_code" varchar(20),
  "last_deletion_error" text,
  "deleting_started_at" timestamp with time zone,
  "failed_at" timestamp with time zone,
  "attempt_id" uuid,
  "workflow_id" text,
  "storage_pending" boolean DEFAULT false NOT NULL,
  "generation" uuid DEFAULT gen_random_uuid() NOT NULL,
  CONSTRAINT deletion_claim CHECK (
    (deletion_state='DELETING' AND attempt_id IS NOT NULL AND workflow_id IS NOT NULL) OR
    (deletion_state<>'DELETING' AND attempt_id IS NULL AND workflow_id IS NULL AND NOT storage_pending)
  ),
  CONSTRAINT "chk_fds_error_fields_paired" CHECK ((deletion_error_code IS NULL) = (failed_at IS NULL)),
  CONSTRAINT "chk_fds_deleting_has_no_errors" CHECK (deletion_state <> 'DELETING' OR (deletion_error_code IS NULL AND failed_at IS NULL AND last_deletion_error IS NULL)),
  CONSTRAINT "chk_fds_deleting_has_started_at" CHECK (deletion_state <> 'DELETING' OR deleting_started_at IS NOT NULL),
  CONSTRAINT "chk_fds_active_has_no_deletion_fields" CHECK (deletion_state <> 'ACTIVE' OR (deleting_started_at IS NULL AND deletion_error_code IS NULL AND failed_at IS NULL AND last_deletion_error IS NULL)),
  CONSTRAINT "chk_fds_deletion_state_valid" CHECK (deletion_state IN ('ACTIVE', 'SOFT_DELETED', 'DELETING')),
  CONSTRAINT "chk_fds_deletion_error_code_valid" CHECK (deletion_error_code IS NULL OR deletion_error_code IN ('RETRYABLE', 'FATAL')),
  CONSTRAINT "file_deletion_states_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "media"."files" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX "idx_fds_gc_soft_deleted" ON "media"."file_deletion_states" USING btree ("file_id") WHERE deletion_state = 'SOFT_DELETED';

CREATE INDEX "idx_fds_gc_soft_deleted_clean" ON "media"."file_deletion_states" USING btree ("file_id") WHERE deletion_state = 'SOFT_DELETED' AND deletion_error_code IS NULL;

CREATE INDEX "idx_fds_stuck_deleting" ON "media"."file_deletion_states" USING btree ("deleting_started_at", "file_id") WHERE deletion_state = 'DELETING' AND deleting_started_at IS NOT NULL;
