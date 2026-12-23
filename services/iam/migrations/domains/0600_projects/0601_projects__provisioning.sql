-- Up Migration
ALTER TABLE iam.project ADD COLUMN provisioning boolean NOT NULL DEFAULT false;
