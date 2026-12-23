-- Session deletion clears nullable session_id through a single-column foreign key.
-- Provider cleanup can select a grant by ID alone. Keep both paths usable with
-- the additional realm_id predicate used by the session and grant repositories.
CREATE INDEX oauth_access_token_grant ON iam.oauth_access_token (grant_id, realm_id);
CREATE INDEX oauth_access_token_session ON iam.oauth_access_token (session_id, realm_id);
CREATE INDEX oauth_grant_session_id ON iam.oauth_grant (session_id);
CREATE INDEX oauth_refresh_token_grant ON iam.oauth_refresh_token (grant_id, realm_id);
CREATE INDEX oauth_refresh_token_session ON iam.oauth_refresh_token (session_id, realm_id);
