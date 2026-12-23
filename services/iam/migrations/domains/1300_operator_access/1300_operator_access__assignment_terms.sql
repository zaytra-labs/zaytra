-- Up Migration
-- An assignment records why it was approved and when it stops. Only an Owner may be permanent.
ALTER TABLE iam.operator_assignment
  ADD COLUMN purpose text NOT NULL CHECK (btrim(purpose) <> '' AND length(purpose) <= 240),
  ADD COLUMN expires_at timestamptz,
  ADD CONSTRAINT operator_assignment_expiry_check CHECK (role = 'Owner' OR expires_at IS NOT NULL);

-- The access period starts at acceptance. NULL is a permanent assignment.
ALTER TABLE iam.operator_invitation
  ADD COLUMN purpose text NOT NULL CHECK (btrim(purpose) <> '' AND length(purpose) <= 240),
  ADD COLUMN access_hours integer CHECK (access_hours BETWEEN 1 AND 8760),
  ADD CONSTRAINT operator_invitation_expiry_check CHECK (role = 'Owner' OR access_hours IS NOT NULL);

-- A temporary Owner cannot be the last one: expiry runs no trigger that could keep the invariant.
-- The verification rule applies to current operators only.
CREATE OR REPLACE FUNCTION iam.guard_operator_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'auth_user' THEN
    IF NOT EXISTS (SELECT FROM iam.platform_user WHERE id = NEW.id) THEN RETURN NULL; END IF;
  END IF;
  -- A write also forces serialization failure on a stale repeatable-read snapshot.
  UPDATE iam.operator_state SET revision = revision + 1 WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing operator state'; END IF;
  IF EXISTS (SELECT FROM iam.operator_state WHERE bootstrapped_at IS NOT NULL)
    AND NOT EXISTS (
      SELECT FROM iam.operator_assignment a JOIN iam.auth_user u ON u.id = a.user_id
      WHERE a.role = 'Owner' AND a.expires_at IS NULL
        AND u.status = 'active' AND u.email_verified AND NOT u.synthetic_email
    ) THEN
    RAISE EXCEPTION 'LAST_OPERATOR_OWNER' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT FROM iam.operator_assignment a JOIN iam.auth_user u ON u.id = a.user_id
    WHERE (a.expires_at IS NULL OR a.expires_at > clock_timestamp())
      AND (NOT u.email_verified OR u.synthetic_email)
  ) THEN
    RAISE EXCEPTION 'OPERATOR_VERIFICATION_REQUIRED' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;

-- An Ops session never outlives the assignment, so every live session check enforces the expiry.
CREATE OR REPLACE FUNCTION iam.require_session_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  owner_kind text;
  access_ends timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.operator_session, NEW.operator_epoch) IS DISTINCT FROM
    (OLD.operator_session, OLD.operator_epoch) THEN
    RAISE EXCEPTION 'Session authority is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.operator_session THEN
    IF TG_OP = 'INSERT' THEN
      SELECT a.role_epoch, a.expires_at INTO STRICT NEW.operator_epoch, access_ends
        FROM iam.operator_assignment a
        JOIN iam.platform_identity u ON u.id = a.user_id
        WHERE u.realm_id = NEW.realm_id AND u.id = NEW.user_id AND u.status = 'active'
          AND u.email_verified AND NOT u.synthetic_email
          AND (a.expires_at IS NULL OR a.expires_at > clock_timestamp()) FOR SHARE OF a;
    ELSE
      SELECT a.expires_at INTO access_ends FROM iam.operator_assignment a
        WHERE a.user_id = NEW.user_id AND a.role_epoch = NEW.operator_epoch;
      -- Without the assignment of its epoch the session has already ended.
      IF NOT FOUND THEN access_ends := clock_timestamp(); END IF;
    END IF;
    -- least() ignores NULL, the expiry of a permanent assignment.
    NEW.expires_at := least(NEW.expires_at, NEW.created_at + interval '2 hours', access_ends);
  END IF;
  SELECT kind INTO owner_kind FROM iam.auth_realm WHERE id = NEW.realm_id AND enabled FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active Realm is required' USING ERRCODE = '23503';
  END IF;
  PERFORM FROM iam.auth_user WHERE (realm_id, id) = (NEW.realm_id, NEW.user_id) AND status = 'active' FOR SHARE;
  IF NOT FOUND OR
    (owner_kind = 'platform' AND NOT EXISTS (SELECT FROM iam.platform_user WHERE id = NEW.user_id)) OR
    (owner_kind = 'application' AND NOT EXISTS (SELECT FROM iam.application_user WHERE id = NEW.user_id)) THEN
    RAISE EXCEPTION 'An active identity and profile are required' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END $$;
