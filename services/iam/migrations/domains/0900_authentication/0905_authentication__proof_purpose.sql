-- Proof identifiers are opaque. Do not infer the purpose of existing rows.
LOCK TABLE iam.auth_verification IN ACCESS EXCLUSIVE MODE;
DO $guard$
BEGIN
  IF EXISTS (SELECT FROM iam.auth_verification) THEN
    RAISE EXCEPTION 'Authentication proof installation requires an empty verification table';
  END IF;
END
$guard$;

ALTER TABLE iam.auth_verification
  ADD COLUMN recovery_token_hash text,
  DROP CONSTRAINT verification_binding,
  ADD CONSTRAINT verification_binding CHECK (
    purpose IS NULL OR
    (purpose IN ('email_otp', 'phone_otp') AND address IS NOT NULL
      AND (user_id IS NULL) = (credentials_version IS NULL)) OR
    (purpose IN ('change', 'verify', 'recovery') AND user_id IS NOT NULL AND address IS NOT NULL
      AND credentials_version IS NOT NULL AND (purpose <> 'change' OR session_id IS NOT NULL))
  );

DROP INDEX iam.auth_one_login_code;
CREATE UNIQUE INDEX auth_one_login_code ON iam.auth_verification(realm_id, purpose, address)
  WHERE purpose IN ('email_otp', 'phone_otp');
DROP INDEX iam.idx_application_verification_password_reset_user;
CREATE UNIQUE INDEX idx_application_verification_password_reset_user
  ON iam.auth_verification(realm_id, value) WHERE purpose = 'recovery';
CREATE UNIQUE INDEX auth_recovery_token ON iam.auth_verification(realm_id, recovery_token_hash)
  WHERE recovery_token_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION iam.invalidate_credential_proofs() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM iam.auth_verification WHERE realm_id = OLD.realm_id AND
    (user_id = OLD.id OR (purpose = 'email_otp' AND address = OLD.email)
      OR (purpose = 'phone_otp' AND address = OLD.phone_number));
  RETURN NEW;
END $$;
