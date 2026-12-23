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

DROP TRIGGER application_auth_configuration_after_application_insert ON iam.application;
DROP TRIGGER application_auth_configuration_after_application_id_update ON iam.application;
DROP TRIGGER application_auth_configuration_after_configuration_delete ON iam.application_auth_configuration;
DROP FUNCTION iam.assert_application_auth_configuration_exists();
DROP TRIGGER application_auth_configuration_resource_immutable ON iam.application_auth_configuration;
DROP FUNCTION iam.prevent_application_auth_resource_update();
ALTER TABLE iam.application_auth_configuration
  ALTER COLUMN resource DROP NOT NULL,
  DROP CONSTRAINT application_auth_configuration_resource_check,
  DROP COLUMN revision, DROP COLUMN realm_enabled;
ALTER TABLE iam.application_account DROP CONSTRAINT application_account_application_id_application_id_fk;
ALTER TABLE iam.application_auth_configuration DROP CONSTRAINT application_auth_configuration_application_id_application_id_fk;
ALTER TABLE iam.application_auth_delivery_profile DROP CONSTRAINT application_auth_delivery_profile_application_id_application_id;
ALTER TABLE iam.application_auth_origin DROP CONSTRAINT application_auth_origin_application_id_application_id_fk;
ALTER TABLE iam.application_auth_provider DROP CONSTRAINT application_auth_provider_application_id_application_id_fk;
ALTER TABLE iam.application_authorization_context DROP CONSTRAINT application_authorization_context_application_id_application_id;
ALTER TABLE iam.application_headless_account_ticket DROP CONSTRAINT application_headless_account_ticket_application_id_application_;
ALTER TABLE iam.application_headless_social_ticket DROP CONSTRAINT application_headless_social_ticket_application_id_application_i;
ALTER TABLE iam.application_jwks DROP CONSTRAINT application_jwks_application_id_application_id_fk;
ALTER TABLE iam.application_oauth_access_token DROP CONSTRAINT application_oauth_access_token_application_id_application_id_fk;
ALTER TABLE iam.application_oauth_client DROP CONSTRAINT application_oauth_client_application_id_application_id_fk;
ALTER TABLE iam.application_oauth_client_resource DROP CONSTRAINT application_oauth_client_resource_application_id_application_id;
ALTER TABLE iam.application_oauth_consent DROP CONSTRAINT application_oauth_consent_application_id_application_id_fk;
ALTER TABLE iam.application_oauth_refresh_token DROP CONSTRAINT application_oauth_refresh_token_application_id_application_id_f;
ALTER TABLE iam.application_oauth_resource DROP CONSTRAINT application_oauth_resource_application_id_application_id_fk;
ALTER TABLE iam.application_session DROP CONSTRAINT application_session_application_id_application_id_fk;
ALTER TABLE iam.application_verification DROP CONSTRAINT application_verification_application_id_application_id_fk;

ALTER TABLE iam.application_account RENAME TO auth_account;
ALTER TABLE iam.auth_account RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_account ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_auth_configuration RENAME TO auth_configuration;
ALTER TABLE iam.auth_configuration RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_configuration ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_auth_delivery_profile RENAME TO auth_delivery_profile;
ALTER TABLE iam.auth_delivery_profile RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_delivery_profile ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_auth_origin RENAME TO auth_origin;
ALTER TABLE iam.auth_origin RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_origin ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_auth_provider RENAME TO auth_provider;
ALTER TABLE iam.auth_provider RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_provider ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_authorization_context RENAME TO auth_authorization_context;
ALTER TABLE iam.auth_authorization_context RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_authorization_context ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_headless_account_ticket RENAME TO auth_headless_account_ticket;
ALTER TABLE iam.auth_headless_account_ticket RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_headless_account_ticket ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_headless_social_ticket RENAME TO auth_headless_social_ticket;
ALTER TABLE iam.auth_headless_social_ticket RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_headless_social_ticket ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_jwks RENAME TO auth_jwks;
ALTER TABLE iam.auth_jwks RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_jwks ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_oauth_access_token RENAME TO oauth_access_token;
ALTER TABLE iam.oauth_access_token RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.oauth_access_token ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_oauth_client RENAME TO oauth_client;
ALTER TABLE iam.oauth_client RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.oauth_client ADD COLUMN enable_end_session boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX oauth_client_realm_unique ON iam.oauth_client(realm_id, resource_audience);
ALTER TABLE iam.oauth_client DROP CONSTRAINT application_oauth_client_resource_fk,
  ADD UNIQUE (realm_id, client_id, resource_audience);
ALTER TABLE iam.auth_authorization_context DROP CONSTRAINT application_authorization_context_resource_fk,
  ADD CONSTRAINT application_authorization_context_resource_fk FOREIGN KEY (realm_id,client_id,resource)
    REFERENCES iam.oauth_client(realm_id,client_id,resource_audience) ON DELETE CASCADE;
ALTER TABLE iam.oauth_client ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_oauth_client_resource RENAME TO oauth_client_resource;
ALTER TABLE iam.oauth_client_resource RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.oauth_client_resource ADD FOREIGN KEY (realm_id,client_id,resource_id) REFERENCES iam.oauth_client(realm_id,client_id,resource_audience) ON DELETE CASCADE;
ALTER TABLE iam.oauth_client_resource ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_oauth_consent RENAME TO oauth_consent;
ALTER TABLE iam.oauth_consent RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.oauth_consent ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_oauth_refresh_token RENAME TO oauth_refresh_token;
ALTER TABLE iam.oauth_refresh_token RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.oauth_refresh_token ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_oauth_resource RENAME TO oauth_resource;
ALTER TABLE iam.oauth_resource RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.oauth_resource ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_session RENAME TO auth_session;
ALTER TABLE iam.auth_session RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_session
  ADD COLUMN operator_epoch integer,
  ADD COLUMN operator_session boolean NOT NULL DEFAULT false,
  ADD CHECK (operator_session = (operator_epoch IS NOT NULL));
ALTER TABLE iam.auth_session ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

ALTER TABLE iam.application_verification RENAME TO auth_verification;
ALTER TABLE iam.auth_verification RENAME COLUMN application_id TO realm_id;
ALTER TABLE iam.auth_verification ADD FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;

CREATE VIEW iam.application_policy AS
SELECT r.application_id, r.enabled AS realm_enabled, r.revision, c.*
FROM iam.auth_configuration c JOIN iam.auth_realm r ON c.realm_id = r.id
WHERE r.kind = 'application';

ALTER TABLE iam.auth_account ADD FOREIGN KEY (realm_id, user_id)
  REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;
ALTER TABLE iam.auth_session
  ADD FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE,
  ADD UNIQUE (realm_id, id, user_id);
ALTER TABLE iam.auth_jwks
  DROP CONSTRAINT application_jwks_private_key_ciphertext_check,
  ALTER COLUMN private_key_key_version DROP NOT NULL,
  ADD CONSTRAINT jwks_private_key_encoding CHECK (private_key_key_version IS NULL OR
    (private_key LIKE 'iam-auth-keyring.v1.%' AND split_part(private_key, '.', 3) = private_key_key_version::text));
ALTER TABLE iam.auth_verification
  ADD COLUMN purpose text,
  ADD COLUMN user_id text,
  ADD COLUMN address text,
  ADD COLUMN credentials_version integer,
  ADD COLUMN session_id text,
  ADD COLUMN consumed_at timestamptz,
  ADD FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE,
  ADD FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id) ON DELETE CASCADE,
  ADD CONSTRAINT verification_owner CHECK (session_id IS NULL OR user_id IS NOT NULL),
  ADD CONSTRAINT verification_binding CHECK (purpose IS NULL OR (
    purpose IN ('change', 'verify', 'recovery') AND user_id IS NOT NULL AND address IS NOT NULL
    AND credentials_version IS NOT NULL AND (purpose <> 'change' OR session_id IS NOT NULL)));
CREATE INDEX auth_verification_owner ON iam.auth_verification(realm_id, user_id, purpose);

ALTER TABLE iam.oauth_client
  ADD CONSTRAINT oauth_client_realm_id_user_id_fkey
    FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE SET NULL (user_id);
ALTER TABLE iam.oauth_consent
  ALTER COLUMN user_id SET NOT NULL,
  ADD FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE,
  ADD UNIQUE (realm_id, id, client_id, user_id);

CREATE TABLE iam.oauth_grant (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  realm_id uuid NOT NULL REFERENCES iam.auth_realm(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  user_id text NOT NULL,
  session_id text REFERENCES iam.auth_session(id) ON DELETE SET NULL,
  authorization_code_id text NOT NULL,
  consent_id text,
  resources text[] NOT NULL,
  scopes text[] NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (realm_id, id),
  CHECK (session_id IS NOT NULL OR revoked_at IS NOT NULL),
  UNIQUE (realm_id, client_id, authorization_code_id),
  UNIQUE (realm_id, id, client_id, user_id, authorization_code_id),
  UNIQUE (realm_id, id, session_id),
  FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE,
  FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE,
  FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id),
  FOREIGN KEY (realm_id, consent_id, client_id, user_id)
    REFERENCES iam.oauth_consent(realm_id, id, client_id, user_id) ON DELETE CASCADE
);
CREATE INDEX oauth_grant_expiry ON iam.oauth_grant(expires_at);
CREATE INDEX oauth_grant_session ON iam.oauth_grant(realm_id, user_id, session_id);


ALTER TABLE iam.oauth_refresh_token
  ADD COLUMN grant_id uuid NOT NULL,
  ALTER COLUMN authorization_code_id SET NOT NULL,
  DROP CONSTRAINT application_oauth_refresh_token_session_scope_fk,
  ADD FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id),
  ADD FOREIGN KEY (realm_id, grant_id, client_id, user_id, authorization_code_id)
    REFERENCES iam.oauth_grant(realm_id, id, client_id, user_id, authorization_code_id) ON DELETE CASCADE,
  ADD FOREIGN KEY (realm_id, grant_id, session_id) REFERENCES iam.oauth_grant(realm_id, id, session_id);

ALTER TABLE iam.oauth_access_token
  ADD COLUMN grant_id uuid NOT NULL,
  ALTER COLUMN authorization_code_id SET NOT NULL,
  DROP CONSTRAINT application_oauth_access_token_session_scope_fk,
  ADD FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id),
  ADD FOREIGN KEY (realm_id, grant_id, client_id, user_id, authorization_code_id)
    REFERENCES iam.oauth_grant(realm_id, id, client_id, user_id, authorization_code_id) ON DELETE CASCADE,
  ADD FOREIGN KEY (realm_id, grant_id, session_id) REFERENCES iam.oauth_grant(realm_id, id, session_id);
ALTER TABLE iam.oauth_refresh_token
  RENAME COLUMN token TO token_hash;
ALTER TABLE iam.oauth_refresh_token
  ADD COLUMN predecessor_id text,
  ADD COLUMN end_reason text,
  ADD CONSTRAINT refresh_end_reason CHECK (end_reason IN ('rotated', 'consumed', 'revoked', 'replay', 'session', 'policy', 'disabled')),
  ADD CONSTRAINT refresh_end CHECK ((revoked IS NULL) = (end_reason IS NULL)),
  ADD UNIQUE (realm_id, id, grant_id),
  ADD FOREIGN KEY (realm_id, predecessor_id, grant_id)
    REFERENCES iam.oauth_refresh_token(realm_id, id, grant_id),
  ADD CHECK (predecessor_id IS DISTINCT FROM id);
CREATE UNIQUE INDEX oauth_refresh_one_active ON iam.oauth_refresh_token(realm_id, grant_id)
  WHERE revoked IS NULL;
CREATE UNIQUE INDEX oauth_refresh_one_successor ON iam.oauth_refresh_token(realm_id, predecessor_id)
  WHERE predecessor_id IS NOT NULL;

ALTER TABLE iam.oauth_access_token
  ALTER COLUMN user_id SET NOT NULL,
  ADD UNIQUE (realm_id, id),
  DROP CONSTRAINT application_oauth_access_token_refresh_fk,
  ADD FOREIGN KEY (realm_id, refresh_id, grant_id)
    REFERENCES iam.oauth_refresh_token(realm_id, id, grant_id) ON DELETE CASCADE;

CREATE FUNCTION iam.guard_refresh_lineage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked IS NOT NULL AND
     (NEW.revoked IS DISTINCT FROM OLD.revoked OR NEW.end_reason IS DISTINCT FROM OLD.end_reason) THEN
    RAISE EXCEPTION 'Refresh completion is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.revoked IS NOT NULL AND NEW.end_reason IS NULL THEN NEW.end_reason := 'revoked'; END IF;
  IF (OLD.realm_id, OLD.grant_id, OLD.predecessor_id, OLD.id, OLD.token_hash)
    IS DISTINCT FROM (NEW.realm_id, NEW.grant_id, NEW.predecessor_id, NEW.id, NEW.token_hash) THEN
    RAISE EXCEPTION 'Refresh token ownership is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refresh_lineage BEFORE UPDATE ON iam.oauth_refresh_token
  FOR EACH ROW EXECUTE FUNCTION iam.guard_refresh_lineage();

ALTER TABLE iam.auth_authorization_context
  ADD UNIQUE (realm_id, id),
  ADD COLUMN secret_key_version integer NOT NULL;
ALTER TABLE iam.auth_headless_social_ticket
  DROP CONSTRAINT application_headless_social_ticket_context_id_fk,
  ADD FOREIGN KEY (realm_id, context_id) REFERENCES iam.auth_authorization_context(realm_id, id) ON DELETE CASCADE;
ALTER TABLE iam.auth_headless_account_ticket
  DROP CONSTRAINT application_headless_account_ticket_session_fk,
  ADD FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id) ON DELETE CASCADE,
  ADD FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;

DROP TABLE iam.account, iam.session, iam.verification, iam.jwks, iam."user";

-- Require the full aggregate at commit, including service-linked provisioning.
CREATE FUNCTION iam.require_application_realm() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid;
BEGIN
  IF TG_TABLE_NAME = 'application' THEN
    target := NEW.id;
  ELSIF TG_TABLE_NAME = 'auth_realm' THEN
    target := OLD.application_id;
  ELSE
    SELECT application_id INTO target FROM iam.auth_realm WHERE id = OLD.realm_id;
  END IF;
  IF EXISTS (SELECT FROM iam.application WHERE id = target)
    AND NOT EXISTS (SELECT FROM iam.application_policy WHERE application_id = target) THEN
    RAISE EXCEPTION 'Application requires a Realm and authentication policy' USING ERRCODE = '23503';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER application_requires_realm AFTER INSERT OR UPDATE OF id ON iam.application
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.require_application_realm();
CREATE CONSTRAINT TRIGGER application_realm_required AFTER DELETE ON iam.auth_realm
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.require_application_realm();
CREATE CONSTRAINT TRIGGER application_policy_required AFTER DELETE ON iam.auth_configuration
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.require_application_realm();

CREATE FUNCTION iam.check_realm_resource() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'oauth_client' THEN
    IF NOT EXISTS (
      SELECT FROM iam.auth_realm r WHERE r.id = NEW.realm_id AND (
        (r.kind = 'platform' AND (NEW.client_id, NEW.resource_audience) IN
          (('zaytra-admin','urn:zaytra:admin'), ('zaytra-ops','urn:zaytra:ops')))
        OR (r.kind = 'application' AND NEW.resource_audience = 'urn:zaytra:application:' || r.application_id::text)
      )
    ) THEN RAISE EXCEPTION 'Invalid client resource' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
  END IF;
  -- Platform resources belong to clients. Only application policies own a fixed resource.
  IF (TG_OP = 'UPDATE' AND (OLD.realm_id, OLD.resource) IS DISTINCT FROM (NEW.realm_id, NEW.resource))
    OR NOT EXISTS (SELECT FROM iam.auth_realm r WHERE r.id = NEW.realm_id AND NEW.resource IS NOT DISTINCT FROM
      CASE WHEN r.kind = 'platform' THEN NULL ELSE 'urn:zaytra:application:' || r.application_id::text END)
  THEN
    RAISE EXCEPTION 'Invalid or changed Realm resource' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER client_resource BEFORE INSERT OR UPDATE OF realm_id, client_id, resource_audience
  ON iam.oauth_client FOR EACH ROW EXECUTE FUNCTION iam.check_realm_resource();
CREATE TRIGGER realm_resource BEFORE INSERT OR UPDATE OF realm_id, resource ON iam.auth_configuration
  FOR EACH ROW EXECUTE FUNCTION iam.check_realm_resource();

CREATE FUNCTION iam.protect_realm() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.id, OLD.application_id, OLD.kind) IS DISTINCT FROM (NEW.id, NEW.application_id, NEW.kind) THEN
    RAISE EXCEPTION 'Realm ownership is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.revision < OLD.revision THEN
    RAISE EXCEPTION 'Realm revision cannot decrease' USING ERRCODE = '23514';
  END IF;
  IF OLD.enabled AND NOT NEW.enabled THEN
    UPDATE iam.oauth_grant SET revoked_at = now() WHERE realm_id = OLD.id AND revoked_at IS NULL;
    UPDATE iam.oauth_refresh_token SET revoked = now(), end_reason = 'disabled'
      WHERE realm_id = OLD.id AND revoked IS NULL;
    DELETE FROM iam.oauth_access_token WHERE realm_id = OLD.id;
    DELETE FROM iam.auth_authorization_context WHERE realm_id = OLD.id;
    DELETE FROM iam.auth_verification WHERE realm_id = OLD.id;
    DELETE FROM iam.auth_session WHERE realm_id = OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_realm BEFORE UPDATE ON iam.auth_realm FOR EACH ROW EXECUTE FUNCTION iam.protect_realm();

CREATE FUNCTION iam.archive_realm() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE iam.auth_realm SET enabled = false, revision = revision + 1
    WHERE application_id = NEW.id AND enabled;
  RETURN NEW;
END $$;
CREATE TRIGGER archive_realm AFTER UPDATE OF deleted_at ON iam.application
  FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION iam.archive_realm();

-- Invalidate the authorization while the original sid still identifies every
-- grant. PostgreSQL then clears only the nullable sid on retained history.
CREATE FUNCTION iam.close_session_grants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE iam.oauth_grant SET revoked_at = now()
    WHERE realm_id = OLD.realm_id AND user_id = OLD.user_id AND session_id = OLD.id AND revoked_at IS NULL;
  UPDATE iam.oauth_refresh_token SET revoked = now(), end_reason = 'session'
    WHERE realm_id = OLD.realm_id AND session_id = OLD.id AND revoked IS NULL;
  DELETE FROM iam.oauth_access_token WHERE realm_id = OLD.realm_id AND session_id = OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER close_session_grants BEFORE DELETE ON iam.auth_session
  FOR EACH ROW EXECUTE FUNCTION iam.close_session_grants();

-- A concurrent disable or block must either see this session or prevent its creation.
CREATE FUNCTION iam.require_session_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  owner_kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.operator_session, NEW.operator_epoch) IS DISTINCT FROM
    (OLD.operator_session, OLD.operator_epoch) THEN
    RAISE EXCEPTION 'Session authority is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.operator_session THEN
    IF TG_OP = 'INSERT' THEN
      SELECT a.role_epoch INTO STRICT NEW.operator_epoch FROM iam.operator_assignment a
        JOIN iam.platform_identity u ON u.id = a.user_id
        WHERE u.realm_id = NEW.realm_id AND u.id = NEW.user_id AND u.status = 'active'
          AND u.email_verified AND NOT u.synthetic_email FOR SHARE OF a;
    END IF;
    NEW.expires_at := least(NEW.expires_at, NEW.created_at + interval '2 hours');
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
CREATE TRIGGER require_session_owner BEFORE INSERT OR UPDATE OF realm_id, user_id, operator_session, operator_epoch, expires_at ON iam.auth_session
  FOR EACH ROW EXECUTE FUNCTION iam.require_session_owner();

CREATE FUNCTION iam.guard_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.id, OLD.realm_id) IS DISTINCT FROM (NEW.id, NEW.realm_id)
    OR NEW.credentials_version < OLD.credentials_version THEN
    RAISE EXCEPTION 'Invalid identity ownership or credentials version' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> OLD.status OR NEW.email <> OLD.email THEN
    NEW.credentials_version := greatest(OLD.credentials_version + 1, NEW.credentials_version);
    NEW.pending_email := NULL;
  END IF;
  IF NEW.status <> OLD.status THEN
    PERFORM FROM iam.platform_user WHERE id=OLD.id FOR UPDATE;
  END IF;
  IF NEW.status = 'blocked' AND OLD.status <> 'blocked' THEN
    DELETE FROM iam.auth_session WHERE realm_id = OLD.realm_id AND user_id = OLD.id;
    DELETE FROM iam.auth_verification WHERE realm_id = OLD.realm_id AND user_id = OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_identity BEFORE UPDATE ON iam.auth_user
  FOR EACH ROW EXECUTE FUNCTION iam.guard_identity();

CREATE FUNCTION iam.check_signing_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.private_key_key_version IS NULL AND
     EXISTS (SELECT FROM iam.auth_realm WHERE id = NEW.realm_id AND kind = 'application') THEN
    RAISE EXCEPTION 'Application signing key must be encrypted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_signing_key BEFORE INSERT OR UPDATE ON iam.auth_jwks
  FOR EACH ROW EXECUTE FUNCTION iam.check_signing_key();

-- Covers credential changes made by both the IAM repository and Better Auth.
CREATE FUNCTION iam.advance_password_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE iam.auth_user SET credentials_version = credentials_version + 1,
    pending_email = NULL, updated_at = now()
    WHERE realm_id = NEW.realm_id AND id = NEW.user_id;
  RETURN NEW;
END $$;
CREATE TRIGGER advance_password_version AFTER UPDATE OF password ON iam.auth_account
  FOR EACH ROW WHEN (OLD.password IS DISTINCT FROM NEW.password)
  EXECUTE FUNCTION iam.advance_password_version();
