-- Up Migration
CREATE TABLE apps.app_staged_secrets (
  id uuid PRIMARY KEY, installation_id uuid NOT NULL,
  organization_id uuid NOT NULL, project_id uuid NOT NULL, actor_id text NOT NULL,
  name text NOT NULL, ciphertext text NOT NULL, expires_at timestamptz NOT NULL,
  request_key text, consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_staged_secrets_expiry ON apps.app_staged_secrets(expires_at) WHERE consumed_at IS NULL;
CREATE UNIQUE INDEX app_staged_secrets_consumption ON apps.app_staged_secrets(installation_id,request_key) WHERE request_key IS NOT NULL;
