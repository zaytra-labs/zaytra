-- Durable handoff. The reference is public within the delivery pipeline. Only IAM
-- holds the authenticated envelope, and no row outlives its verification.
ALTER TABLE iam.auth_verification ADD COLUMN continuation_hash text;
CREATE TABLE iam.auth_delivery (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  realm_id uuid NOT NULL,
  verification_id text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('verify','change','recovery','email_otp','phone_otp')),
  envelope text NOT NULL CHECK (envelope LIKE 'iam-auth-keyring.v1.%'),
  key_version integer NOT NULL CHECK (key_version > 0),
  CONSTRAINT auth_delivery_envelope_version_check CHECK (split_part(envelope, '.', 3) = key_version::text),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  project_id uuid,
  delivery_id uuid UNIQUE,
  forwarded_at timestamptz,
  UNIQUE (realm_id, verification_id),
  FOREIGN KEY (realm_id, verification_id)
    REFERENCES iam.auth_verification(realm_id, id) ON DELETE CASCADE
);
CREATE INDEX auth_delivery_due ON iam.auth_delivery(next_attempt_at) WHERE forwarded_at IS NULL;
CREATE INDEX auth_delivery_expiration ON iam.auth_delivery(expires_at);
CREATE UNIQUE INDEX auth_one_login_code ON iam.auth_verification(realm_id, identifier)
  WHERE identifier LIKE 'phone-number-otp-%' OR identifier LIKE 'sign-in-otp-%';

-- Applies to direct IAM changes, password reset and provider writes. A retained
-- session is still valid, but no proof issued for the previous credentials is.
CREATE FUNCTION iam.invalidate_credential_proofs() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM iam.auth_verification WHERE realm_id = OLD.realm_id AND
    (user_id = OLD.id OR identifier = 'sign-in-otp-' || OLD.email
      OR identifier = 'phone-number-otp-' || OLD.phone_number);
  RETURN NEW;
END $$;
CREATE TRIGGER invalidate_credential_proofs AFTER UPDATE ON iam.auth_user
  FOR EACH ROW WHEN (OLD.credentials_version <> NEW.credentials_version)
  EXECUTE FUNCTION iam.invalidate_credential_proofs();

-- Sign-out also cancels a pending change bound to the deleted session. The FK
-- removes its proof. A newer change bound to a different session must survive.
CREATE FUNCTION iam.cancel_session_email_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE iam.auth_user SET pending_email = NULL
  WHERE realm_id = OLD.realm_id AND id = OLD.user_id AND pending_email IS NOT NULL
    AND NOT EXISTS (SELECT FROM iam.auth_verification v WHERE v.realm_id = OLD.realm_id
      AND v.user_id = OLD.user_id AND v.purpose = 'change' AND v.session_id <> OLD.id);
  RETURN OLD;
END $$;
CREATE TRIGGER cancel_session_email_change AFTER DELETE ON iam.auth_session
  FOR EACH ROW WHEN (pg_trigger_depth() = 0)
  EXECUTE FUNCTION iam.cancel_session_email_change();

-- An account link navigation cannot outlive the access grant that issued it.
ALTER TABLE iam.auth_headless_account_ticket
  ADD COLUMN grant_id uuid NOT NULL,
  ADD COLUMN token_expires_at timestamptz NOT NULL,
  ADD FOREIGN KEY (realm_id, grant_id) REFERENCES iam.oauth_grant(realm_id,id) ON DELETE CASCADE;
CREATE INDEX idx_application_headless_account_ticket_grant
  ON iam.auth_headless_account_ticket(realm_id, grant_id);
