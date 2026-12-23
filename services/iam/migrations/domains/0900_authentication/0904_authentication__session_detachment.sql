-- A separate NO ACTION ownership check can run before a single-column SET NULL
-- when PostgreSQL assigns the two foreign key triggers different name orderings.
-- Make the scoped key perform both jobs. The session deletion trigger still
-- revokes grants first, and only the nullable session reference is cleared.

ALTER TABLE iam.oauth_grant
  DROP CONSTRAINT oauth_grant_session_id_fkey,
  DROP CONSTRAINT oauth_grant_realm_id_session_id_user_id_fkey,
  ADD CONSTRAINT oauth_grant_session_owner_fk
    FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id)
    ON DELETE SET NULL (session_id);

ALTER TABLE iam.oauth_refresh_token
  DROP CONSTRAINT application_oauth_refresh_token_session_id_application_session_,
  DROP CONSTRAINT oauth_refresh_token_realm_id_session_id_user_id_fkey,
  ADD CONSTRAINT oauth_refresh_token_session_owner_fk
    FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id)
    ON DELETE SET NULL (session_id);

ALTER TABLE iam.oauth_access_token
  DROP CONSTRAINT application_oauth_access_token_session_id_application_session_i,
  DROP CONSTRAINT oauth_access_token_realm_id_session_id_user_id_fkey,
  ADD CONSTRAINT oauth_access_token_session_owner_fk
    FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id)
    ON DELETE SET NULL (session_id);
