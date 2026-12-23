-- IAM is pre-release. Never discard an installed identity or infer a Realm from old data.
DO $guard$
DECLARE
  relation regclass;
  populated boolean;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'iam."user"',
    'iam."account"',
    'iam."session"',
    'iam."verification"',
    'iam."jwks"',
    'iam."organization_member"',
    'iam."application"',
    'iam."application_user"',
    'iam."application_registration_confirmation"',
    'iam."application_account"',
    'iam."application_auth_configuration"',
    'iam."application_auth_delivery_profile"',
    'iam."application_auth_origin"',
    'iam."application_auth_provider"',
    'iam."application_authorization_context"',
    'iam."application_headless_account_ticket"',
    'iam."application_headless_social_ticket"',
    'iam."application_jwks"',
    'iam."application_oauth_access_token"',
    'iam."application_oauth_client"',
    'iam."application_oauth_client_resource"',
    'iam."application_oauth_consent"',
    'iam."application_oauth_refresh_token"',
    'iam."application_oauth_resource"',
    'iam."application_session"',
    'iam."application_verification"'
  ]::regclass[] LOOP
    EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', relation);
    EXECUTE format('SELECT EXISTS (SELECT FROM %s)', relation) INTO populated;
    IF populated THEN
      RAISE EXCEPTION 'IAM Realm installation requires empty identity and authentication tables (%)', relation;
    END IF;
  END LOOP;
END
$guard$;

CREATE TABLE iam.auth_realm (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  kind text NOT NULL,
  application_id uuid UNIQUE REFERENCES iam.application(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  UNIQUE (id, kind),
  UNIQUE (id, application_id),
  CONSTRAINT auth_realm_owner CHECK (
    (kind = 'platform' AND application_id IS NULL) OR
    (kind = 'application' AND application_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX auth_one_platform ON iam.auth_realm(kind) WHERE kind = 'platform';

CREATE TABLE iam.auth_user (
  id text PRIMARY KEY,
  realm_id uuid NOT NULL REFERENCES iam.auth_realm(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email <> '' AND email = lower(btrim(email))),
  email_verified boolean NOT NULL DEFAULT false,
  phone_number varchar(32) CHECK (phone_number ~ '^[+][1-9][0-9]{6,14}$'),
  phone_number_verified boolean NOT NULL DEFAULT false,
  synthetic_email boolean NOT NULL DEFAULT false,
  status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  credentials_version integer NOT NULL DEFAULT 1 CHECK (credentials_version > 0),
  pending_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT phone_number_verified OR phone_number IS NOT NULL),
  UNIQUE (realm_id, id),
  UNIQUE (realm_id, email),
  UNIQUE (realm_id, phone_number)
);
CREATE INDEX auth_user_status ON iam.auth_user(realm_id, status);

CREATE TABLE iam.platform_user (
  id text PRIMARY KEY,
  realm_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'platform' CHECK (kind = 'platform'),
  first_name text,
  last_name text,
  locale varchar(10),
  avatar_file_id text,
  avatar_attachment_id text,
  CONSTRAINT platform_user_avatar_check CHECK ((avatar_file_id IS NULL) = (avatar_attachment_id IS NULL)),
  social_image text,
  UNIQUE (realm_id, id),
  FOREIGN KEY (realm_id, id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE,
  FOREIGN KEY (realm_id, kind) REFERENCES iam.auth_realm(id, kind) ON DELETE CASCADE
);

ALTER TABLE iam.user_role DROP CONSTRAINT user_role_organization_member_fk;
ALTER TABLE iam.user_role ALTER COLUMN user_id TYPE text;
ALTER TABLE iam.organization_member
  ALTER COLUMN user_id TYPE text,
  ADD CONSTRAINT member_platform_user_fk FOREIGN KEY (user_id)
    REFERENCES iam.platform_user(id) ON DELETE RESTRICT;
ALTER TABLE iam.user_role ADD CONSTRAINT user_role_organization_member_fk
  FOREIGN KEY (organization_id, user_id)
  REFERENCES iam.organization_member(organization_id, user_id) ON DELETE CASCADE;

-- Release the old composite foreign keys before converting the empty profile table.
ALTER TABLE iam.application_account DROP CONSTRAINT application_account_application_user_fk;
ALTER TABLE iam.application_oauth_access_token DROP CONSTRAINT application_oauth_access_token_user_fk;
ALTER TABLE iam.application_oauth_client DROP CONSTRAINT application_oauth_client_user_id_application_user_id_fk;
ALTER TABLE iam.application_oauth_client DROP CONSTRAINT application_oauth_client_application_user_fk;
ALTER TABLE iam.application_oauth_consent DROP CONSTRAINT application_oauth_consent_user_fk;
ALTER TABLE iam.application_oauth_refresh_token DROP CONSTRAINT application_oauth_refresh_token_user_fk;
ALTER TABLE iam.application_registration_confirmation DROP CONSTRAINT application_registration_confirmation_application_user_fk;
ALTER TABLE iam.application_session DROP CONSTRAINT application_session_application_user_fk;
ALTER TABLE iam.application_user DROP CONSTRAINT application_user_application_id_application_id_fk;
ALTER TABLE iam.application_user DROP CONSTRAINT application_user_global_user_id_user_id_fk;

ALTER TABLE iam.application_user
  DROP COLUMN application_id,
  DROP COLUMN name,
  DROP COLUMN email,
  DROP COLUMN email_verified,
  DROP COLUMN phone_number,
  DROP COLUMN phone_number_verified,
  DROP COLUMN synthetic_email,
  DROP COLUMN status,
  DROP COLUMN created_at,
  DROP COLUMN updated_at,
  ADD COLUMN realm_id uuid NOT NULL,
  ADD COLUMN kind text NOT NULL DEFAULT 'application' CHECK (kind = 'application'),
  ADD UNIQUE (realm_id, id),
  ADD UNIQUE (realm_id, global_user_id),
  ADD FOREIGN KEY (global_user_id) REFERENCES iam.platform_user(id) ON DELETE SET NULL,
  ADD FOREIGN KEY (realm_id, id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE,
  ADD FOREIGN KEY (realm_id, kind) REFERENCES iam.auth_realm(id, kind) ON DELETE CASCADE;
ALTER TABLE iam.application_user RENAME COLUMN image TO social_image;

ALTER TABLE iam.application_registration_confirmation
  ADD COLUMN realm_id uuid NOT NULL,
  ADD FOREIGN KEY (realm_id, application_id)
    REFERENCES iam.auth_realm(id, application_id) ON DELETE CASCADE,
  ADD FOREIGN KEY (realm_id, application_user_id)
    REFERENCES iam.application_user(realm_id, id) ON DELETE CASCADE;

-- Read models keep filters, joins, ordering and pagination inside a single SQL query.
CREATE VIEW iam.platform_identity AS
SELECT u.*, p.first_name, p.last_name, p.social_image AS image, p.avatar_file_id, p.locale,
       concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), '')) AS name
FROM iam.auth_user u JOIN iam.platform_user p USING (realm_id, id);

CREATE VIEW iam.application_identity AS
SELECT u.*, r.application_id, p.first_name, p.last_name, p.social_image AS image, p.global_user_id,
       concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), '')) AS name
FROM iam.auth_user u JOIN iam.application_user p USING (realm_id, id)
JOIN iam.auth_realm r ON r.id = u.realm_id;

-- A permanent singleton serializes bootstrap, assignment, blocking and address changes.
CREATE TABLE iam.operator_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  bootstrap_digest text,
  bootstrap_expires timestamptz,
  bootstrap_actor text,
  bootstrap_user text,
  bootstrapped_at timestamptz,
  revision bigint NOT NULL DEFAULT 0
);
INSERT INTO iam.operator_state DEFAULT VALUES;

CREATE TABLE iam.operator_assignment (
  user_id text PRIMARY KEY REFERENCES iam.platform_user(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role ~ '^[A-Za-z][A-Za-z0-9_.-]{0,63}$'),
  role_epoch integer GENERATED ALWAYS AS IDENTITY,
  assigned_by text NOT NULL CHECK (btrim(assigned_by) <> ''),
  assigned_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE iam.operator_invitation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL UNIQUE REFERENCES iam.platform_user(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL,
  invited_by text NOT NULL REFERENCES iam.platform_user(id) ON DELETE CASCADE,
  issuer_epoch integer NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (user_id <> invited_by)
);

CREATE FUNCTION iam.guard_operator_owner() RETURNS trigger LANGUAGE plpgsql AS $$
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
      WHERE a.role = 'Owner' AND u.status = 'active' AND u.email_verified AND NOT u.synthetic_email
    ) THEN
    RAISE EXCEPTION 'LAST_OPERATOR_OWNER' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT FROM iam.operator_assignment a JOIN iam.auth_user u ON u.id = a.user_id
    WHERE NOT u.email_verified OR u.synthetic_email
  ) THEN
    RAISE EXCEPTION 'OPERATOR_VERIFICATION_REQUIRED' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER operator_owner_guard AFTER INSERT OR DELETE OR UPDATE ON iam.operator_assignment
  FOR EACH ROW EXECUTE FUNCTION iam.guard_operator_owner();
CREATE TRIGGER operator_identity_guard AFTER UPDATE OF status, email, email_verified, synthetic_email
  ON iam.auth_user FOR EACH ROW EXECUTE FUNCTION iam.guard_operator_owner();

CREATE TABLE iam.system_mail (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  purpose text NOT NULL CHECK (purpose IN ('invitation','security','test')),
  user_id text NOT NULL REFERENCES iam.platform_user(id) ON DELETE CASCADE,
  invitation_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  CHECK ((purpose = 'invitation') = (invitation_id IS NOT NULL))
);
CREATE INDEX system_mail_pending ON iam.system_mail(next_attempt_at, id) WHERE status = 'pending';
