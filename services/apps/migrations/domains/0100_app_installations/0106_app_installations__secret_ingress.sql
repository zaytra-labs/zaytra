-- Up Migration
-- Write-only ingress for platform-managed secrets set through Admin. The authorized request
-- stores ciphertext bound to project, App, handle, actor and name; the durable update receives only
-- the handle, so no plaintext reaches workflow input, output or history.
CREATE TABLE apps.app_secret_ingress (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  app_code text NOT NULL,
  installation_id uuid,
  actor_id text NOT NULL,
  name text NOT NULL,
  ciphertext text NOT NULL,
  expires_at timestamptz NOT NULL,
  request_key text,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_secret_ingress_consumed_check
    CHECK ((request_key IS NULL) = (consumed_at IS NULL))
);
CREATE INDEX app_secret_ingress_expiry ON apps.app_secret_ingress (project_id, expires_at)
  WHERE consumed_at IS NULL;

-- A key-generation rotation activates several staged secrets under one request key.
DROP INDEX apps.app_staged_secrets_consumption;
CREATE UNIQUE INDEX app_staged_secrets_consumption
  ON apps.app_staged_secrets (installation_id, request_key, name)
  WHERE request_key IS NOT NULL;
