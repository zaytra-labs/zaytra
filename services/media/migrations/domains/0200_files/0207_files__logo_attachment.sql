-- Up Migration
-- Retain releases even when the file or its group has gone.
CREATE TABLE media.logo_attachment (
  created_at timestamptz NOT NULL DEFAULT now(),
  attachment_id text PRIMARY KEY,
  organization_id uuid NOT NULL,
  file_id uuid NOT NULL,
  released_by text UNIQUE
);
CREATE INDEX logo_attachment_active ON media.logo_attachment(file_id,organization_id)
  WHERE released_by IS NULL;
CREATE TABLE media.closed_logo_owner (
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid PRIMARY KEY
);

-- Keep the group identity after deletion so a late provisioning attempt cannot reopen it.
CREATE TABLE media.asset_group_provision (
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_type text NOT NULL,
  owner_id text NOT NULL,
  provision_id text UNIQUE,
  group_id uuid,
  closed boolean NOT NULL,
  PRIMARY KEY(owner_type,owner_id),
  CHECK (closed OR (provision_id IS NOT NULL AND group_id IS NOT NULL))
);
