-- A later scope expansion must not reactivate an earlier authorization. Keep
-- grant history and each predecessor's original termination reason. A consent
-- deletion already cascades to its grants through the composite foreign key.
CREATE FUNCTION iam.close_grants_outside_policy() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  selected_client text;
  selected_consent text;
  selected_resource text;
BEGIN
  IF TG_TABLE_NAME = 'oauth_resource' THEN
    selected_resource := OLD.identifier;
  ELSE
    selected_client := OLD.client_id;
    IF TG_TABLE_NAME = 'oauth_consent' THEN
      selected_consent := OLD.id;
    END IF;
  END IF;

  WITH affected AS MATERIALIZED (
    SELECT g.id
    FROM iam.oauth_grant g
    JOIN iam.oauth_client c ON (c.realm_id, c.client_id) = (g.realm_id, g.client_id)
    -- A cascading unlink may run after the resource row has already disappeared.
    LEFT JOIN iam.oauth_resource r ON (r.realm_id, r.identifier) = (c.realm_id, c.resource_audience)
    LEFT JOIN iam.oauth_consent a ON (a.realm_id, a.id) = (g.realm_id, g.consent_id)
    WHERE g.realm_id = OLD.realm_id AND g.revoked_at IS NULL
      AND (selected_client IS NULL OR g.client_id = selected_client)
      AND (selected_consent IS NULL OR g.consent_id = selected_consent)
      AND (selected_resource IS NULL OR selected_resource = ANY(g.resources))
      AND (
        c.disabled OR c.deleted_at IS NOT NULL OR r.identifier IS NULL OR r.disabled
        OR g.resources <> ARRAY[r.identifier]::text[]
        OR NOT g.scopes <@ coalesce(c.scopes, '{}'::text[])
        OR NOT g.scopes <@ coalesce(r.allowed_scopes, '{}'::text[])
        OR (g.consent_id IS NULL AND NOT c.skip_consent)
        OR (g.consent_id IS NOT NULL AND (
          a.id IS NULL OR NOT g.scopes <@ a.scopes
          OR (a.resources IS NOT NULL AND NOT g.resources <@ a.resources)
        ))
        OR (NOT (c.skip_consent AND NOT c.public
                 AND c.token_endpoint_auth_method = 'client_secret_basic')
            AND EXISTS (SELECT FROM unnest(g.scopes) s WHERE s LIKE 'account.%'))
        OR NOT EXISTS (
          SELECT FROM iam.oauth_client_resource b
          WHERE (b.realm_id, b.client_id, b.resource_id) = (g.realm_id, g.client_id, r.identifier)
        )
      )
    ORDER BY g.id FOR UPDATE OF g
  ), closed AS (
    UPDATE iam.oauth_grant g SET revoked_at = statement_timestamp()
    FROM affected WHERE g.id = affected.id AND g.realm_id = OLD.realm_id AND g.revoked_at IS NULL
    RETURNING g.id
  ), ended AS (
    UPDATE iam.oauth_refresh_token t SET revoked = statement_timestamp(), end_reason = 'policy'
    FROM closed WHERE t.realm_id = OLD.realm_id AND t.grant_id = closed.id AND t.revoked IS NULL
  )
  UPDATE iam.oauth_access_token t SET revoked = statement_timestamp()
    FROM closed WHERE t.realm_id = OLD.realm_id AND t.grant_id = closed.id AND t.revoked IS NULL;

  RETURN NULL;
END $$;

CREATE TRIGGER close_grants_on_client_policy
  AFTER UPDATE OF disabled, deleted_at, scopes, skip_consent, public,
    token_endpoint_auth_method, resource_audience ON iam.oauth_client
  FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();
CREATE TRIGGER close_grants_on_consent_policy
  AFTER UPDATE OF scopes, resources ON iam.oauth_consent
  FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();
CREATE TRIGGER close_grants_on_resource_policy
  AFTER DELETE OR UPDATE OF disabled, allowed_scopes ON iam.oauth_resource
  FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();
CREATE TRIGGER close_grants_on_resource_unlink
  AFTER DELETE OR UPDATE OF resource_id, client_id ON iam.oauth_client_resource
  FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();
