-- Up Migration
CREATE TABLE operations.instance_settings (
  instance text PRIMARY KEY REFERENCES operations.setup(instance),
  desired jsonb NOT NULL,
  installed jsonb,
  confirmed_at timestamptz,
  last_error text
);
CREATE TABLE operations.instance_notice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance text NOT NULL REFERENCES operations.setup(instance),
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  send_at timestamptz NOT NULL,
  accepted_at timestamptz,
  recipients integer,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text
);
CREATE INDEX instance_notice_due ON operations.instance_notice(send_at,id)
  WHERE accepted_at IS NULL;
-- Down Migration
DROP TABLE operations.instance_notice,operations.instance_settings;
