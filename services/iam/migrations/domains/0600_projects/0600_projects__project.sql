-- Up Migration
ALTER TABLE iam.organization ADD COLUMN provisioning boolean NOT NULL DEFAULT false;
ALTER TABLE iam.organization ADD CONSTRAINT organization_provisioning_state
  CHECK (provisioning = (lifecycle_state <> 'ACTIVE') AND (lifecycle_state <> 'CANCELLED' OR deleted_at IS NOT NULL));
CREATE TYPE iam.project_status AS ENUM ('active', 'inactive');

CREATE TABLE iam.project (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES iam.organization(id),
  name varchar(63) NOT NULL,
  display_name varchar(255) NOT NULL,
  status iam.project_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT project_name_format_check CHECK (length(name) >= 3 AND name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT project_display_name_not_blank_check CHECK (btrim(display_name) <> '')
);
CREATE UNIQUE INDEX project_name_key ON iam.project(name) WHERE deleted_at IS NULL;
CREATE INDEX project_org_page ON iam.project(organization_id, created_at, id) WHERE deleted_at IS NULL;
