-- Up Migration
-- Provider request state supplies this value at session creation. Enrollment
-- never upgrades the original password session into an authorized session.
ALTER TABLE iam.auth_session ADD COLUMN factor_state text NOT NULL DEFAULT 'primary'
  CHECK (factor_state IN ('primary', 'setup', 'verified'));

CREATE FUNCTION iam.keep_session_factor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.factor_state IS DISTINCT FROM OLD.factor_state THEN
    RAISE EXCEPTION 'Session factor evidence is immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_factor_immutable BEFORE UPDATE OF factor_state ON iam.auth_session
  FOR EACH ROW EXECUTE FUNCTION iam.keep_session_factor();
