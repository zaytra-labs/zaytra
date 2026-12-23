ALTER TABLE iam.auth_user ADD COLUMN two_factor_enabled boolean NOT NULL DEFAULT false;
CREATE OR REPLACE VIEW iam.platform_identity AS
SELECT u.id, u.realm_id, u.email, u.email_verified, u.phone_number, u.phone_number_verified,
       u.synthetic_email, u.status, u.credentials_version, u.pending_email, u.created_at, u.updated_at,
       p.first_name, p.last_name, p.social_image AS image, p.avatar_file_id, p.locale,
       concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), '')) AS name,
       u.two_factor_enabled
FROM iam.auth_user u JOIN iam.platform_user p USING (realm_id, id);

CREATE TABLE iam.auth_two_factor (
  id text PRIMARY KEY,
  realm_id uuid NOT NULL,
  user_id text NOT NULL,
  secret text NOT NULL,
  backup_codes text NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  failed_verification_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  setup_session_id text,
  UNIQUE (realm_id, user_id),
  FOREIGN KEY (realm_id, user_id) REFERENCES iam.platform_user(realm_id, id) ON DELETE CASCADE
);

ALTER TABLE iam.auth_authorization_context ADD COLUMN two_factor_cookie text;
