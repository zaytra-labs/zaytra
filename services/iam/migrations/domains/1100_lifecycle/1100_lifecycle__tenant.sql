-- Up Migration
-- deleted_at remains the release of the original M2 reservation. Suspensions and
-- the recovery window never affect that counter or overwrite project status.
ALTER TABLE iam.organization
  DROP CONSTRAINT organization_lifecycle_state_check,
  DROP CONSTRAINT organization_provisioning_state,
  ADD CONSTRAINT organization_lifecycle_state_check CHECK (lifecycle_state IN (
    'PROVISIONING','ACTIVE','CANCELLING','CANCELLED','PENDING_DELETION','PURGING','PURGED')),
  ADD CONSTRAINT organization_provisioning_state CHECK (
    provisioning = (lifecycle_state IN ('PROVISIONING','CANCELLING','CANCELLED'))
    AND (lifecycle_state <> 'CANCELLED' OR deleted_at IS NOT NULL)),
  ADD COLUMN resumed_at timestamptz,
  ADD COLUMN lifecycle_generation integer NOT NULL DEFAULT 0 CHECK (lifecycle_generation >= 0),
  ADD COLUMN request_id uuid,
  ADD COLUMN cutoff_at timestamptz,
  ADD COLUMN purge_deadline_at timestamptz,
  ADD COLUMN holds jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN suspended boolean GENERATED ALWAYS AS (
    holds @> '{"OPERATOR":{"active":true}}' OR holds @> '{"BILLING":{"active":true}}'
  ) STORED,
  ADD CHECK ((request_id IS NULL) = (cutoff_at IS NULL) AND
         (request_id IS NULL) = (purge_deadline_at IS NULL)),
  ADD CHECK (purge_deadline_at = cutoff_at + interval '720 hours'),
  ADD CHECK ((lifecycle_state IN ('PENDING_DELETION','PURGING')) = (request_id IS NOT NULL)),
  ADD CHECK (lifecycle_state <> 'PURGED' OR deleted_at IS NOT NULL);

ALTER TABLE iam.project
  ADD COLUMN lifecycle_state text NOT NULL DEFAULT 'ACTIVE'
    CHECK (lifecycle_state IN ('ACTIVE','PENDING_DELETION','PURGING','PURGED')),
  ADD COLUMN resumed_at timestamptz,
  ADD COLUMN lifecycle_generation integer NOT NULL DEFAULT 0 CHECK (lifecycle_generation >= 0),
  ADD COLUMN request_id uuid,
  ADD COLUMN cutoff_at timestamptz,
  ADD COLUMN purge_deadline_at timestamptz,
  ADD COLUMN holds jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN suspended boolean GENERATED ALWAYS AS (
    holds @> '{"OPERATOR":{"active":true}}' OR holds @> '{"BILLING":{"active":true}}'
  ) STORED,
  ADD CHECK ((request_id IS NULL) = (cutoff_at IS NULL) AND
         (request_id IS NULL) = (purge_deadline_at IS NULL)),
  ADD CHECK (purge_deadline_at = cutoff_at + interval '720 hours'),
  ADD CHECK ((lifecycle_state IN ('PENDING_DELETION','PURGING')) = (request_id IS NOT NULL)),
  ADD CHECK (lifecycle_state <> 'PURGED' OR deleted_at IS NOT NULL);

ALTER TABLE iam.project ADD CHECK (NOT (holds ? 'BILLING'));
CREATE INDEX organization_due ON iam.organization(purge_deadline_at, id) WHERE request_id IS NOT NULL;
CREATE INDEX project_due ON iam.project(purge_deadline_at, id) WHERE request_id IS NOT NULL;

-- Only the digest of the caller-scoped key is indexed. The workflow retains its
-- own effect receipts until Events has acknowledged the entire mutation.
CREATE TABLE iam.lifecycle_command (
  scoped_key text PRIMARY KEY,
  input_digest text NOT NULL,
  command_id text UNIQUE NOT NULL,
  organization_id uuid NOT NULL,
  project_id uuid,
  outcome jsonb NOT NULL,
  settled boolean NOT NULL DEFAULT false
);
CREATE INDEX lifecycle_unsettled ON iam.lifecycle_command(command_id) WHERE NOT settled;
CREATE INDEX lifecycle_command_target ON iam.lifecycle_command(organization_id,project_id);

-- A committed claim is a fence for both the initiating workflow and the
-- exact project set whose Media and final publication it must acknowledge.
CREATE TABLE iam.purge_claim (
  request_id uuid PRIMARY KEY,
  command_id text UNIQUE NOT NULL,
  projects uuid[] NOT NULL
);

CREATE TABLE iam.instance_settings (
  instance text PRIMARY KEY,
  revision integer NOT NULL,
  resumed_at timestamptz,
  maintenance boolean NOT NULL,
  settings jsonb NOT NULL,
  CHECK ((settings ->> 'maintenance')::boolean = maintenance),
  CHECK (settings ->> 'registration' IN ('OPEN','INVITE_ONLY','CLOSED'))
);
CREATE UNIQUE INDEX one_instance_settings ON iam.instance_settings ((true));
CREATE TABLE iam.instance_notice (
  id uuid PRIMARY KEY,
  subject text NOT NULL,
  body text NOT NULL,
  send_at timestamptz NOT NULL,
  recipients integer NOT NULL DEFAULT 0
);
ALTER TABLE iam.system_mail DROP CONSTRAINT system_mail_purpose_check,
  ADD COLUMN notice_id uuid REFERENCES iam.instance_notice(id),
  ADD CONSTRAINT system_mail_purpose_check CHECK (purpose IN ('invitation','security','test','notice')),
  ADD CONSTRAINT system_mail_notice CHECK ((purpose='notice') = (notice_id IS NOT NULL)),
  ADD UNIQUE(notice_id,user_id);
-- Down Migration
DELETE FROM iam.system_mail WHERE purpose='notice';
ALTER TABLE iam.system_mail DROP CONSTRAINT system_mail_purpose_check,
  DROP COLUMN notice_id,
  ADD CONSTRAINT system_mail_purpose_check CHECK (purpose IN ('invitation','security','test'));
DROP TABLE iam.instance_notice;
DROP TABLE iam.instance_settings, iam.lifecycle_command, iam.purge_claim;
ALTER TABLE iam.project DROP COLUMN lifecycle_state;
ALTER TABLE iam.project DROP COLUMN resumed_at, DROP COLUMN suspended, DROP COLUMN holds, DROP COLUMN lifecycle_generation,
  DROP COLUMN request_id, DROP COLUMN cutoff_at, DROP COLUMN purge_deadline_at;
ALTER TABLE iam.organization DROP COLUMN resumed_at, DROP COLUMN suspended, DROP COLUMN holds, DROP COLUMN lifecycle_generation,
  DROP COLUMN request_id, DROP COLUMN cutoff_at, DROP COLUMN purge_deadline_at;
ALTER TABLE iam.organization
  DROP CONSTRAINT organization_lifecycle_state_check,
  DROP CONSTRAINT organization_provisioning_state,
  ADD CONSTRAINT organization_lifecycle_state_check CHECK (
    lifecycle_state IN ('PROVISIONING','ACTIVE','CANCELLING','CANCELLED')),
  ADD CONSTRAINT organization_provisioning_state CHECK (
    provisioning = (lifecycle_state <> 'ACTIVE')
    AND (lifecycle_state <> 'CANCELLED' OR deleted_at IS NOT NULL));
