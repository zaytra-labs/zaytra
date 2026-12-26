--
-- PostgreSQL database dump
--



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: app_zaytra_smtp; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA app_zaytra_smtp;


--
-- Name: apps; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA apps;


--
-- Name: audit; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA audit;


--
-- Name: billing; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA billing;


--
-- Name: cache; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA cache;


--
-- Name: casdoor; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA casdoor;


--
-- Name: dbos; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA dbos;


--
-- Name: events; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA events;


--
-- Name: iam; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA iam;


--
-- Name: media; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA media;


--
-- Name: notifications; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA notifications;


--
-- Name: operations; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA operations;


--
-- Name: smtp_connection_provider; Type: TYPE; Schema: app_zaytra_smtp; Owner: -
--

CREATE TYPE app_zaytra_smtp.smtp_connection_provider AS ENUM (
    'CUSTOM',
    'SENDGRID',
    'MAILCHIMP_TRANSACTIONAL',
    'GOOGLE_WORKSPACE'
);


--
-- Name: smtp_connection_security; Type: TYPE; Schema: app_zaytra_smtp; Owner: -
--

CREATE TYPE app_zaytra_smtp.smtp_connection_security AS ENUM (
    'NONE',
    'STARTTLS',
    'TLS'
);


--
-- Name: smtp_connection_status; Type: TYPE; Schema: app_zaytra_smtp; Owner: -
--

CREATE TYPE app_zaytra_smtp.smtp_connection_status AS ENUM (
    'ACTIVE',
    'INACTIVE',
    'DISCONNECTED'
);


--
-- Name: app_installation_health_status; Type: TYPE; Schema: apps; Owner: -
--

CREATE TYPE apps.app_installation_health_status AS ENUM (
    'UNKNOWN',
    'HEALTHY',
    'DEGRADED',
    'UNHEALTHY'
);


--
-- Name: app_installation_status; Type: TYPE; Schema: apps; Owner: -
--

CREATE TYPE apps.app_installation_status AS ENUM (
    'PENDING_CONSENT',
    'INSTALLING',
    'ACTIVE',
    'INSTALL_FAILED',
    'SUSPENDING',
    'SUSPENDED',
    'RESUMING',
    'UPDATING',
    'UPDATE_FAILED',
    'UNINSTALLING',
    'UNINSTALLED',
    'UNINSTALL_FAILED'
);


--
-- Name: app_lifecycle_operation_status; Type: TYPE; Schema: apps; Owner: -
--

CREATE TYPE apps.app_lifecycle_operation_status AS ENUM (
    'PENDING',
    'RUNNING',
    'SUCCEEDED',
    'FAILED'
);


--
-- Name: app_lifecycle_operation_type; Type: TYPE; Schema: apps; Owner: -
--

CREATE TYPE apps.app_lifecycle_operation_type AS ENUM (
    'INSTALL',
    'UPDATE',
    'SUSPEND',
    'RESUME',
    'UNINSTALL'
);


--
-- Name: slot_assignment_status; Type: TYPE; Schema: apps; Owner: -
--

CREATE TYPE apps.slot_assignment_status AS ENUM (
    'active',
    'disabled'
);


--
-- Name: slot_status; Type: TYPE; Schema: apps; Owner: -
--

CREATE TYPE apps.slot_status AS ENUM (
    'active',
    'inactive',
    'maintenance',
    'deprecated'
);


--
-- Name: audit_action; Type: TYPE; Schema: audit; Owner: -
--

CREATE TYPE audit.audit_action AS ENUM (
    'CREATE',
    'UPDATE',
    'DELETE'
);


--
-- Name: audit_actor_type; Type: TYPE; Schema: audit; Owner: -
--

CREATE TYPE audit.audit_actor_type AS ENUM (
    'USER',
    'SERVICE',
    'SYSTEM'
);


--
-- Name: audit_operation_action; Type: TYPE; Schema: audit; Owner: -
--

CREATE TYPE audit.audit_operation_action AS ENUM (
    'CREATE',
    'UPDATE',
    'DELETE',
    'MOVE',
    'LINK',
    'UNLINK'
);


--
-- Name: project_status; Type: TYPE; Schema: iam; Owner: -
--

CREATE TYPE iam.project_status AS ENUM (
    'active',
    'inactive'
);


--
-- Name: notification_attempt_status; Type: TYPE; Schema: notifications; Owner: -
--

CREATE TYPE notifications.notification_attempt_status AS ENUM (
    'STARTED',
    'ACCEPTED',
    'DELIVERED',
    'FAILED',
    'UNKNOWN'
);


--
-- Name: notification_channel; Type: TYPE; Schema: notifications; Owner: -
--

CREATE TYPE notifications.notification_channel AS ENUM (
    'EMAIL',
    'SMS'
);


--
-- Name: notification_delivery_status; Type: TYPE; Schema: notifications; Owner: -
--

CREATE TYPE notifications.notification_delivery_status AS ENUM (
    'PENDING',
    'RENDERING',
    'SENDING',
    'ACCEPTED',
    'DELIVERED',
    'RETRY_SCHEDULED',
    'UNKNOWN',
    'CANCELLED',
    'FAILED_PERMANENT',
    'DEAD',
    'SKIPPED',
    'BLOCKED_NO_PROVIDER'
);


--
-- Name: notification_occurrence_status; Type: TYPE; Schema: notifications; Owner: -
--

CREATE TYPE notifications.notification_occurrence_status AS ENUM (
    'PENDING',
    'PROCESSING',
    'COMPLETED',
    'PARTIAL',
    'SKIPPED',
    'FAILED'
);


--
-- Name: notification_purpose; Type: TYPE; Schema: notifications; Owner: -
--

CREATE TYPE notifications.notification_purpose AS ENUM (
    'BUSINESS',
    'TEST'
);


--
-- Name: template_validation_status; Type: TYPE; Schema: notifications; Owner: -
--

CREATE TYPE notifications.template_validation_status AS ENUM (
    'VALID',
    'INVALID'
);


--
-- Name: history_ref(text, text); Type: FUNCTION; Schema: audit; Owner: -
--

CREATE FUNCTION audit.history_ref(scope text, value text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(scope, value)::text, 'UTF8')), 'hex')
$$;


--
-- Name: reject_append_only_mutation(); Type: FUNCTION; Schema: audit; Owner: -
--

CREATE FUNCTION audit.reject_append_only_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'Audit table % is append-only; % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;


--
-- Name: retire_history(text, jsonb); Type: FUNCTION; Schema: audit; Owner: -
--

CREATE FUNCTION audit.retire_history(instance text, receipts jsonb) RETURNS bigint
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
  WITH removed AS (
    DELETE FROM audit.platform_audit_entries p
    USING jsonb_to_recordset(receipts) AS r(source text, kind text, id text, digest text)
    WHERE p.instance_id = instance AND p.retain_until <= now()
      AND p.caller = r.source AND p.digest = r.digest
      AND CASE WHEN p.fact IS NOT NULL THEN 'events'
               WHEN p.security IS NOT NULL THEN 'iam' ELSE 'disclosure' END = r.kind
      AND coalesce(p.fact->>'eventId',p.security->>'eventId',p.action_id) = r.id
    RETURNING 1
  ) SELECT count(*) FROM removed
$$;


--
-- Name: advance_password_version(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.advance_password_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE iam.auth_user SET credentials_version = credentials_version + 1,
    pending_email = NULL, updated_at = now()
    WHERE realm_id = NEW.realm_id AND id = NEW.user_id;
  RETURN NEW;
END $$;


--
-- Name: archive_realm(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.archive_realm() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE iam.auth_realm SET enabled = false, revision = revision + 1
    WHERE application_id = NEW.id AND enabled;
  RETURN NEW;
END $$;


--
-- Name: cancel_session_email_change(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.cancel_session_email_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE iam.auth_user SET pending_email = NULL
  WHERE realm_id = OLD.realm_id AND id = OLD.user_id AND pending_email IS NOT NULL
    AND NOT EXISTS (SELECT FROM iam.auth_verification v WHERE v.realm_id = OLD.realm_id
      AND v.user_id = OLD.user_id AND v.purpose = 'change' AND v.session_id <> OLD.id);
  RETURN OLD;
END $$;


--
-- Name: check_realm_resource(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.check_realm_resource() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: check_signing_key(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.check_signing_key() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.private_key_key_version IS NULL AND
     EXISTS (SELECT FROM iam.auth_realm WHERE id = NEW.realm_id AND kind = 'application') THEN
    RAISE EXCEPTION 'Application signing key must be encrypted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: close_grants_outside_policy(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.close_grants_outside_policy() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: close_session_grants(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.close_session_grants() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE iam.oauth_grant SET revoked_at = now()
    WHERE realm_id = OLD.realm_id AND user_id = OLD.user_id AND session_id = OLD.id AND revoked_at IS NULL;
  UPDATE iam.oauth_refresh_token SET revoked = now(), end_reason = 'session'
    WHERE realm_id = OLD.realm_id AND session_id = OLD.id AND revoked IS NULL;
  DELETE FROM iam.oauth_access_token WHERE realm_id = OLD.realm_id AND session_id = OLD.id;
  RETURN OLD;
END $$;


--
-- Name: guard_identity(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.guard_identity() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: guard_operator_owner(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.guard_operator_owner() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: guard_refresh_lineage(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.guard_refresh_lineage() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: invalidate_credential_proofs(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.invalidate_credential_proofs() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  DELETE FROM iam.auth_verification WHERE realm_id = OLD.realm_id AND
    (user_id = OLD.id OR (purpose = 'email_otp' AND address = OLD.email)
      OR (purpose = 'phone_otp' AND address = OLD.phone_number));
  RETURN NEW;
END $$;


--
-- Name: keep_session_factor(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.keep_session_factor() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.factor_state IS DISTINCT FROM OLD.factor_state THEN
    RAISE EXCEPTION 'Session factor evidence is immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: protect_realm(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.protect_realm() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: require_application_realm(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.require_application_realm() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: require_session_owner(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.require_session_owner() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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


--
-- Name: clear_closed_failure(uuid, uuid, uuid, timestamp with time zone); Type: FUNCTION; Schema: media; Owner: -
--

CREATE FUNCTION media.clear_closed_failure(target_group uuid, target_file uuid, expected_generation uuid, expected_failure timestamp with time zone) RETURNS boolean
    LANGUAGE sql
    AS $$
  WITH cleared AS (
    UPDATE media.file_deletion_states d SET deletion_error_code=NULL, last_deletion_error=NULL, failed_at=NULL
    FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
    WHERE g.id=target_group AND g.closing AND f.id=target_file AND f.deleted_at IS NOT NULL
      AND d.file_id=f.id AND d.generation=expected_generation AND d.failed_at=expected_failure
      AND d.deletion_state='SOFT_DELETED' AND d.deletion_error_code='FATAL' AND NOT d.storage_pending
    RETURNING d.file_id
  ) SELECT EXISTS (SELECT FROM cleared);
$$;


--
-- Name: reject_template_revision_mutation(); Type: FUNCTION; Schema: notifications; Owner: -
--

CREATE FUNCTION notifications.reject_template_revision_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'notification template revisions are immutable';
END;
$$;


--
-- Name: redeliver_audit_fact(text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.redeliver_audit_fact(kind text, scope_key text, fact text, reason text) RETURNS integer
    LANGUAGE sql
    AS $_$
  WITH requeued AS (
    UPDATE public.domain_events
    SET status='pending', redelivery=redelivery+1, locked_by=NULL,
        dispatch_started_at=NULL, dispatch_completed_at=NULL,
        dispatch_position=nextval('public.domain_events_dispatch_position_seq'),
        updated_at=now()
    WHERE scope_type=$1 AND scope_id=$2 AND event_id=$3
      AND event_type='auditFactRecorded' AND status='failed'
    RETURNING scope_type,scope_id,event_id,redelivery
  ), retried AS (
    UPDATE public.dead_letter_queue AS dlq SET status = 'retried'
    FROM requeued AS r
    WHERE dlq.event_id = r.event_id AND dlq.scope_type=r.scope_type AND dlq.scope_id=r.scope_id
      AND dlq.status = 'failed'
  )
  INSERT INTO public.audit_redeliveries(scope_type,scope_id,event_id,generation,reason)
  SELECT scope_type,scope_id,event_id,redelivery,$4 FROM requeued
  RETURNING generation;
$_$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: pgmigrations; Type: TABLE; Schema: app_zaytra_smtp; Owner: -
--

CREATE TABLE app_zaytra_smtp.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: app_zaytra_smtp; Owner: -
--

CREATE SEQUENCE app_zaytra_smtp.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: app_zaytra_smtp; Owner: -
--

ALTER SEQUENCE app_zaytra_smtp.pgmigrations_id_seq OWNED BY app_zaytra_smtp.pgmigrations.id;


--
-- Name: smtp_connections; Type: TABLE; Schema: app_zaytra_smtp; Owner: -
--

CREATE TABLE app_zaytra_smtp.smtp_connections (
    id uuid DEFAULT uuidv7() NOT NULL,
    installation_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    display_name character varying(255) NOT NULL,
    provider app_zaytra_smtp.smtp_connection_provider NOT NULL,
    status app_zaytra_smtp.smtp_connection_status DEFAULT 'INACTIVE'::app_zaytra_smtp.smtp_connection_status NOT NULL,
    host character varying(253) NOT NULL,
    port integer NOT NULL,
    security app_zaytra_smtp.smtp_connection_security NOT NULL,
    username character varying(320),
    password_envelope text,
    created_by_id character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    disconnected_at timestamp with time zone,
    CONSTRAINT smtp_connections_port_check CHECK (((port >= 1) AND (port <= 65535)))
);


--
-- Name: app_catalog; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_catalog (
    project_id uuid NOT NULL,
    app_code character varying(128) NOT NULL,
    version character varying(64) NOT NULL,
    display_name character varying(255) NOT NULL,
    description text NOT NULL,
    capabilities text NOT NULL,
    manifest jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: app_installation_manifest_snapshots; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_installation_manifest_snapshots (
    id uuid DEFAULT uuidv7() NOT NULL,
    installation_id uuid NOT NULL,
    app_code character varying(128) NOT NULL,
    version character varying(64) NOT NULL,
    manifest_hash character varying(64) NOT NULL,
    manifest jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: app_installation_receiver_tokens; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_installation_receiver_tokens (
    id uuid DEFAULT uuidv7() NOT NULL,
    installation_id uuid NOT NULL,
    ciphertext text NOT NULL,
    token_hint text NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    endpoint_confirmed_at timestamp with time zone,
    retire_at timestamp with time zone,
    max_url_valid_until timestamp with time zone,
    CONSTRAINT app_installation_receiver_tokens_check CHECK (((retire_at IS NULL) OR (status = 'RETIRING'::text))),
    CONSTRAINT app_installation_receiver_tokens_status_check CHECK ((status = ANY (ARRAY['ACTIVE'::text, 'RETIRING'::text, 'REVOKED'::text])))
);


--
-- Name: app_installation_schedules; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_installation_schedules (
    installation_id uuid NOT NULL,
    name text NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    workflow text NOT NULL,
    interval_ms bigint NOT NULL,
    generation integer DEFAULT 1 NOT NULL,
    activation_marker text NOT NULL,
    paused boolean DEFAULT false NOT NULL,
    next_run_at timestamp with time zone DEFAULT now() NOT NULL,
    in_flight_workflow_id text,
    scheduled_for timestamp with time zone,
    launch_generation integer,
    launch_version text,
    launch_workflow text,
    accepted_at timestamp with time zone,
    lease_until timestamp with time zone,
    lease_token uuid,
    last_success_at timestamp with time zone,
    last_error_code text,
    last_skipped_for timestamp with time zone,
    last_skip_reason text,
    skipped_count bigint DEFAULT 0 NOT NULL,
    CONSTRAINT app_installation_schedules_interval_ms_check CHECK ((interval_ms >= 60000))
);


--
-- Name: app_installation_scopes; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_installation_scopes (
    id uuid DEFAULT uuidv7() NOT NULL,
    installation_id uuid NOT NULL,
    scope character varying(255) NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone
);


--
-- Name: app_installation_secrets; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_installation_secrets (
    id uuid DEFAULT uuidv7() NOT NULL,
    installation_id uuid NOT NULL,
    name character varying(128) NOT NULL,
    ciphertext text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: app_installations; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_installations (
    id uuid DEFAULT uuidv7() NOT NULL,
    app_code character varying(128) NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    status apps.app_installation_status DEFAULT 'PENDING_CONSENT'::apps.app_installation_status NOT NULL,
    installed_version character varying(64),
    target_version character varying(64),
    manifest_hash character varying(64),
    configuration jsonb DEFAULT '{}'::jsonb NOT NULL,
    installed_by_user_id character varying(128),
    health_status apps.app_installation_health_status DEFAULT 'UNKNOWN'::apps.app_installation_health_status NOT NULL,
    last_error_code character varying(128),
    last_error_message text,
    installed_at timestamp with time zone,
    suspended_at timestamp with time zone,
    uninstalled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: app_lifecycle_operations; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_lifecycle_operations (
    id uuid DEFAULT uuidv7() NOT NULL,
    installation_id uuid NOT NULL,
    type apps.app_lifecycle_operation_type NOT NULL,
    status apps.app_lifecycle_operation_status DEFAULT 'PENDING'::apps.app_lifecycle_operation_status NOT NULL,
    target_version character varying(64) NOT NULL,
    previous_installation_status apps.app_installation_status,
    idempotency_key character varying(255) NOT NULL,
    workflow_id character varying(255) NOT NULL,
    actor_type character varying(16) NOT NULL,
    actor_id character varying(255),
    correlation_id character varying(255),
    error_code character varying(128),
    error_message text,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: app_list_view; Type: VIEW; Schema: apps; Owner: -
--

CREATE VIEW apps.app_list_view AS
 SELECT catalog.project_id,
    catalog.app_code AS code,
    catalog.version,
    catalog.display_name,
    catalog.capabilities,
    COALESCE((installation.status)::text, 'UNINSTALLED'::text) AS status,
    (installation.id IS NOT NULL) AS installed,
    installation.id AS installation_id,
    GREATEST(catalog.updated_at, COALESCE(installation.updated_at, catalog.updated_at)) AS updated_at
   FROM (apps.app_catalog catalog
     LEFT JOIN LATERAL ( SELECT candidate.id,
            candidate.status,
            candidate.updated_at
           FROM apps.app_installations candidate
          WHERE ((candidate.project_id = catalog.project_id) AND ((candidate.app_code)::text = (catalog.app_code)::text) AND (candidate.status <> 'UNINSTALLED'::apps.app_installation_status))
          ORDER BY candidate.created_at DESC, candidate.id DESC
         LIMIT 1) installation ON (true));


--
-- Name: app_secret_ingress; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_secret_ingress (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    app_code text NOT NULL,
    installation_id uuid,
    actor_id text NOT NULL,
    name text NOT NULL,
    ciphertext text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    request_key text,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT app_secret_ingress_consumed_check CHECK (((request_key IS NULL) = (consumed_at IS NULL)))
);


--
-- Name: app_staged_secrets; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.app_staged_secrets (
    id uuid NOT NULL,
    installation_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    actor_id text NOT NULL,
    name text NOT NULL,
    ciphertext text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    request_key text,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_application_order; Type: SEQUENCE; Schema: apps; Owner: -
--

CREATE SEQUENCE apps.audit_application_order
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: command_result; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.command_result (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    command_id text NOT NULL,
    operation text NOT NULL,
    input_hash text NOT NULL,
    result jsonb NOT NULL
);


--
-- Name: pgmigrations; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: apps; Owner: -
--

CREATE SEQUENCE apps.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: apps; Owner: -
--

ALTER SEQUENCE apps.pgmigrations_id_seq OWNED BY apps.pgmigrations.id;


--
-- Name: slot_assignments; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.slot_assignments (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    aggregate character varying(255) NOT NULL,
    aggregate_id character varying(255) NOT NULL,
    slot_id uuid NOT NULL,
    domain character varying(255) NOT NULL,
    precedence integer DEFAULT 0 NOT NULL,
    status apps.slot_assignment_status DEFAULT 'active'::apps.slot_assignment_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: slots; Type: TABLE; Schema: apps; Owner: -
--

CREATE TABLE apps.slots (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    status apps.slot_status DEFAULT 'active'::apps.slot_status NOT NULL,
    installation_id uuid NOT NULL,
    capability character varying(128) NOT NULL,
    assignment_mode character varying(16) DEFAULT 'project'::character varying NOT NULL,
    operation_contract character varying(128) NOT NULL,
    target_app_code character varying(128) NOT NULL,
    target_action character varying(128) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_comments; Type: TABLE; Schema: audit; Owner: -
--

CREATE TABLE audit.audit_comments (
    id uuid DEFAULT uuidv7() NOT NULL,
    organization_id text NOT NULL,
    project_id text NOT NULL,
    entity_type character varying(64) NOT NULL,
    entity_id text NOT NULL,
    author_user_id text NOT NULL,
    message text NOT NULL,
    client_mutation_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT audit_comments_message_length CHECK (((length(btrim(message)) >= 1) AND (length(btrim(message)) <= 5000)))
);


--
-- Name: audit_entries; Type: TABLE; Schema: audit; Owner: -
--

CREATE TABLE audit.audit_entries (
    event_id text NOT NULL,
    organization_id text NOT NULL,
    scope_type text NOT NULL,
    project_id text,
    command_id text NOT NULL,
    group_id text NOT NULL,
    origin text DEFAULT 'organization'::text NOT NULL,
    event_sequence integer NOT NULL,
    event_type character varying(128) NOT NULL,
    subject_type text NOT NULL,
    subject_id text NOT NULL,
    aggregate_type character varying(64) NOT NULL,
    aggregate_id text NOT NULL,
    action audit.audit_action NOT NULL,
    command character varying(128) NOT NULL,
    actor_type audit.audit_actor_type NOT NULL,
    actor_id text,
    source_service character varying(64) NOT NULL,
    parent_workflow_id text,
    correlation_id text NOT NULL,
    schema_version smallint NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    history_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    retention_until timestamp with time zone,
    applications jsonb NOT NULL,
    record_digest character varying(64) NOT NULL,
    instance_id text NOT NULL,
    CONSTRAINT audit_entries_actor_identity CHECK ((((actor_type = 'USER'::audit.audit_actor_type) AND (actor_id IS NOT NULL)) OR (actor_type <> 'USER'::audit.audit_actor_type))),
    CONSTRAINT audit_entries_event_sequence_positive CHECK ((event_sequence > 0)),
    CONSTRAINT audit_entries_instance_id_check CHECK ((instance_id <> ''::text)),
    CONSTRAINT audit_entries_schema_version_positive CHECK ((schema_version > 0)),
    CONSTRAINT audit_entries_scope CHECK ((((scope_type = 'ORGANIZATION'::text) AND (project_id IS NULL)) OR ((scope_type = 'PROJECT'::text) AND (project_id IS NOT NULL) AND (project_id <> ''::text)))),
    CONSTRAINT audit_entries_subject_aggregate_type_match CHECK ((subject_type = (aggregate_type)::text))
);


--
-- Name: audit_targets; Type: TABLE; Schema: audit; Owner: -
--

CREATE TABLE audit.audit_targets (
    event_id text NOT NULL,
    organization_id text NOT NULL,
    target_type character varying(64) NOT NULL,
    target_id text NOT NULL
);


--
-- Name: audit_entry_target_list_view; Type: VIEW; Schema: audit; Owner: -
--

CREATE VIEW audit.audit_entry_target_list_view AS
 SELECT entries.event_id,
    entries.organization_id,
    entries.project_id,
    entries.aggregate_type,
    entries.aggregate_id,
    entries.actor_type,
    entries.actor_id,
    entries.action,
    entries.command,
    entries.source_service,
    entries.event_type,
    entries.correlation_id,
    entries.history_at,
    entries.occurred_at,
    targets.target_type,
    targets.target_id
   FROM (audit.audit_entries entries
     JOIN audit.audit_targets targets ON (((targets.event_id = entries.event_id) AND (targets.organization_id = entries.organization_id))));


--
-- Name: audit_activity_list_view; Type: VIEW; Schema: audit; Owner: -
--

CREATE VIEW audit.audit_activity_list_view AS
 SELECT ('ENTRY:'::text || entry.event_id) AS activity_id,
    'ENTRY'::character varying(16) AS item_type,
    entry.event_id AS reference_id,
    entry.organization_id,
    entry.project_id,
    entry.target_type AS entity_type,
    entry.target_id AS entity_id,
    entry.history_at AS occurred_at
   FROM audit.audit_entry_target_list_view entry
  WHERE (entry.project_id IS NOT NULL)
UNION ALL
 SELECT ('COMMENT:'::text || (comment.id)::text) AS activity_id,
    'COMMENT'::character varying(16) AS item_type,
    (comment.id)::text AS reference_id,
    comment.organization_id,
    comment.project_id,
    comment.entity_type,
    comment.entity_id,
    comment.created_at AS occurred_at
   FROM audit.audit_comments comment;


--
-- Name: audit_operations; Type: TABLE; Schema: audit; Owner: -
--

CREATE TABLE audit.audit_operations (
    event_id text NOT NULL,
    "position" integer NOT NULL,
    operation_type character varying(128) NOT NULL,
    action audit.audit_operation_action NOT NULL,
    target_type character varying(64),
    target_id text,
    changes jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT audit_operations_position_non_negative CHECK (("position" >= 0)),
    CONSTRAINT audit_operations_target_identity CHECK ((((target_type IS NULL) AND (target_id IS NULL)) OR ((target_type IS NOT NULL) AND (target_id IS NOT NULL))))
);


--
-- Name: platform_audit_entries; Type: TABLE; Schema: audit; Owner: -
--

CREATE TABLE audit.platform_audit_entries (
    instance_id text NOT NULL,
    caller text NOT NULL,
    action_id text NOT NULL,
    fact jsonb,
    digest text NOT NULL,
    actor_id text NOT NULL,
    mode text NOT NULL,
    source text NOT NULL,
    role_snapshot jsonb NOT NULL,
    action text NOT NULL,
    target text NOT NULL,
    reason text NOT NULL,
    result text NOT NULL,
    organization_id text,
    project_id text,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    retain_until timestamp with time zone DEFAULT (now() + '400 days'::interval) NOT NULL,
    security jsonb,
    applied_at timestamp with time zone,
    CONSTRAINT platform_audit_entries_check CHECK ((((fact IS NULL) AND (action_id !~~ 'fact:%'::text)) OR ((fact IS NOT NULL) AND (action_id ~~ 'fact:%'::text)))),
    CONSTRAINT platform_audit_entries_check1 CHECK (((project_id IS NULL) OR (organization_id IS NOT NULL))),
    CONSTRAINT platform_audit_entries_instance_id_check CHECK ((instance_id <> ''::text)),
    CONSTRAINT platform_audit_entries_mode_check CHECK ((mode = ANY (ARRAY['OPERATOR'::text, 'TENANT'::text, 'SYSTEM'::text]))),
    CONSTRAINT platform_audit_entries_result_check CHECK (((result = ANY (ARRAY['ALLOWED'::text, 'DENIED'::text, 'FAILED'::text])) OR ((security IS NOT NULL) AND (result = ANY (ARRAY['PENDING'::text, 'UNKNOWN'::text]))))),
    CONSTRAINT platform_audit_entries_source_check CHECK ((source = ANY (ARRAY['OPERATOR'::text, 'TENANT'::text, 'SYSTEM'::text]))),
    CONSTRAINT platform_iam_security CHECK ((((security IS NULL) AND (action_id !~~ 'iam:%'::text)) OR ((security IS NOT NULL) AND (caller = 'iam'::text) AND (action_id ~~ 'iam:%'::text) AND (fact IS NULL) AND (jsonb_typeof(security) = 'object'::text) AND (security ? 'eventId'::text) AND (security ? 'phase'::text))))
);


--
-- Name: iam_security_attempts; Type: VIEW; Schema: audit; Owner: -
--

CREATE VIEW audit.iam_security_attempts AS
 SELECT a.instance_id,
    (a.security ->> 'attemptId'::text) AS attempt_id,
    a.recorded_at AS started_at,
        CASE
            WHEN ((a.security ->> 'phase'::text) = 'rejected'::text) THEN a.recorded_at
            ELSE r.recorded_at
        END AS finished_at,
    (a.security ->> 'mode'::text) AS mode,
    (a.security ->> 'realmId'::text) AS realm_id,
    a.organization_id,
    (a.security ->> 'applicationId'::text) AS application_id,
    COALESCE(r.action, a.action) AS action,
        CASE
            WHEN ((a.security ->> 'phase'::text) = 'rejected'::text) THEN 'failure'::text
            ELSE COALESCE((r.security ->> 'outcome'::text), 'unknown'::text)
        END AS outcome,
        CASE
            WHEN ((a.security ->> 'phase'::text) = 'rejected'::text) THEN a.reason
            ELSE COALESCE(r.reason, 'unknown'::text)
        END AS reason,
    COALESCE((r.security -> 'safeDiff'::text), (a.security -> 'safeDiff'::text)) AS details,
        CASE
            WHEN ((a.security ->> 'phase'::text) = 'rejected'::text) THEN false
            ELSE ((r.security ->> 'providerEntered'::text))::boolean
        END AS provider_entered
   FROM (audit.platform_audit_entries a
     LEFT JOIN audit.platform_audit_entries r ON (((r.instance_id = a.instance_id) AND ((r.security ->> 'phase'::text) = 'result'::text) AND ((r.security ->> 'attemptId'::text) = (a.security ->> 'attemptId'::text)))))
  WHERE ((a.security ->> 'phase'::text) = ANY (ARRAY['started'::text, 'rejected'::text]));


--
-- Name: iam_security_changes; Type: VIEW; Schema: audit; Owner: -
--

CREATE VIEW audit.iam_security_changes AS
 SELECT e.instance_id,
    (e.security ->> 'eventId'::text) AS event_id,
    (e.security ->> 'attemptId'::text) AS attempt_id,
    (e.security ->> 'requestId'::text) AS request_id,
    e.action,
    e.actor_id,
    e.organization_id,
    e.recorded_at,
    r.recorded_at AS resolved_at,
    COALESCE((r.security ->> 'outcome'::text), 'unknown'::text) AS outcome
   FROM (audit.platform_audit_entries e
     LEFT JOIN audit.platform_audit_entries r ON (((r.instance_id = e.instance_id) AND (r.caller = 'iam'::text) AND (r.action_id = ('iam:resolution:'::text || (e.security ->> 'eventId'::text))))))
  WHERE (e.security ? 'transaction'::text)
UNION ALL
 SELECT a.instance_id,
    (a.security ->> 'eventId'::text) AS event_id,
    NULL::text AS attempt_id,
    (a.security ->> 'requestId'::text) AS request_id,
    a.action,
    a.actor_id,
    a.organization_id,
    a.recorded_at,
    r.recorded_at AS resolved_at,
        CASE
            WHEN (r.result = 'ALLOWED'::text) THEN 'committed'::text
            WHEN (r.result IS NULL) THEN 'unknown'::text
            ELSE r.reason
        END AS outcome
   FROM (audit.platform_audit_entries a
     LEFT JOIN audit.platform_audit_entries r ON (((r.instance_id = a.instance_id) AND (r.security ? 'commandAttemptId'::text) AND ((r.security ->> 'outcome'::text) <> 'started'::text) AND ((r.security ->> 'commandAttemptId'::text) = (a.security ->> 'commandAttemptId'::text)))))
  WHERE ((a.security ? 'commandAttemptId'::text) AND ((a.security ->> 'outcome'::text) = 'started'::text));


--
-- Name: pgmigrations; Type: TABLE; Schema: audit; Owner: -
--

CREATE TABLE audit.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: audit; Owner: -
--

CREATE SEQUENCE audit.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: audit; Owner: -
--

ALTER SEQUENCE audit.pgmigrations_id_seq OWNED BY audit.pgmigrations.id;


--
-- Name: security_history; Type: VIEW; Schema: audit; Owner: -
--

CREATE VIEW audit.security_history AS
 SELECT p.instance_id,
        CASE
            WHEN (p.fact IS NOT NULL) THEN 'events'::text
            WHEN (p.security IS NOT NULL) THEN 'iam'::text
            ELSE 'disclosure'::text
        END AS kind,
    p.caller AS source,
    COALESCE((p.fact ->> 'eventId'::text), (p.security ->> 'eventId'::text), p.action_id) AS event_id,
    p.digest,
    COALESCE(p.applied_at, p.recorded_at) AS occurred_at,
    p.recorded_at,
    p.retain_until,
    jsonb_strip_nulls(jsonb_build_object('action', p.action, 'result', p.result, 'schemaVersion', COALESCE((p.fact -> 'schemaVersion'::text), (p.security -> 'schemaVersion'::text), '1'::jsonb), 'targetType', COALESCE((p.fact ->> 'aggregateType'::text), (p.security ->> 'targetType'::text)), 'tenantSummary',
        CASE
            WHEN ((p.fact #>> '{platform,tenantVisible}'::text[]) = 'true'::text) THEN ( SELECT jsonb_build_object('scope', t.scope_type, 'actorType', t.actor_type, 'organizationId', t.organization_id, 'projectId', t.project_id) AS jsonb_build_object
               FROM audit.audit_entries t
              WHERE ((t.instance_id = p.instance_id) AND (t.origin = 'instance'::text) AND (t.event_id = (p.fact ->> 'eventId'::text)) AND ((t.record_digest)::text = p.digest)))
            ELSE NULL::jsonb
        END, 'scope',
        CASE
            WHEN (((p.security ->> 'mode'::text) = 'application'::text) OR ((p.security ? 'applicationId'::text) AND ((p.security ->> 'applicationId'::text) IS NOT NULL))) THEN 'APPLICATION'::text
            WHEN ((p.organization_id IS NOT NULL) AND (p.security IS NOT NULL)) THEN 'ORGANIZATION'::text
            ELSE 'INSTANCE'::text
        END, 'organizationId', p.organization_id, 'projectId', p.project_id, 'applicationId', (p.security ->> 'applicationId'::text), 'realmId', (p.security ->> 'realmId'::text), 'mode', COALESCE((p.security ->> 'mode'::text), p.mode), 'actorType', COALESCE((p.security ->> 'actorType'::text), p.source), 'actorRef',
        CASE
            WHEN (p.actor_id <> 'anonymous'::text) THEN audit.history_ref(COALESCE((p.security ->> 'realmId'::text), p.instance_id), p.actor_id)
            ELSE NULL::text
        END, 'targetRef', audit.history_ref(COALESCE((p.security ->> 'realmId'::text), p.instance_id), COALESCE((p.security ->> 'targetId'::text), p.target)), 'role', (p.role_snapshot ->> 'role'::text), 'roleEpoch', (p.role_snapshot -> 'roleEpoch'::text), 'requireMfa',
        CASE
            WHEN ((p.caller = 'operations'::text) AND (p.action = 'updateInstanceSettings'::text) AND ((p.fact #>> '{operations,0,changes,0,path}'::text[]) = 'requireMfa'::text) AND (jsonb_typeof((p.fact #> '{operations,0,changes,0,after,value}'::text[])) = 'boolean'::text)) THEN (p.fact #> '{operations,0,changes,0,after,value}'::text[])
            ELSE NULL::jsonb
        END, 'phase', (p.security ->> 'phase'::text), 'outcome', (p.security ->> 'outcome'::text), 'reasonCategory', (p.security ->> 'reasonCategory'::text), 'channel', (p.security #>> '{safeDiff,channel}'::text[]), 'method', (p.security #>> '{safeDiff,method}'::text[]), 'changedFields', (p.security #> '{safeDiff,changedFields}'::text[]), 'affected', (p.security -> 'affected'::text), 'attemptId', (p.security ->> 'attemptId'::text), 'commandAttemptId', (p.security ->> 'commandAttemptId'::text), 'requestRef', (p.security ->> 'requestId'::text), 'parentEventId', (p.security ->> 'parentEventId'::text), 'commandRef', audit.history_ref(p.instance_id, (p.fact ->> 'commandId'::text)), 'groupRef', audit.history_ref(p.instance_id, (p.fact ->> 'groupId'::text)), 'sequence', (p.fact -> 'eventSequence'::text), 'applicationSequence', (p.fact #>> '{applications,0,applicationSequence}'::text[]), 'positions', (p.fact #> '{applications,0,positions}'::text[]))) AS details,
        CASE
            WHEN ((p.fact #>> '{platform,tenantVisible}'::text[]) = 'true'::text) THEN (NOT (EXISTS ( SELECT
               FROM audit.audit_entries t
              WHERE ((t.instance_id = p.instance_id) AND (t.origin = 'instance'::text) AND (t.event_id = (p.fact ->> 'eventId'::text)) AND ((t.record_digest)::text = p.digest)))))
            WHEN ((p.security ->> 'phase'::text) = 'started'::text) THEN (NOT (EXISTS ( SELECT
               FROM audit.platform_audit_entries r
              WHERE ((r.instance_id = p.instance_id) AND ((r.security ->> 'phase'::text) = 'result'::text) AND ((r.security ->> 'attemptId'::text) = (p.security ->> 'attemptId'::text))))))
            WHEN (p.security ? 'transaction'::text) THEN (NOT (EXISTS ( SELECT
               FROM audit.platform_audit_entries r
              WHERE ((r.instance_id = p.instance_id) AND (r.caller = 'iam'::text) AND (r.action_id = ('iam:resolution:'::text || (p.security ->> 'eventId'::text))) AND (r.result <> 'UNKNOWN'::text)))))
            WHEN ((p.security ? 'commandAttemptId'::text) AND ((p.security ->> 'outcome'::text) = 'started'::text)) THEN (NOT (EXISTS ( SELECT
               FROM audit.platform_audit_entries r
              WHERE ((r.instance_id = p.instance_id) AND (r.security ? 'commandAttemptId'::text) AND ((r.security ->> 'outcome'::text) <> 'started'::text) AND ((r.security ->> 'commandAttemptId'::text) = (p.security ->> 'commandAttemptId'::text))))))
            ELSE (p.result = 'UNKNOWN'::text)
        END AS unconfirmed,
        CASE
            WHEN ((p.security ->> 'phase'::text) = 'result'::text) THEN ( SELECT min(COALESCE(a.applied_at, a.recorded_at)) AS min
               FROM audit.platform_audit_entries a
              WHERE ((a.instance_id = p.instance_id) AND ((a.security ->> 'phase'::text) = 'started'::text) AND ((a.security ->> 'attemptId'::text) = (p.security ->> 'attemptId'::text))))
            WHEN ((p.security ->> 'phase'::text) = 'resolution'::text) THEN ( SELECT COALESCE(a.applied_at, a.recorded_at) AS "coalesce"
               FROM audit.platform_audit_entries a
              WHERE ((a.instance_id = p.instance_id) AND (a.caller = 'iam'::text) AND (a.action_id = ('iam:'::text || (p.security ->> 'parentEventId'::text)))))
            WHEN ((p.security ? 'commandAttemptId'::text) AND ((p.security ->> 'outcome'::text) <> 'started'::text)) THEN ( SELECT min(COALESCE(a.applied_at, a.recorded_at)) AS min
               FROM audit.platform_audit_entries a
              WHERE ((a.instance_id = p.instance_id) AND ((a.security ->> 'outcome'::text) = 'started'::text) AND ((a.security ->> 'commandAttemptId'::text) = (p.security ->> 'commandAttemptId'::text))))
            ELSE NULL::timestamp with time zone
        END AS related_at
   FROM audit.platform_audit_entries p
UNION ALL
 SELECT t.instance_id,
    'events'::text AS kind,
    t.source_service AS source,
    t.event_id,
    t.record_digest AS digest,
    t.history_at AS occurred_at,
    t.recorded_at,
    t.retention_until AS retain_until,
    jsonb_strip_nulls(jsonb_build_object('action', t.command, 'result', 'ALLOWED', 'scope', t.scope_type, 'schemaVersion', t.schema_version, 'targetType', t.aggregate_type, 'accessChanges',
        CASE
            WHEN (((t.source_service)::text = 'iam'::text) AND ((t.command)::text = 'organizationUpdate'::text)) THEN ( SELECT jsonb_agg(jsonb_build_object('position', o."position", 'type', o.operation_type, 'targetRef', audit.history_ref(t.organization_id, o.target_id)) ORDER BY o."position") AS jsonb_agg
               FROM audit.audit_operations o
              WHERE ((o.event_id = t.event_id) AND ((o.operation_type)::text = ANY ((ARRAY['ownership'::character varying, 'memberInvite'::character varying, 'memberRemove'::character varying, 'memberAccessGrant'::character varying, 'memberRoleChange'::character varying, 'memberAccessRemove'::character varying, 'roleCreate'::character varying, 'roleUpdate'::character varying, 'roleDelete'::character varying])::text[]))))
            ELSE NULL::jsonb
        END, 'organizationId', t.organization_id, 'projectId', t.project_id, 'actorType', t.actor_type, 'actorRef', audit.history_ref(t.organization_id, t.actor_id), 'targetRef', audit.history_ref(t.organization_id, t.aggregate_id), 'commandRef', audit.history_ref(t.instance_id, t.command_id), 'groupRef', audit.history_ref(t.instance_id, t.group_id), 'sequence', t.event_sequence, 'applicationSequence', (t.applications #>> '{0,applicationSequence}'::text[]), 'positions', (t.applications #> '{0,positions}'::text[]))) AS details,
    false AS unconfirmed,
    NULL::timestamp with time zone AS related_at
   FROM audit.audit_entries t
  WHERE (t.origin = 'organization'::text);


--
-- Name: accounts; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.accounts (
    scope text NOT NULL,
    org text NOT NULL,
    binding text NOT NULL,
    customer text,
    billing_email text,
    audited_at timestamp with time zone,
    ledger_context text,
    purchase_reviews jsonb DEFAULT '{}'::jsonb NOT NULL,
    subscriptions jsonb DEFAULT '[]'::jsonb NOT NULL,
    review jsonb DEFAULT '[]'::jsonb NOT NULL,
    desired_profile text,
    history jsonb,
    managed jsonb DEFAULT '[]'::jsonb NOT NULL,
    rejection jsonb,
    synchronized boolean DEFAULT false NOT NULL,
    overdue boolean DEFAULT false NOT NULL,
    revision bigint DEFAULT 0 NOT NULL,
    pending jsonb,
    synced_at timestamp with time zone,
    overdue_since timestamp with time zone,
    plan_change jsonb,
    lease text,
    lease_until timestamp with time zone,
    CONSTRAINT accounts_pending_check CHECK ((jsonb_typeof(pending) = 'object'::text))
);


--
-- Name: checkouts; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.checkouts (
    scope text NOT NULL,
    transaction_id text,
    price text NOT NULL,
    checkout_key text NOT NULL,
    customer text NOT NULL,
    closed boolean DEFAULT false NOT NULL,
    mismatch boolean DEFAULT false NOT NULL,
    request_id text,
    quantity integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT checkouts_quantity_check CHECK ((quantity > 0))
);


--
-- Name: credit_entries; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.credit_entries (
    scope text NOT NULL,
    org text NOT NULL,
    purchase text NOT NULL,
    line text NOT NULL,
    kind text NOT NULL,
    delta numeric(30,0) NOT NULL,
    CONSTRAINT credit_entries_check CHECK ((((kind = 'grant'::text) AND (delta > (0)::numeric)) OR ((kind = 'reversal'::text) AND (delta < (0)::numeric)))),
    CONSTRAINT credit_entries_kind_check CHECK ((kind = ANY (ARRAY['grant'::text, 'reversal'::text])))
);


--
-- Name: notices; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.notices (
    scope text NOT NULL,
    event_id text NOT NULL,
    org text NOT NULL,
    digest text NOT NULL
);


--
-- Name: pgmigrations; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: billing; Owner: -
--

CREATE SEQUENCE billing.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: billing; Owner: -
--

ALTER SEQUENCE billing.pgmigrations_id_seq OWNED BY billing.pgmigrations.id;


--
-- Name: purchases; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.purchases (
    scope text NOT NULL,
    org text NOT NULL,
    purchase text NOT NULL,
    currency text NOT NULL,
    amount numeric(24,0) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    paid_at timestamp with time zone,
    lines jsonb NOT NULL,
    CONSTRAINT purchases_amount_check CHECK ((amount >= (0)::numeric))
);


--
-- Name: receipts; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.receipts (
    scope text NOT NULL,
    event_id text NOT NULL,
    customer text NOT NULL,
    reported_customer text NOT NULL,
    transaction_id text,
    kind text NOT NULL,
    target jsonb,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    reconciled_at timestamp with time zone
);


--
-- Name: recovery; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.recovery (
    token_hash text NOT NULL,
    scope text NOT NULL,
    org text NOT NULL,
    owner_id text NOT NULL,
    debt_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL
);


--
-- Name: refunds; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.refunds (
    scope text NOT NULL,
    org text NOT NULL,
    purchase text NOT NULL,
    refund text NOT NULL,
    amount numeric(24,0) NOT NULL,
    CONSTRAINT refunds_amount_check CHECK ((amount >= (0)::numeric))
);


--
-- Name: scan; Type: TABLE; Schema: billing; Owner: -
--

CREATE TABLE billing.scan (
    scope text NOT NULL,
    cursor text
);


--
-- Name: epoch; Type: TABLE; Schema: cache; Owner: -
--

CREATE TABLE cache.epoch (
    id boolean DEFAULT true NOT NULL,
    value uuid DEFAULT gen_random_uuid() NOT NULL,
    CONSTRAINT epoch_id_check CHECK (id)
);


--
-- Name: tag_changes; Type: TABLE; Schema: cache; Owner: -
--

CREATE TABLE cache.tag_changes (
    id bigint NOT NULL,
    xid xid8 DEFAULT pg_current_xact_id() NOT NULL,
    tags text[] NOT NULL,
    versions bigint[] NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: tag_changes_id_seq; Type: SEQUENCE; Schema: cache; Owner: -
--

CREATE SEQUENCE cache.tag_changes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: tag_changes_id_seq; Type: SEQUENCE OWNED BY; Schema: cache; Owner: -
--

ALTER SEQUENCE cache.tag_changes_id_seq OWNED BY cache.tag_changes.id;


--
-- Name: tag_version_seq; Type: SEQUENCE; Schema: cache; Owner: -
--

CREATE SEQUENCE cache.tag_version_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: tag_versions; Type: TABLE; Schema: cache; Owner: -
--

CREATE TABLE cache.tag_versions (
    tag text NOT NULL,
    version bigint NOT NULL
);


--
-- Name: transaction_completion; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.transaction_completion (
    workflow_id text NOT NULL,
    function_num integer NOT NULL,
    output text,
    error text,
    created_at bigint DEFAULT ((EXTRACT(epoch FROM now()) * (1000)::numeric))::bigint NOT NULL
);


--
-- Name: pgmigrations; Type: TABLE; Schema: events; Owner: -
--

CREATE TABLE events.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: events; Owner: -
--

CREATE SEQUENCE events.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: events; Owner: -
--

ALTER SEQUENCE events.pgmigrations_id_seq OWNED BY events.pgmigrations.id;


--
-- Name: application; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    name character varying(128) NOT NULL,
    display_name character varying(256) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone
);


--
-- Name: application_user; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_user (
    id text NOT NULL,
    global_user_id text,
    first_name text,
    last_name text,
    social_image text,
    realm_id uuid NOT NULL,
    kind text DEFAULT 'application'::text NOT NULL,
    CONSTRAINT application_user_kind_check CHECK ((kind = 'application'::text))
);


--
-- Name: auth_realm; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_realm (
    id uuid DEFAULT uuidv7() NOT NULL,
    kind text NOT NULL,
    application_id uuid,
    enabled boolean DEFAULT false NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    CONSTRAINT auth_realm_owner CHECK ((((kind = 'platform'::text) AND (application_id IS NULL)) OR ((kind = 'application'::text) AND (application_id IS NOT NULL)))),
    CONSTRAINT auth_realm_revision_check CHECK ((revision > 0))
);


--
-- Name: auth_user; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_user (
    id text NOT NULL,
    realm_id uuid NOT NULL,
    email text NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    phone_number character varying(32),
    phone_number_verified boolean DEFAULT false NOT NULL,
    synthetic_email boolean DEFAULT false NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    credentials_version integer DEFAULT 1 NOT NULL,
    pending_email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    two_factor_enabled boolean DEFAULT false NOT NULL,
    CONSTRAINT auth_user_check CHECK (((NOT phone_number_verified) OR (phone_number IS NOT NULL))),
    CONSTRAINT auth_user_credentials_version_check CHECK ((credentials_version > 0)),
    CONSTRAINT auth_user_email_check CHECK (((email <> ''::text) AND (email = lower(btrim(email))))),
    CONSTRAINT auth_user_phone_number_check CHECK (((phone_number)::text ~ '^[+][1-9][0-9]{6,14}$'::text)),
    CONSTRAINT auth_user_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'blocked'::character varying])::text[])))
);


--
-- Name: application_identity; Type: VIEW; Schema: iam; Owner: -
--

CREATE VIEW iam.application_identity AS
 SELECT u.id,
    u.realm_id,
    u.email,
    u.email_verified,
    u.phone_number,
    u.phone_number_verified,
    u.synthetic_email,
    u.status,
    u.credentials_version,
    u.pending_email,
    u.created_at,
    u.updated_at,
    r.application_id,
    p.first_name,
    p.last_name,
    p.social_image AS image,
    p.global_user_id,
    concat_ws(' '::text, NULLIF(btrim(p.first_name), ''::text), NULLIF(btrim(p.last_name), ''::text)) AS name
   FROM ((iam.auth_user u
     JOIN iam.application_user p USING (realm_id, id))
     JOIN iam.auth_realm r ON ((r.id = u.realm_id)));


--
-- Name: auth_configuration; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_configuration (
    realm_id uuid CONSTRAINT application_auth_configuration_application_id_not_null NOT NULL,
    resource text,
    registration_mode character varying(16) DEFAULT 'disabled'::character varying CONSTRAINT application_auth_configuration_registration_mode_not_null NOT NULL,
    password_sign_up_enabled boolean DEFAULT false CONSTRAINT application_auth_configuratio_password_sign_up_enabled_not_null NOT NULL,
    password_sign_in_enabled boolean DEFAULT false CONSTRAINT application_auth_configuratio_password_sign_in_enabled_not_null NOT NULL,
    password_reset_enabled boolean DEFAULT false CONSTRAINT application_auth_configuration_password_reset_enabled_not_null NOT NULL,
    email_verification_required boolean DEFAULT true CONSTRAINT application_auth_configurat_email_verification_require_not_null NOT NULL,
    email_otp_sign_in_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_email_otp_sign_in_enabled_not_null NOT NULL,
    email_otp_sign_up_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_email_otp_sign_up_enabled_not_null NOT NULL,
    phone_otp_sign_in_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_phone_otp_sign_in_enabled_not_null NOT NULL,
    phone_otp_sign_up_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_phone_otp_sign_up_enabled_not_null NOT NULL,
    access_token_ttl_seconds integer DEFAULT 900 CONSTRAINT application_auth_configuratio_access_token_ttl_seconds_not_null NOT NULL,
    id_token_ttl_seconds integer DEFAULT 3600 CONSTRAINT application_auth_configuration_id_token_ttl_seconds_not_null NOT NULL,
    refresh_token_ttl_seconds integer DEFAULT 2592000 CONSTRAINT application_auth_configurati_refresh_token_ttl_seconds_not_null NOT NULL,
    session_ttl_seconds integer DEFAULT 2592000 CONSTRAINT application_auth_configuration_session_ttl_seconds_not_null NOT NULL,
    secret_key_version integer CONSTRAINT application_auth_configuration_secret_key_version_not_null NOT NULL,
    default_locale character varying(35) DEFAULT 'en'::character varying CONSTRAINT application_auth_configuration_default_locale_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_auth_configuration_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_auth_configuration_updated_at_not_null NOT NULL,
    CONSTRAINT application_auth_configuration_access_ttl_check CHECK (((access_token_ttl_seconds >= 300) AND (access_token_ttl_seconds <= 1800))),
    CONSTRAINT application_auth_configuration_id_ttl_check CHECK (((id_token_ttl_seconds >= 300) AND (id_token_ttl_seconds <= 3600))),
    CONSTRAINT application_auth_configuration_otp_flags_check CHECK (((NOT email_otp_sign_up_enabled) OR email_otp_sign_in_enabled)),
    CONSTRAINT application_auth_configuration_phone_otp_flags_check CHECK (((NOT phone_otp_sign_up_enabled) OR phone_otp_sign_in_enabled)),
    CONSTRAINT application_auth_configuration_refresh_ttl_check CHECK (((refresh_token_ttl_seconds >= 86400) AND (refresh_token_ttl_seconds <= 2592000))),
    CONSTRAINT application_auth_configuration_registration_mode_check CHECK (((registration_mode)::text = ANY ((ARRAY['open'::character varying, 'disabled'::character varying])::text[]))),
    CONSTRAINT application_auth_configuration_secret_version_check CHECK ((secret_key_version > 0)),
    CONSTRAINT application_auth_configuration_session_ttl_check CHECK (((session_ttl_seconds >= 86400) AND (session_ttl_seconds <= 2592000)))
);


--
-- Name: application_policy; Type: VIEW; Schema: iam; Owner: -
--

CREATE VIEW iam.application_policy AS
 SELECT r.application_id,
    r.enabled AS realm_enabled,
    r.revision,
    c.realm_id,
    c.resource,
    c.registration_mode,
    c.password_sign_up_enabled,
    c.password_sign_in_enabled,
    c.password_reset_enabled,
    c.email_verification_required,
    c.email_otp_sign_in_enabled,
    c.email_otp_sign_up_enabled,
    c.phone_otp_sign_in_enabled,
    c.phone_otp_sign_up_enabled,
    c.access_token_ttl_seconds,
    c.id_token_ttl_seconds,
    c.refresh_token_ttl_seconds,
    c.session_ttl_seconds,
    c.secret_key_version,
    c.default_locale,
    c.created_at,
    c.updated_at
   FROM (iam.auth_configuration c
     JOIN iam.auth_realm r ON ((c.realm_id = r.id)))
  WHERE (r.kind = 'application'::text);


--
-- Name: application_registration_confirmation; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_registration_confirmation (
    id uuid DEFAULT uuidv7() NOT NULL,
    application_id uuid NOT NULL,
    application_user_id text CONSTRAINT application_registration_confirmat_application_user_id_not_null NOT NULL,
    organization_id uuid NOT NULL,
    policy_revision integer NOT NULL,
    completed_at timestamp with time zone NOT NULL,
    realm_id uuid NOT NULL
);


--
-- Name: command_result; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.command_result (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    command_id text NOT NULL,
    operation text NOT NULL,
    input_hash text NOT NULL,
    result jsonb NOT NULL
);


--
-- Name: organization_update_result; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.organization_update_result (
    organization_id uuid NOT NULL,
    actor_id text NOT NULL,
    command_id text NOT NULL,
    input_hash text NOT NULL,
    outcome jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    media_settled_at timestamp with time zone,
    event_accepted_at timestamp with time zone
);


--
-- Name: applied_commands; Type: VIEW; Schema: iam; Owner: -
--

CREATE VIEW iam.applied_commands AS
 WITH applied(command_id, command, organization_id, application) AS (
         SELECT command_result.command_id,
            (command_result.result #>> '{value,fact,command}'::text[]) AS "?column?",
            NULL::text AS text,
            (command_result.result #> '{value,fact,application}'::text[]) AS "?column?"
           FROM iam.command_result
          WHERE (command_result.operation = ANY (ARRAY['operatorAccess'::text, 'ownershipProposal'::text, 'lifecycle'::text]))
        UNION ALL
         SELECT command_result.command_id,
            'organizationCreate'::text,
            NULL::text,
            (command_result.result -> 'value'::text)
           FROM iam.command_result
          WHERE (command_result.operation = 'organizationCreate.application'::text)
        UNION ALL
         SELECT organization_update_result.command_id,
            'organizationUpdate'::text,
            (organization_update_result.organization_id)::text AS organization_id,
            (organization_update_result.outcome -> 'application'::text)
           FROM iam.organization_update_result
        UNION ALL
         SELECT command_result.command_id,
                CASE command_result.operation
                    WHEN 'projectUpdate'::text THEN command_result.operation
                    ELSE 'projectCreate'::text
                END AS "case",
            (command_result.result #>> '{value,organizationId}'::text[]),
            (command_result.result #> '{value,application}'::text[])
           FROM iam.command_result
          WHERE (command_result.operation = ANY (ARRAY['projectCreate.application'::text, 'projectUpdate'::text]))
        UNION ALL
         SELECT (command_result.result #>> '{value,publication,commandId}'::text[]),
            'purge'::text,
            NULL::text,
            (command_result.result #> '{value,fact,application}'::text[])
           FROM iam.command_result
          WHERE (command_result.operation = 'purge.release'::text)
        UNION ALL
         SELECT (c.result #>> '{value,publication,commandId}'::text[]),
            'projectDelete'::text,
            (c.result #>> '{value,publication,organizationId}'::text[]),
            a.item
           FROM iam.command_result c,
            LATERAL jsonb_array_elements((c.result #> '{value,applications}'::text[])) a(item)
          WHERE (c.operation = 'purge.release'::text)
        )
 SELECT command_id,
    command,
    organization_id,
    (application ->> 'groupId'::text) AS group_id,
    ((application ->> 'appliedAt'::text))::timestamp with time zone AS occurred_at,
    (application ->> 'applicationSequence'::text) AS application_sequence,
    (application -> 'positions'::text) AS positions
   FROM applied
  WHERE ((application ->> 'appliedAt'::text) IS NOT NULL);


--
-- Name: audit_application_order; Type: SEQUENCE; Schema: iam; Owner: -
--

CREATE SEQUENCE iam.audit_application_order
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: auth_account; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_account (
    id text CONSTRAINT application_account_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_account_application_id_not_null NOT NULL,
    user_id text CONSTRAINT application_account_user_id_not_null NOT NULL,
    account_id text CONSTRAINT application_account_account_id_not_null NOT NULL,
    provider_id text CONSTRAINT application_account_provider_id_not_null NOT NULL,
    access_token text,
    refresh_token text,
    access_token_expires_at timestamp with time zone,
    refresh_token_expires_at timestamp with time zone,
    scope text,
    id_token text,
    password text,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_account_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_account_updated_at_not_null NOT NULL
);


--
-- Name: auth_authorization_context; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_authorization_context (
    id text CONSTRAINT application_authorization_context_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_authorization_context_application_id_not_null NOT NULL,
    client_id text CONSTRAINT application_authorization_context_client_id_not_null NOT NULL,
    redirect_uri_hash text CONSTRAINT application_authorization_context_redirect_uri_hash_not_null NOT NULL,
    post_login_return_path_hash text CONSTRAINT application_authorization_c_post_login_return_path_has_not_null NOT NULL,
    state text CONSTRAINT application_authorization_context_state_not_null NOT NULL,
    nonce text CONSTRAINT application_authorization_context_nonce_not_null NOT NULL,
    code_challenge text CONSTRAINT application_authorization_context_code_challenge_not_null NOT NULL,
    code_challenge_method character varying(8) DEFAULT 'S256'::character varying CONSTRAINT application_authorization_contex_code_challenge_method_not_null NOT NULL,
    scopes text[] CONSTRAINT application_authorization_context_scopes_not_null NOT NULL,
    resource text CONSTRAINT application_authorization_context_resource_not_null NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '00:10:00'::interval) CONSTRAINT application_authorization_context_expires_at_not_null NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_authorization_context_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_authorization_context_updated_at_not_null NOT NULL,
    channel character varying(16) DEFAULT 'headless'::character varying CONSTRAINT application_authorization_context_channel_not_null NOT NULL,
    failed_attempts smallint DEFAULT 0 CONSTRAINT application_authorization_context_failed_attempts_not_null NOT NULL,
    started_at timestamp with time zone DEFAULT now() CONSTRAINT application_authorization_context_started_at_not_null NOT NULL,
    secret_key_version integer NOT NULL,
    two_factor_cookie text,
    CONSTRAINT application_authorization_context_channel_check CHECK (((channel)::text = 'headless'::text)),
    CONSTRAINT application_authorization_context_failed_attempts_check CHECK ((failed_attempts >= 0)),
    CONSTRAINT application_authorization_context_pkce_check CHECK (((code_challenge_method)::text = 'S256'::text)),
    CONSTRAINT application_authorization_context_scopes_check CHECK ((cardinality(scopes) > 0)),
    CONSTRAINT application_authorization_context_started_at_check CHECK ((started_at <= created_at)),
    CONSTRAINT application_authorization_context_ttl_check CHECK ((expires_at = (created_at + '00:10:00'::interval)))
);


--
-- Name: auth_delivery; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_delivery (
    id uuid DEFAULT uuidv7() NOT NULL,
    realm_id uuid NOT NULL,
    verification_id text NOT NULL,
    purpose text NOT NULL,
    envelope text NOT NULL,
    key_version integer NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid,
    delivery_id uuid,
    forwarded_at timestamp with time zone,
    CONSTRAINT auth_delivery_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT auth_delivery_envelope_check CHECK ((envelope ~~ 'iam-auth-keyring.v1.%'::text)),
    CONSTRAINT auth_delivery_envelope_version_check CHECK ((split_part(envelope, '.'::text, 3) = (key_version)::text)),
    CONSTRAINT auth_delivery_key_version_check CHECK ((key_version > 0)),
    CONSTRAINT auth_delivery_purpose_check CHECK ((purpose = ANY (ARRAY['verify'::text, 'change'::text, 'recovery'::text, 'email_otp'::text, 'phone_otp'::text])))
);


--
-- Name: auth_delivery_profile; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_delivery_profile (
    realm_id uuid CONSTRAINT application_auth_delivery_profile_application_id_not_null NOT NULL,
    transport_profile character varying(128) CONSTRAINT application_auth_delivery_profile_transport_profile_not_null NOT NULL,
    sender_identity character varying(320) CONSTRAINT application_auth_delivery_profile_sender_identity_not_null NOT NULL,
    email_verification_template_id character varying(128) CONSTRAINT application_auth_delivery_p_email_verification_templat_not_null NOT NULL,
    password_reset_template_id character varying(128) CONSTRAINT application_auth_delivery_p_password_reset_template_id_not_null NOT NULL,
    email_otp_sign_in_template_id character varying(128) CONSTRAINT application_auth_delivery_p_email_otp_sign_in_template_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_auth_delivery_profile_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_auth_delivery_profile_updated_at_not_null NOT NULL,
    updated_by text CONSTRAINT application_auth_delivery_profile_updated_by_not_null NOT NULL,
    CONSTRAINT application_auth_delivery_templates_distinct_check CHECK ((((email_verification_template_id)::text <> (password_reset_template_id)::text) AND ((email_verification_template_id)::text <> (email_otp_sign_in_template_id)::text) AND ((password_reset_template_id)::text <> (email_otp_sign_in_template_id)::text)))
);


--
-- Name: auth_headless_account_ticket; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_headless_account_ticket (
    id text CONSTRAINT application_headless_account_ticket_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_headless_account_ticket_application_id_not_null NOT NULL,
    session_id text CONSTRAINT application_headless_account_ticket_session_id_not_null NOT NULL,
    user_id text CONSTRAINT application_headless_account_ticket_user_id_not_null NOT NULL,
    client_id text CONSTRAINT application_headless_account_ticket_client_id_not_null NOT NULL,
    kind character varying(16) CONSTRAINT application_headless_account_ticket_kind_not_null NOT NULL,
    provider character varying(64) CONSTRAINT application_headless_account_ticket_provider_not_null NOT NULL,
    return_uri text CONSTRAINT application_headless_account_ticket_return_uri_not_null NOT NULL,
    expires_at timestamp with time zone CONSTRAINT application_headless_account_ticket_expires_at_not_null NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_headless_account_ticket_created_at_not_null NOT NULL,
    grant_id uuid NOT NULL,
    token_expires_at timestamp with time zone NOT NULL,
    CONSTRAINT application_headless_account_ticket_kind_check CHECK (((kind)::text = ANY ((ARRAY['launch'::character varying, 'return'::character varying])::text[]))),
    CONSTRAINT application_headless_account_ticket_return_uri_check CHECK (((char_length(return_uri) >= 1) AND (char_length(return_uri) <= 2048)))
);


--
-- Name: auth_headless_social_ticket; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_headless_social_ticket (
    id text CONSTRAINT application_headless_social_ticket_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_headless_social_ticket_application_id_not_null NOT NULL,
    context_id text CONSTRAINT application_headless_social_ticket_context_id_not_null NOT NULL,
    kind character varying(16) CONSTRAINT application_headless_social_ticket_kind_not_null NOT NULL,
    verify_uri text,
    provider character varying(64) CONSTRAINT application_headless_social_ticket_provider_not_null NOT NULL,
    expires_at timestamp with time zone CONSTRAINT application_headless_social_ticket_expires_at_not_null NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_headless_social_ticket_created_at_not_null NOT NULL,
    CONSTRAINT application_headless_social_ticket_kind_check CHECK (((kind)::text = ANY ((ARRAY['launch'::character varying, 'error'::character varying])::text[])))
);


--
-- Name: auth_jwks; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_jwks (
    id text CONSTRAINT application_jwks_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_jwks_application_id_not_null NOT NULL,
    public_key text CONSTRAINT application_jwks_public_key_not_null NOT NULL,
    private_key text CONSTRAINT application_jwks_private_key_not_null NOT NULL,
    private_key_key_version integer,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_jwks_created_at_not_null NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT application_jwks_private_key_version_check CHECK ((private_key_key_version > 0)),
    CONSTRAINT jwks_private_key_encoding CHECK (((private_key_key_version IS NULL) OR ((private_key ~~ 'iam-auth-keyring.v1.%'::text) AND (split_part(private_key, '.'::text, 3) = (private_key_key_version)::text))))
);


--
-- Name: auth_origin; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_origin (
    id uuid DEFAULT uuidv7() CONSTRAINT application_auth_origin_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_auth_origin_application_id_not_null NOT NULL,
    origin text CONSTRAINT application_auth_origin_origin_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_auth_origin_created_at_not_null NOT NULL,
    CONSTRAINT application_auth_origin_normalized_check CHECK (((origin ~ '^https://[^/?#@]+$'::text) OR (origin ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?$'::text)))
);


--
-- Name: auth_provider; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_provider (
    id uuid DEFAULT uuidv7() CONSTRAINT application_auth_provider_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_auth_provider_application_id_not_null NOT NULL,
    provider character varying(64) CONSTRAINT application_auth_provider_provider_not_null NOT NULL,
    enabled boolean DEFAULT false CONSTRAINT application_auth_provider_enabled_not_null NOT NULL,
    encrypted_client_id text CONSTRAINT application_auth_provider_encrypted_client_id_not_null NOT NULL,
    encrypted_client_secret text CONSTRAINT application_auth_provider_encrypted_client_secret_not_null NOT NULL,
    secret_key_version integer CONSTRAINT application_auth_provider_secret_key_version_not_null NOT NULL,
    scopes_json jsonb DEFAULT '[]'::jsonb CONSTRAINT application_auth_provider_scopes_json_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_auth_provider_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_auth_provider_updated_at_not_null NOT NULL,
    updated_by text CONSTRAINT application_auth_provider_updated_by_not_null NOT NULL,
    CONSTRAINT application_auth_provider_ciphertext_check CHECK (((encrypted_client_id ~~ 'iam-auth-keyring.v1.%'::text) AND (encrypted_client_secret ~~ 'iam-auth-keyring.v1.%'::text))),
    CONSTRAINT application_auth_provider_name_check CHECK (((provider)::text ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'::text)),
    CONSTRAINT application_auth_provider_scopes_check CHECK ((jsonb_typeof(scopes_json) = 'array'::text)),
    CONSTRAINT application_auth_provider_secret_version_check CHECK (((secret_key_version > 0) AND (split_part(encrypted_client_id, '.'::text, 3) = (secret_key_version)::text) AND (split_part(encrypted_client_secret, '.'::text, 3) = (secret_key_version)::text)))
);


--
-- Name: auth_session; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_session (
    id text CONSTRAINT application_session_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_session_application_id_not_null NOT NULL,
    user_id text CONSTRAINT application_session_user_id_not_null NOT NULL,
    token text CONSTRAINT application_session_token_not_null NOT NULL,
    expires_at timestamp with time zone CONSTRAINT application_session_expires_at_not_null NOT NULL,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_session_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_session_updated_at_not_null NOT NULL,
    operator_epoch integer,
    operator_session boolean DEFAULT false NOT NULL,
    factor_state text DEFAULT 'primary'::text NOT NULL,
    CONSTRAINT auth_session_check CHECK ((operator_session = (operator_epoch IS NOT NULL))),
    CONSTRAINT auth_session_factor_state_check CHECK ((factor_state = ANY (ARRAY['primary'::text, 'setup'::text, 'verified'::text])))
);


--
-- Name: auth_two_factor; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_two_factor (
    id text NOT NULL,
    realm_id uuid NOT NULL,
    user_id text NOT NULL,
    secret text NOT NULL,
    backup_codes text NOT NULL,
    verified boolean DEFAULT false NOT NULL,
    failed_verification_count integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    setup_session_id text
);


--
-- Name: auth_verification; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.auth_verification (
    id text CONSTRAINT application_verification_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_verification_application_id_not_null NOT NULL,
    identifier text CONSTRAINT application_verification_identifier_not_null NOT NULL,
    value text CONSTRAINT application_verification_value_not_null NOT NULL,
    expires_at timestamp with time zone CONSTRAINT application_verification_expires_at_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_verification_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_verification_updated_at_not_null NOT NULL,
    purpose text,
    user_id text,
    address text,
    credentials_version integer,
    session_id text,
    consumed_at timestamp with time zone,
    continuation_hash text,
    recovery_token_hash text,
    CONSTRAINT verification_binding CHECK (((purpose IS NULL) OR ((purpose = ANY (ARRAY['email_otp'::text, 'phone_otp'::text])) AND (address IS NOT NULL) AND ((user_id IS NULL) = (credentials_version IS NULL))) OR ((purpose = ANY (ARRAY['change'::text, 'verify'::text, 'recovery'::text])) AND (user_id IS NOT NULL) AND (address IS NOT NULL) AND (credentials_version IS NOT NULL) AND ((purpose <> 'change'::text) OR (session_id IS NOT NULL))))),
    CONSTRAINT verification_owner CHECK (((session_id IS NULL) OR (user_id IS NOT NULL)))
);


--
-- Name: instance_notice; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.instance_notice (
    id uuid NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    send_at timestamp with time zone NOT NULL,
    recipients integer DEFAULT 0 NOT NULL
);


--
-- Name: instance_settings; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.instance_settings (
    instance text NOT NULL,
    revision integer NOT NULL,
    resumed_at timestamp with time zone,
    maintenance boolean NOT NULL,
    settings jsonb NOT NULL,
    CONSTRAINT instance_settings_check CHECK ((((settings ->> 'maintenance'::text))::boolean = maintenance)),
    CONSTRAINT instance_settings_settings_check CHECK (((settings ->> 'registration'::text) = ANY (ARRAY['OPEN'::text, 'INVITE_ONLY'::text, 'CLOSED'::text])))
);


--
-- Name: lifecycle_command; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.lifecycle_command (
    scoped_key text NOT NULL,
    input_digest text NOT NULL,
    command_id text NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid,
    outcome jsonb NOT NULL,
    settled boolean DEFAULT false NOT NULL,
    account_lookup text,
    CONSTRAINT lifecycle_command_check CHECK (((account_lookup IS NULL) OR (project_id IS NOT NULL)))
);


--
-- Name: oauth_access_token; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.oauth_access_token (
    id text CONSTRAINT application_oauth_access_token_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_oauth_access_token_application_id_not_null NOT NULL,
    token text,
    client_id text CONSTRAINT application_oauth_access_token_client_id_not_null NOT NULL,
    session_id text,
    user_id text NOT NULL,
    reference_id text,
    refresh_id text,
    expires_at timestamp with time zone CONSTRAINT application_oauth_access_token_expires_at_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_access_token_created_at_not_null NOT NULL,
    scopes text[] CONSTRAINT application_oauth_access_token_scopes_not_null NOT NULL,
    authorization_code_id text NOT NULL,
    resources text[],
    requested_user_info_claims text[],
    revoked timestamp with time zone,
    confirmation jsonb,
    grant_id uuid NOT NULL
);


--
-- Name: oauth_client; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.oauth_client (
    id text CONSTRAINT application_oauth_client_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_oauth_client_application_id_not_null NOT NULL,
    client_id text CONSTRAINT application_oauth_client_client_id_not_null NOT NULL,
    client_secret text,
    disabled boolean DEFAULT false CONSTRAINT application_oauth_client_disabled_not_null NOT NULL,
    skip_consent boolean DEFAULT true CONSTRAINT application_oauth_client_skip_consent_not_null NOT NULL,
    subject_type text,
    scopes text[],
    user_id text,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_client_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_client_updated_at_not_null NOT NULL,
    name text,
    uri text,
    icon text,
    contacts text[],
    tos text,
    policy text,
    software_id text,
    software_version text,
    software_statement text,
    redirect_uris text[] CONSTRAINT application_oauth_client_redirect_uris_not_null NOT NULL,
    token_endpoint_auth_method text CONSTRAINT application_oauth_client_token_endpoint_auth_method_not_null NOT NULL,
    grant_types text[] DEFAULT ARRAY['authorization_code'::text, 'refresh_token'::text] CONSTRAINT application_oauth_client_grant_types_not_null NOT NULL,
    response_types text[] DEFAULT ARRAY['code'::text] CONSTRAINT application_oauth_client_response_types_not_null NOT NULL,
    public boolean CONSTRAINT application_oauth_client_public_not_null NOT NULL,
    type text,
    require_pkce boolean DEFAULT true CONSTRAINT application_oauth_client_require_pkce_not_null NOT NULL,
    reference_id text,
    metadata jsonb,
    resource_audience text CONSTRAINT application_oauth_client_resource_audience_not_null NOT NULL,
    protocol_policy_version integer DEFAULT 1 CONSTRAINT application_oauth_client_protocol_policy_version_not_null NOT NULL,
    environment character varying(16) CONSTRAINT application_oauth_client_environment_not_null NOT NULL,
    created_by text CONSTRAINT application_oauth_client_created_by_not_null NOT NULL,
    updated_by text CONSTRAINT application_oauth_client_updated_by_not_null NOT NULL,
    revision integer DEFAULT 1 CONSTRAINT application_oauth_client_revision_not_null NOT NULL,
    deleted_at timestamp with time zone,
    previous_client_secret text,
    previous_client_secret_expires_at timestamp with time zone,
    client_discovery_id text,
    client_credentials_scopes text[] DEFAULT '{}'::text[] CONSTRAINT application_oauth_client_client_credentials_scopes_not_null NOT NULL,
    backchannel_logout_uri text,
    backchannel_logout_session_required boolean,
    application_type text,
    jwks text,
    jwks_uri text,
    dpop_bound_access_tokens boolean DEFAULT false CONSTRAINT application_oauth_client_dpop_bound_access_tokens_not_null NOT NULL,
    enable_end_session boolean DEFAULT true NOT NULL,
    CONSTRAINT application_oauth_client_environment_check CHECK (((environment)::text = ANY ((ARRAY['development'::character varying, 'production'::character varying])::text[]))),
    CONSTRAINT application_oauth_client_previous_secret_check CHECK ((((previous_client_secret IS NULL) = (previous_client_secret_expires_at IS NULL)) AND ((previous_client_secret IS NULL) OR (NOT public)))),
    CONSTRAINT application_oauth_client_protocol_policy_check CHECK (((protocol_policy_version = 1) AND (grant_types = ARRAY['authorization_code'::text, 'refresh_token'::text]) AND (response_types = ARRAY['code'::text]) AND require_pkce)),
    CONSTRAINT application_oauth_client_revision_check CHECK ((revision > 0)),
    CONSTRAINT oauth_client_web_check CHECK (((NOT public) AND (client_secret IS NOT NULL) AND (token_endpoint_auth_method = 'client_secret_basic'::text) AND skip_consent AND (NOT (type IS DISTINCT FROM 'web'::text))))
);


--
-- Name: oauth_client_resource; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.oauth_client_resource (
    id text CONSTRAINT application_oauth_client_resource_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_oauth_client_resource_application_id_not_null NOT NULL,
    client_id text CONSTRAINT application_oauth_client_resource_client_id_not_null NOT NULL,
    resource_id text CONSTRAINT application_oauth_client_resource_resource_id_not_null NOT NULL,
    metadata jsonb,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_client_resource_created_at_not_null NOT NULL
);


--
-- Name: oauth_consent; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.oauth_consent (
    id text CONSTRAINT application_oauth_consent_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_oauth_consent_application_id_not_null NOT NULL,
    client_id text CONSTRAINT application_oauth_consent_client_id_not_null NOT NULL,
    user_id text NOT NULL,
    reference_id text,
    scopes text[] CONSTRAINT application_oauth_consent_scopes_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_consent_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_consent_updated_at_not_null NOT NULL,
    resources text[],
    requested_user_info_claims text[]
);


--
-- Name: oauth_grant; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.oauth_grant (
    id uuid DEFAULT uuidv7() NOT NULL,
    realm_id uuid NOT NULL,
    client_id text NOT NULL,
    user_id text NOT NULL,
    session_id text,
    authorization_code_id text NOT NULL,
    consent_id text,
    resources text[] NOT NULL,
    scopes text[] NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT oauth_grant_check CHECK (((session_id IS NOT NULL) OR (revoked_at IS NOT NULL)))
);


--
-- Name: oauth_refresh_token; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.oauth_refresh_token (
    id text CONSTRAINT application_oauth_refresh_token_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_oauth_refresh_token_application_id_not_null NOT NULL,
    token_hash text CONSTRAINT application_oauth_refresh_token_token_not_null NOT NULL,
    client_id text CONSTRAINT application_oauth_refresh_token_client_id_not_null NOT NULL,
    session_id text,
    user_id text CONSTRAINT application_oauth_refresh_token_user_id_not_null NOT NULL,
    reference_id text,
    expires_at timestamp with time zone CONSTRAINT application_oauth_refresh_token_expires_at_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_refresh_token_created_at_not_null NOT NULL,
    revoked timestamp with time zone,
    auth_time timestamp with time zone,
    scopes text[] CONSTRAINT application_oauth_refresh_token_scopes_not_null NOT NULL,
    authorization_code_id text NOT NULL,
    resources text[],
    requested_user_info_claims text[],
    rotated_at timestamp with time zone,
    rotation_replay_response text,
    rotation_replay_expires_at timestamp with time zone,
    confirmation jsonb,
    grant_id uuid NOT NULL,
    predecessor_id text,
    end_reason text,
    CONSTRAINT oauth_refresh_token_check CHECK ((predecessor_id IS DISTINCT FROM id)),
    CONSTRAINT refresh_end CHECK (((revoked IS NULL) = (end_reason IS NULL))),
    CONSTRAINT refresh_end_reason CHECK ((end_reason = ANY (ARRAY['rotated'::text, 'consumed'::text, 'revoked'::text, 'replay'::text, 'session'::text, 'policy'::text, 'disabled'::text])))
);


--
-- Name: oauth_resource; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.oauth_resource (
    id text CONSTRAINT application_oauth_resource_id_not_null NOT NULL,
    realm_id uuid CONSTRAINT application_oauth_resource_application_id_not_null NOT NULL,
    identifier text CONSTRAINT application_oauth_resource_identifier_not_null NOT NULL,
    name text CONSTRAINT application_oauth_resource_name_not_null NOT NULL,
    access_token_ttl integer,
    refresh_token_ttl integer,
    signing_algorithm text,
    signing_key_id text,
    allowed_scopes text[],
    custom_claims jsonb,
    dpop_bound_access_tokens_required boolean DEFAULT false CONSTRAINT application_oauth_resource_dpop_bound_access_tokens_re_not_null NOT NULL,
    disabled boolean DEFAULT false CONSTRAINT application_oauth_resource_disabled_not_null NOT NULL,
    policy_version integer DEFAULT 1 CONSTRAINT application_oauth_resource_policy_version_not_null NOT NULL,
    metadata jsonb,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_resource_created_at_not_null NOT NULL,
    updated_at timestamp with time zone DEFAULT now() CONSTRAINT application_oauth_resource_updated_at_not_null NOT NULL
);


--
-- Name: observation_revision; Type: SEQUENCE; Schema: iam; Owner: -
--

CREATE SEQUENCE iam.observation_revision
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: operator_assignment; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.operator_assignment (
    user_id text NOT NULL,
    role text NOT NULL,
    role_epoch integer NOT NULL,
    assigned_by text NOT NULL,
    assigned_at timestamp with time zone DEFAULT now() NOT NULL,
    purpose text NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT operator_assignment_assigned_by_check CHECK ((btrim(assigned_by) <> ''::text)),
    CONSTRAINT operator_assignment_expiry_check CHECK (((role = 'Owner'::text) OR (expires_at IS NOT NULL))),
    CONSTRAINT operator_assignment_purpose_check CHECK (((btrim(purpose) <> ''::text) AND (length(purpose) <= 240))),
    CONSTRAINT operator_assignment_role_check CHECK ((role ~ '^[A-Za-z][A-Za-z0-9_.-]{0,63}$'::text))
);


--
-- Name: operator_assignment_role_epoch_seq; Type: SEQUENCE; Schema: iam; Owner: -
--

ALTER TABLE iam.operator_assignment ALTER COLUMN role_epoch ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME iam.operator_assignment_role_epoch_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: operator_invitation; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.operator_invitation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    email text NOT NULL,
    role text NOT NULL,
    invited_by text NOT NULL,
    issuer_epoch integer NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    purpose text NOT NULL,
    access_hours integer,
    CONSTRAINT operator_invitation_access_hours_check CHECK (((access_hours >= 1) AND (access_hours <= 8760))),
    CONSTRAINT operator_invitation_check CHECK ((user_id <> invited_by)),
    CONSTRAINT operator_invitation_expiry_check CHECK (((role = 'Owner'::text) OR (access_hours IS NOT NULL))),
    CONSTRAINT operator_invitation_purpose_check CHECK (((btrim(purpose) <> ''::text) AND (length(purpose) <= 240)))
);


--
-- Name: operator_state; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.operator_state (
    singleton boolean DEFAULT true NOT NULL,
    bootstrap_digest text,
    bootstrap_expires timestamp with time zone,
    bootstrap_actor text,
    bootstrap_user text,
    bootstrapped_at timestamp with time zone,
    revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT operator_state_singleton_check CHECK (singleton)
);


--
-- Name: organization; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.organization (
    lifecycle_state text DEFAULT 'ACTIVE'::text NOT NULL,
    provision_id text,
    initial_profile text,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(128) NOT NULL,
    display_name character varying(256) NOT NULL,
    logo_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    provisioning boolean DEFAULT false NOT NULL,
    logo_attachment_id text,
    resumed_at timestamp with time zone,
    lifecycle_generation integer DEFAULT 0 NOT NULL,
    request_id uuid,
    cutoff_at timestamp with time zone,
    purge_deadline_at timestamp with time zone,
    holds jsonb DEFAULT '{}'::jsonb NOT NULL,
    suspended boolean GENERATED ALWAYS AS (((holds @> '{"OPERATOR": {"active": true}}'::jsonb) OR (holds @> '{"BILLING": {"active": true}}'::jsonb))) STORED,
    CONSTRAINT organization_check CHECK ((((request_id IS NULL) = (cutoff_at IS NULL)) AND ((request_id IS NULL) = (purge_deadline_at IS NULL)))),
    CONSTRAINT organization_check1 CHECK ((purge_deadline_at = (cutoff_at + '720:00:00'::interval))),
    CONSTRAINT organization_check2 CHECK (((lifecycle_state = ANY (ARRAY['PENDING_DELETION'::text, 'PURGING'::text])) = (request_id IS NOT NULL))),
    CONSTRAINT organization_check3 CHECK (((lifecycle_state <> 'PURGED'::text) OR (deleted_at IS NOT NULL))),
    CONSTRAINT organization_lifecycle_generation_check CHECK ((lifecycle_generation >= 0)),
    CONSTRAINT organization_lifecycle_state_check CHECK ((lifecycle_state = ANY (ARRAY['PROVISIONING'::text, 'ACTIVE'::text, 'CANCELLING'::text, 'CANCELLED'::text, 'PENDING_DELETION'::text, 'PURGING'::text, 'PURGED'::text]))),
    CONSTRAINT organization_logo_pair CHECK (((logo_id IS NULL) = (logo_attachment_id IS NULL))),
    CONSTRAINT organization_provisioning_state CHECK (((provisioning = (lifecycle_state = ANY (ARRAY['PROVISIONING'::text, 'CANCELLING'::text, 'CANCELLED'::text]))) AND ((lifecycle_state <> 'CANCELLED'::text) OR (deleted_at IS NOT NULL))))
);


--
-- Name: organization_logo_preparation; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.organization_logo_preparation (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL,
    actor_id text NOT NULL,
    command_id text NOT NULL,
    input_hash text NOT NULL,
    file_id uuid NOT NULL,
    attachment_id text NOT NULL,
    cancelled_at timestamp with time zone,
    released_at timestamp with time zone,
    operation_types text[] NOT NULL,
    CONSTRAINT organization_logo_preparation_check CHECK (((released_at IS NULL) OR (cancelled_at IS NOT NULL))),
    CONSTRAINT organization_logo_preparation_operation_types_check CHECK ((cardinality(operation_types) > 0))
);


--
-- Name: organization_member; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.organization_member (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    user_id text NOT NULL,
    is_owner boolean DEFAULT false NOT NULL,
    invited_by character varying(128),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: owner_invitation; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.owner_invitation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    handle text NOT NULL,
    display_name text NOT NULL,
    profile_code text NOT NULL,
    initiator text NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
    accepted_by text,
    accepted_provision_id text,
    CONSTRAINT invitation_acceptance_pair CHECK (((accepted_by IS NULL) = (accepted_provision_id IS NULL)))
);


--
-- Name: pgmigrations; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: iam; Owner: -
--

CREATE SEQUENCE iam.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: iam; Owner: -
--

ALTER SEQUENCE iam.pgmigrations_id_seq OWNED BY iam.pgmigrations.id;


--
-- Name: platform_user; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.platform_user (
    id text NOT NULL,
    realm_id uuid NOT NULL,
    kind text DEFAULT 'platform'::text NOT NULL,
    first_name text,
    last_name text,
    locale character varying(10),
    avatar_file_id text,
    avatar_attachment_id text,
    social_image text,
    CONSTRAINT platform_user_avatar_check CHECK (((avatar_file_id IS NULL) = (avatar_attachment_id IS NULL))),
    CONSTRAINT platform_user_kind_check CHECK ((kind = 'platform'::text))
);


--
-- Name: platform_identity; Type: VIEW; Schema: iam; Owner: -
--

CREATE VIEW iam.platform_identity AS
 SELECT u.id,
    u.realm_id,
    u.email,
    u.email_verified,
    u.phone_number,
    u.phone_number_verified,
    u.synthetic_email,
    u.status,
    u.credentials_version,
    u.pending_email,
    u.created_at,
    u.updated_at,
    p.first_name,
    p.last_name,
    p.social_image AS image,
    p.avatar_file_id,
    p.locale,
    concat_ws(' '::text, NULLIF(btrim(p.first_name), ''::text), NULLIF(btrim(p.last_name), ''::text)) AS name,
    u.two_factor_enabled
   FROM (iam.auth_user u
     JOIN iam.platform_user p USING (realm_id, id));


--
-- Name: policy_snapshots; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.policy_snapshots (
    scope text NOT NULL,
    target text NOT NULL,
    snapshot jsonb NOT NULL
);


--
-- Name: project; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.project (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    name character varying(63) NOT NULL,
    display_name character varying(255) NOT NULL,
    status iam.project_status DEFAULT 'active'::iam.project_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    provisioning boolean DEFAULT false NOT NULL,
    lifecycle_state text DEFAULT 'ACTIVE'::text NOT NULL,
    resumed_at timestamp with time zone,
    lifecycle_generation integer DEFAULT 0 NOT NULL,
    request_id uuid,
    cutoff_at timestamp with time zone,
    purge_deadline_at timestamp with time zone,
    holds jsonb DEFAULT '{}'::jsonb NOT NULL,
    suspended boolean GENERATED ALWAYS AS (((holds @> '{"OPERATOR": {"active": true}}'::jsonb) OR (holds @> '{"BILLING": {"active": true}}'::jsonb))) STORED,
    CONSTRAINT project_check CHECK ((((request_id IS NULL) = (cutoff_at IS NULL)) AND ((request_id IS NULL) = (purge_deadline_at IS NULL)))),
    CONSTRAINT project_check1 CHECK ((purge_deadline_at = (cutoff_at + '720:00:00'::interval))),
    CONSTRAINT project_check2 CHECK (((lifecycle_state = ANY (ARRAY['PENDING_DELETION'::text, 'PURGING'::text])) = (request_id IS NOT NULL))),
    CONSTRAINT project_check3 CHECK (((lifecycle_state <> 'PURGED'::text) OR (deleted_at IS NOT NULL))),
    CONSTRAINT project_display_name_not_blank_check CHECK ((btrim((display_name)::text) <> ''::text)),
    CONSTRAINT project_holds_check CHECK ((NOT (holds ? 'BILLING'::text))),
    CONSTRAINT project_lifecycle_generation_check CHECK ((lifecycle_generation >= 0)),
    CONSTRAINT project_lifecycle_state_check CHECK ((lifecycle_state = ANY (ARRAY['ACTIVE'::text, 'PENDING_DELETION'::text, 'PURGING'::text, 'PURGED'::text]))),
    CONSTRAINT project_name_format_check CHECK (((length((name)::text) >= 3) AND ((name)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)))
);


--
-- Name: purge_claim; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.purge_claim (
    request_id uuid NOT NULL,
    command_id text NOT NULL,
    projects uuid[] NOT NULL
);


--
-- Name: resource_management; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.resource_management (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    resource_kind character varying(64) NOT NULL,
    resource_id uuid NOT NULL,
    management_mode character varying(32) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT resource_management_kind_not_empty CHECK (((resource_kind)::text <> ''::text)),
    CONSTRAINT resource_management_mode_check CHECK (((management_mode)::text = ANY ((ARRAY['organization'::character varying, 'service'::character varying])::text[])))
);


--
-- Name: role; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.role (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    domain character varying(128) NOT NULL,
    name character varying(64) NOT NULL,
    display_name character varying(256),
    description text,
    is_system boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: role_permission; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.role_permission (
    organization_id uuid NOT NULL,
    role_id uuid NOT NULL,
    resource character varying(128) NOT NULL,
    action character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT role_permission_action_check CHECK (((action)::text = ANY ((ARRAY['read'::character varying, 'write'::character varying, 'admin'::character varying])::text[])))
);


--
-- Name: service_linked_resource; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.service_linked_resource (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    resource_kind character varying(64) NOT NULL,
    resource_id uuid NOT NULL,
    linked_service character varying(64) NOT NULL,
    linked_owner_type character varying(64) NOT NULL,
    linked_owner_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    deleted_at timestamp with time zone,
    CONSTRAINT service_linked_owner_type_not_empty CHECK (((linked_owner_type)::text <> ''::text)),
    CONSTRAINT service_linked_resource_kind_not_empty CHECK (((resource_kind)::text <> ''::text)),
    CONSTRAINT service_linked_service_not_empty CHECK (((linked_service)::text <> ''::text))
);


--
-- Name: system_mail; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.system_mail (
    id uuid DEFAULT uuidv7() NOT NULL,
    purpose text NOT NULL,
    user_id text NOT NULL,
    invitation_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    notice_id uuid,
    CONSTRAINT system_mail_check CHECK (((purpose = 'invitation'::text) = (invitation_id IS NOT NULL))),
    CONSTRAINT system_mail_notice CHECK (((purpose = 'notice'::text) = (notice_id IS NOT NULL))),
    CONSTRAINT system_mail_purpose_check CHECK ((purpose = ANY (ARRAY['invitation'::text, 'security'::text, 'test'::text, 'notice'::text]))),
    CONSTRAINT system_mail_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'cancelled'::text])))
);


--
-- Name: transfer_proposal; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.transfer_proposal (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    previous_owner text NOT NULL,
    recipient text NOT NULL,
    initiator text NOT NULL,
    operator_epoch integer,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    closed boolean DEFAULT false NOT NULL
);


--
-- Name: user_role; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.user_role (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    user_id text NOT NULL,
    role_id uuid NOT NULL,
    domain character varying(256) NOT NULL,
    granted_by character varying(128),
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: asset_group_provision; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.asset_group_provision (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    owner_type text NOT NULL,
    owner_id text NOT NULL,
    provision_id text,
    group_id uuid,
    closed boolean NOT NULL,
    CONSTRAINT asset_group_provision_check CHECK ((closed OR ((provision_id IS NOT NULL) AND (group_id IS NOT NULL))))
);


--
-- Name: asset_groups; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.asset_groups (
    id uuid NOT NULL,
    owner_type character varying(50) NOT NULL,
    owner_id character varying(255) NOT NULL,
    organization_id uuid,
    closing boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT owner_binding CHECK (((((owner_type)::text = 'project'::text) AND (organization_id IS NOT NULL) AND ((organization_id)::text <> (owner_id)::text)) OR (((owner_type)::text = 'organization'::text) AND (organization_id IS NOT NULL) AND ((organization_id)::text = (owner_id)::text)) OR (((owner_type)::text = 'user_profile'::text) AND (organization_id IS NULL))))
);


--
-- Name: audit_application_order; Type: SEQUENCE; Schema: media; Owner: -
--

CREATE SEQUENCE media.audit_application_order
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: buckets; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.buckets (
    id uuid NOT NULL,
    project_id uuid,
    bucket_name character varying(63) NOT NULL,
    region character varying(32) DEFAULT 'us-east-1'::character varying NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    priority integer DEFAULT 0 NOT NULL,
    endpoint_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone
);


--
-- Name: cdn_configurations; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.cdn_configurations (
    id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    name character varying(128) NOT NULL,
    provider character varying(64) NOT NULL,
    base_url text NOT NULL,
    path_prefix text DEFAULT ''::text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    signing_mode character varying(32) DEFAULT 'NONE'::character varying NOT NULL,
    secret_ref text,
    transform_strategy character varying(64) DEFAULT 'NONE'::character varying NOT NULL,
    url_template text,
    provider_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    transform_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: cdn_routing_rules; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.cdn_routing_rules (
    id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    cdn_configuration_id uuid NOT NULL,
    name character varying(128) NOT NULL,
    priority integer DEFAULT 0 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    conditions jsonb DEFAULT '{}'::jsonb NOT NULL,
    transform_overrides jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: closed_logo_owner; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.closed_logo_owner (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);


--
-- Name: command_result; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.command_result (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    command_id text NOT NULL,
    operation text NOT NULL,
    input_hash text NOT NULL,
    result jsonb NOT NULL
);


--
-- Name: deletion_receipt; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.deletion_receipt (
    file_id uuid NOT NULL,
    generation uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    owner_type text NOT NULL,
    owner_id text NOT NULL,
    workflow_id text NOT NULL,
    application_sequence bigint,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    accepted_at timestamp with time zone
);


--
-- Name: external_media; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.external_media (
    file_id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    external_id character varying(255) NOT NULL,
    provider_meta jsonb
);


--
-- Name: file_back_refs; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.file_back_refs (
    file_id uuid NOT NULL,
    service character varying(64) NOT NULL,
    entity_type character varying(128) NOT NULL,
    entity_id character varying(255) NOT NULL,
    role character varying(128) NOT NULL,
    attachment_id character varying(128) DEFAULT ''::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: file_deletion_states; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.file_deletion_states (
    file_id uuid NOT NULL,
    deletion_state character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    deletion_error_code character varying(20),
    last_deletion_error text,
    deleting_started_at timestamp with time zone,
    failed_at timestamp with time zone,
    attempt_id uuid,
    workflow_id text,
    storage_pending boolean DEFAULT false NOT NULL,
    generation uuid DEFAULT gen_random_uuid() NOT NULL,
    CONSTRAINT chk_fds_active_has_no_deletion_fields CHECK ((((deletion_state)::text <> 'ACTIVE'::text) OR ((deleting_started_at IS NULL) AND (deletion_error_code IS NULL) AND (failed_at IS NULL) AND (last_deletion_error IS NULL)))),
    CONSTRAINT chk_fds_deleting_has_no_errors CHECK ((((deletion_state)::text <> 'DELETING'::text) OR ((deletion_error_code IS NULL) AND (failed_at IS NULL) AND (last_deletion_error IS NULL)))),
    CONSTRAINT chk_fds_deleting_has_started_at CHECK ((((deletion_state)::text <> 'DELETING'::text) OR (deleting_started_at IS NOT NULL))),
    CONSTRAINT chk_fds_deletion_error_code_valid CHECK (((deletion_error_code IS NULL) OR ((deletion_error_code)::text = ANY ((ARRAY['RETRYABLE'::character varying, 'FATAL'::character varying])::text[])))),
    CONSTRAINT chk_fds_deletion_state_valid CHECK (((deletion_state)::text = ANY ((ARRAY['ACTIVE'::character varying, 'SOFT_DELETED'::character varying, 'DELETING'::character varying])::text[]))),
    CONSTRAINT chk_fds_error_fields_paired CHECK (((deletion_error_code IS NULL) = (failed_at IS NULL))),
    CONSTRAINT deletion_claim CHECK (((((deletion_state)::text = 'DELETING'::text) AND (attempt_id IS NOT NULL) AND (workflow_id IS NOT NULL)) OR (((deletion_state)::text <> 'DELETING'::text) AND (attempt_id IS NULL) AND (workflow_id IS NULL) AND (NOT storage_pending))))
);


--
-- Name: files; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.files (
    id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    provider character varying(32) NOT NULL,
    url text,
    origin text DEFAULT 'UPLOAD'::text NOT NULL,
    access text DEFAULT 'PUBLIC'::text NOT NULL,
    private_owner text,
    expires_at timestamp with time zone,
    evidence boolean DEFAULT false NOT NULL,
    auto_collect boolean DEFAULT false NOT NULL,
    mime_type character varying(127),
    ext character varying(16),
    size_bytes bigint DEFAULT 0 NOT NULL,
    original_name character varying(255),
    width integer,
    height integer,
    duration_ms integer,
    alt_text character varying(255),
    media_type character varying(32) DEFAULT 'GENERIC_FILE'::character varying NOT NULL,
    preview_file_id uuid,
    thumbhash text,
    processing_status character varying(32) DEFAULT 'PENDING'::character varying NOT NULL,
    processing_error text,
    processed_at timestamp with time zone,
    source_url text,
    content_hash character varying(64),
    idempotency_key character varying(255),
    is_processed boolean GENERATED ALWAYS AS (((processing_status)::text = 'READY'::text)) STORED,
    meta jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT file_delivery CHECK ((((access = 'PUBLIC'::text) AND (url IS NOT NULL) AND (private_owner IS NULL) AND (expires_at IS NULL) AND (NOT evidence)) OR ((access = 'PRIVATE'::text) AND ((provider)::text = 'S3'::text) AND (url IS NULL) AND (private_owner IS NOT NULL)))),
    CONSTRAINT file_kind CHECK ((((origin = 'EXTERNAL'::text) = ((provider)::text <> 'S3'::text)) AND ((origin <> 'GENERATED'::text) OR (access = 'PRIVATE'::text)) AND ((NOT evidence) OR (access = 'PRIVATE'::text)))),
    CONSTRAINT file_origin CHECK ((origin = ANY (ARRAY['UPLOAD'::text, 'IMPORT'::text, 'EXTERNAL'::text, 'GENERATED'::text, 'DERIVED'::text]))),
    CONSTRAINT file_retention CHECK (((NOT auto_collect) OR (origin = 'DERIVED'::text)))
);


--
-- Name: file_usage_filter; Type: VIEW; Schema: media; Owner: -
--

CREATE VIEW media.file_usage_filter AS
 SELECT id AS file_id,
    ( SELECT (count(*))::integer AS count
           FROM media.file_back_refs r
          WHERE (r.file_id = f.id)) AS count
   FROM media.files f;


--
-- Name: generated_upload; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.generated_upload (
    asset_group_id uuid NOT NULL,
    command_key text NOT NULL,
    fingerprint text NOT NULL,
    service text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    role text NOT NULL,
    file_id uuid NOT NULL
);


--
-- Name: logo_attachment; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.logo_attachment (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attachment_id text NOT NULL,
    organization_id uuid NOT NULL,
    file_id uuid NOT NULL,
    released_by text
);


--
-- Name: media_sources; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.media_sources (
    media_file_id uuid NOT NULL,
    source_file_id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    format character varying(64) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: observation_revision; Type: SEQUENCE; Schema: media; Owner: -
--

CREATE SEQUENCE media.observation_revision
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: media; Owner: -
--

CREATE SEQUENCE media.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: media; Owner: -
--

ALTER SEQUENCE media.pgmigrations_id_seq OWNED BY media.pgmigrations.id;


--
-- Name: policy_snapshots; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.policy_snapshots (
    scope text NOT NULL,
    target text NOT NULL,
    snapshot jsonb NOT NULL,
    CONSTRAINT policy_snapshots_scope_check CHECK ((scope = 'organization'::text))
);


--
-- Name: profile_deletion_receipt; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.profile_deletion_receipt (
    file_id uuid NOT NULL,
    generation uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: s3_objects; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.s3_objects (
    file_id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    bucket_id uuid NOT NULL,
    object_key character varying(1024) NOT NULL,
    etag character varying(64),
    storage_class character varying(32) DEFAULT 'STANDARD'::character varying NOT NULL,
    upload_attempt_id uuid
);


--
-- Name: upload_attempt; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.upload_attempt (
    id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    bucket_id uuid NOT NULL,
    object_key text NOT NULL,
    workflow_id text,
    content_hash text,
    expires_at timestamp with time zone NOT NULL,
    abandoned boolean DEFAULT false NOT NULL,
    reserved_bytes bigint NOT NULL,
    size_bytes bigint,
    CONSTRAINT upload_attempt_check CHECK (((size_bytes > 0) AND (size_bytes <= reserved_bytes))),
    CONSTRAINT upload_attempt_reserved_bytes_check CHECK ((reserved_bytes >= 0))
);


--
-- Name: url_upload_item; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.url_upload_item (
    job_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    "position" integer NOT NULL,
    worker_id text NOT NULL,
    source_url text NOT NULL,
    status text DEFAULT 'QUEUED'::text NOT NULL,
    file_id uuid,
    error_code text,
    CONSTRAINT url_upload_item_position_check CHECK ((("position" >= 0) AND ("position" <= 19))),
    CONSTRAINT url_upload_item_status_check CHECK ((status = ANY (ARRAY['QUEUED'::text, 'PROCESSING'::text, 'SUCCEEDED'::text, 'FAILED'::text])))
);


--
-- Name: url_upload_job; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.url_upload_job (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    admission_workflow_id text NOT NULL,
    admitted boolean DEFAULT false NOT NULL,
    status text DEFAULT 'QUEUED'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT url_upload_job_status_check CHECK ((status = ANY (ARRAY['QUEUED'::text, 'RUNNING'::text, 'COMPLETED'::text])))
);


--
-- Name: command_result; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.command_result (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    command_id text NOT NULL,
    operation text NOT NULL,
    input_hash text NOT NULL,
    result jsonb NOT NULL
);


--
-- Name: notification_audit_events; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_audit_events (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    actor_id text,
    action character varying(128) NOT NULL,
    entity_type character varying(64) NOT NULL,
    entity_id character varying(255) NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_channel_settings; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_channel_settings (
    project_id uuid NOT NULL,
    definition_key character varying(128) NOT NULL,
    channel notifications.notification_channel NOT NULL,
    enabled boolean NOT NULL,
    sender_name character varying(255),
    sender_email character varying(320),
    reply_to character varying(320),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_definition_settings; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_definition_settings (
    project_id uuid NOT NULL,
    definition_key character varying(128) NOT NULL,
    enabled boolean NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_definition_list; Type: VIEW; Schema: notifications; Owner: -
--

CREATE VIEW notifications.notification_definition_list AS
 SELECT project_id,
    definition_key,
    enabled,
    updated_at
   FROM notifications.notification_definition_settings;


--
-- Name: notification_deliveries; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_deliveries (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    occurrence_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    channel notifications.notification_channel NOT NULL,
    purpose notifications.notification_purpose DEFAULT 'BUSINESS'::notifications.notification_purpose NOT NULL,
    status notifications.notification_delivery_status DEFAULT 'PENDING'::notifications.notification_delivery_status NOT NULL,
    provider_code character varying(128),
    provider_slot_id uuid,
    provider_message_id character varying(255),
    template_revision_id uuid,
    template_source_version character varying(64),
    locale character varying(16),
    content_hash character varying(64),
    rendered_content text,
    idempotency_key character varying(255) NOT NULL,
    next_attempt_at timestamp with time zone,
    attempt_count integer DEFAULT 0 NOT NULL,
    last_error_kind character varying(64),
    last_error_code character varying(128),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_deliveries_attempt_count_check CHECK ((attempt_count >= 0))
);


--
-- Name: notification_delivery_attempts; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_delivery_attempts (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    delivery_id uuid NOT NULL,
    attempt_number integer NOT NULL,
    workflow_id character varying(255) NOT NULL,
    provider_code character varying(128),
    provider_slot_id uuid,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    status notifications.notification_attempt_status DEFAULT 'STARTED'::notifications.notification_attempt_status NOT NULL,
    error_kind character varying(64),
    error_code character varying(128),
    provider_response_code character varying(128),
    provider_message_id character varying(255),
    diagnostics jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT notification_delivery_attempts_attempt_number_check CHECK ((attempt_number >= 1))
);


--
-- Name: notification_occurrences; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_occurrences (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    definition_key character varying(128) NOT NULL,
    source_event_id character varying(128),
    source_event_type character varying(128),
    source_service character varying(64) NOT NULL,
    source_idempotency_key character varying(255) NOT NULL,
    subject_type character varying(64) NOT NULL,
    subject_id character varying(255) NOT NULL,
    correlation_id character varying(128) NOT NULL,
    data_snapshot text NOT NULL,
    status notifications.notification_occurrence_status DEFAULT 'PENDING'::notifications.notification_occurrence_status NOT NULL,
    pii_purged_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_delivery_operational_list; Type: VIEW; Schema: notifications; Owner: -
--

CREATE VIEW notifications.notification_delivery_operational_list AS
 SELECT d.id,
    d.project_id,
    o.definition_key,
    d.channel,
    d.purpose,
    d.status,
    d.provider_code,
    d.attempt_count,
    d.last_error_kind,
    d.last_error_code,
    d.created_at,
    d.updated_at
   FROM (notifications.notification_deliveries d
     JOIN notifications.notification_occurrences o ON ((o.id = d.occurrence_id)));


--
-- Name: notification_recipients; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_recipients (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    occurrence_id uuid NOT NULL,
    recipient_ref character varying(255) NOT NULL,
    user_id text,
    email_ciphertext text,
    phone_ciphertext text,
    address_hash character varying(64),
    locale character varying(16),
    display_name character varying(255),
    suppression_result character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_template_active_revisions; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_template_active_revisions (
    project_id uuid NOT NULL,
    definition_key character varying(128) NOT NULL,
    channel notifications.notification_channel NOT NULL,
    locale character varying(16) NOT NULL,
    revision_id uuid NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_template_revisions; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.notification_template_revisions (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    definition_key character varying(128) NOT NULL,
    channel notifications.notification_channel NOT NULL,
    locale character varying(16) NOT NULL,
    revision integer NOT NULL,
    subject_template text,
    body_template text NOT NULL,
    plain_text_template text,
    source_hash character varying(64) NOT NULL,
    validation_status notifications.template_validation_status DEFAULT 'VALID'::notifications.template_validation_status NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_template_revisions_revision_check CHECK ((revision >= 1))
);


--
-- Name: pgmigrations; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: notifications; Owner: -
--

CREATE SEQUENCE notifications.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: notifications; Owner: -
--

ALTER SEQUENCE notifications.pgmigrations_id_seq OWNED BY notifications.pgmigrations.id;


--
-- Name: staff_notification_recipient_events; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.staff_notification_recipient_events (
    project_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    definition_key character varying(128) NOT NULL,
    enabled boolean DEFAULT true NOT NULL
);


--
-- Name: staff_notification_recipients; Type: TABLE; Schema: notifications; Owner: -
--

CREATE TABLE notifications.staff_notification_recipients (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    user_id text,
    name character varying(255) NOT NULL,
    email_ciphertext text NOT NULL,
    email_hash character varying(64) NOT NULL,
    locale character varying(16) DEFAULT 'en'::character varying NOT NULL,
    timezone character varying(64) DEFAULT 'UTC'::character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: command_result; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.command_result (
    command_id text NOT NULL,
    operation text NOT NULL,
    input_hash text NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: applied_commands; Type: VIEW; Schema: operations; Owner: -
--

CREATE VIEW operations.applied_commands AS
 WITH applied(command_id, command, organization_id, application) AS (
         SELECT command_result.command_id,
            (command_result.result #>> '{value,fact,command}'::text[]) AS "?column?",
            NULL::text AS text,
            (command_result.result #> '{value,fact,application}'::text[]) AS "?column?"
           FROM operations.command_result
          WHERE (command_result.operation = ANY (ARRAY['instance'::text, 'mutate'::text]))
        UNION ALL
         SELECT command_result.command_id,
            'applyEntitlements'::text,
            (command_result.result #>> '{value,event,payload,organizationId}'::text[]),
            (command_result.result #> '{value,event,application}'::text[])
           FROM operations.command_result
          WHERE (command_result.operation = 'mutate'::text)
        )
 SELECT command_id,
    command,
    organization_id,
    (application ->> 'groupId'::text) AS group_id,
    ((application ->> 'appliedAt'::text))::timestamp with time zone AS occurred_at,
    (application ->> 'applicationSequence'::text) AS application_sequence,
    (application -> 'positions'::text) AS positions
   FROM applied
  WHERE ((application ->> 'appliedAt'::text) IS NOT NULL);


--
-- Name: assignment; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.assignment (
    target text NOT NULL,
    version_id uuid,
    overrides jsonb NOT NULL,
    provision text,
    active boolean NOT NULL,
    cancelled boolean DEFAULT false NOT NULL,
    initial_event jsonb,
    activation_error text,
    purging boolean DEFAULT false NOT NULL,
    scheduled jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT assignment_purge_inactive CHECK ((NOT (purging AND active))),
    CONSTRAINT assignment_state CHECK ((((version_id IS NOT NULL) OR cancelled) AND (NOT (active AND cancelled))))
);


--
-- Name: assignment_command; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.assignment_command (
    scoped_key text NOT NULL,
    target text NOT NULL,
    command_id text NOT NULL,
    input_digest text NOT NULL
);


--
-- Name: audit_application_order; Type: SEQUENCE; Schema: operations; Owner: -
--

CREATE SEQUENCE operations.audit_application_order
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: instance_notice; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.instance_notice (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    instance text NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    send_at timestamp with time zone NOT NULL,
    accepted_at timestamp with time zone,
    recipients integer,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    last_error text
);


--
-- Name: instance_settings; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.instance_settings (
    instance text NOT NULL,
    desired jsonb NOT NULL,
    installed jsonb,
    confirmed_at timestamp with time zone,
    last_error text
);


--
-- Name: observation; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.observation (
    scope text NOT NULL,
    target text NOT NULL,
    service text NOT NULL,
    key text NOT NULL,
    sample_target text NOT NULL,
    sample jsonb NOT NULL
);


--
-- Name: pgmigrations; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: operations; Owner: -
--

CREATE SEQUENCE operations.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: operations; Owner: -
--

ALTER SEQUENCE operations.pgmigrations_id_seq OWNED BY operations.pgmigrations.id;


--
-- Name: profile; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.profile (
    code text NOT NULL,
    draft jsonb NOT NULL,
    published integer DEFAULT 0 NOT NULL
);


--
-- Name: profile_version; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.profile_version (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    version integer NOT NULL,
    terms jsonb NOT NULL
);


--
-- Name: setup; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.setup (
    instance text NOT NULL,
    settings jsonb NOT NULL,
    catalog jsonb NOT NULL
);


--
-- Name: snapshot; Type: TABLE; Schema: operations; Owner: -
--

CREATE TABLE operations.snapshot (
    scope text NOT NULL,
    target text NOT NULL,
    service text NOT NULL,
    desired jsonb NOT NULL,
    installed jsonb,
    error text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    confirmed_at timestamp with time zone,
    report_revision bigint DEFAULT 0 NOT NULL,
    unavailable_keys jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: event_publications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.event_publications (
    event_id text NOT NULL,
    publication_key text,
    fingerprint text NOT NULL,
    published_at timestamp with time zone NOT NULL,
    event_sequence integer NOT NULL,
    audit_receipt jsonb,
    CONSTRAINT event_publications_event_sequence_check CHECK ((event_sequence > 0))
);


--
-- Name: audit_publications; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.audit_publications AS
 SELECT (audit_receipt ->> 'instanceId'::text) AS instance_id,
    event_id,
    (audit_receipt ->> 'source'::text) AS source,
    (audit_receipt ->> 'digest'::text) AS digest,
    (audit_receipt ->> 'occurredAt'::text) AS occurred_at,
    event_sequence,
    published_at
   FROM public.event_publications
  WHERE (audit_receipt IS NOT NULL);


--
-- Name: audit_redeliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_redeliveries (
    scope_type text NOT NULL,
    scope_id text NOT NULL,
    event_id text NOT NULL,
    generation integer NOT NULL,
    reason text NOT NULL,
    requested_by text DEFAULT CURRENT_USER NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT audit_redeliveries_reason_check CHECK ((length(btrim(reason)) > 0)),
    CONSTRAINT audit_redeliveries_scope_id_check CHECK ((btrim(scope_id) <> ''::text)),
    CONSTRAINT audit_redeliveries_scope_type_check CHECK ((scope_type = ANY (ARRAY['organization'::text, 'instance'::text])))
);


--
-- Name: dead_letter_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dead_letter_queue (
    id uuid DEFAULT uuidv7() NOT NULL,
    event_id text NOT NULL,
    event_type text NOT NULL,
    handler_service text NOT NULL,
    handler_action text NOT NULL,
    error text NOT NULL,
    error_code text,
    attempts integer NOT NULL,
    scope_type text NOT NULL,
    scope_id text NOT NULL,
    correlation_id text,
    dbos_workflow_id text,
    dbos_step_name text,
    status text DEFAULT 'failed'::text NOT NULL,
    failed_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT dead_letter_queue_scope_id_check CHECK ((btrim(scope_id) <> ''::text)),
    CONSTRAINT dead_letter_queue_scope_type_check CHECK ((scope_type = ANY (ARRAY['organization'::text, 'instance'::text]))),
    CONSTRAINT dlq_status_chk CHECK ((status = ANY (ARRAY['failed'::text, 'retried'::text, 'resolved'::text])))
);


--
-- Name: domain_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.domain_events (
    event_id text NOT NULL,
    event_type text NOT NULL,
    event_sequence integer NOT NULL,
    source text NOT NULL,
    "timestamp" timestamp with time zone NOT NULL,
    scope_type text NOT NULL,
    scope_id text NOT NULL,
    user_id text,
    correlation_id text NOT NULL,
    causation_id text,
    causation jsonb,
    emit_key text NOT NULL,
    parent_workflow_id text,
    payload jsonb NOT NULL,
    payload_hash text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    dispatch_position bigint NOT NULL,
    locked_by text,
    dispatch_started_at timestamp with time zone,
    dispatch_completed_at timestamp with time zone,
    subject_type text NOT NULL,
    subject_id text NOT NULL,
    actor_type text DEFAULT 'service'::text NOT NULL,
    actor_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    redelivery integer DEFAULT 0 NOT NULL,
    CONSTRAINT domain_events_actor_type_chk CHECK ((actor_type = ANY (ARRAY['user'::text, 'service'::text, 'system'::text]))),
    CONSTRAINT domain_events_event_sequence_chk CHECK ((event_sequence > 0)),
    CONSTRAINT domain_events_scope_id_check CHECK ((btrim(scope_id) <> ''::text)),
    CONSTRAINT domain_events_scope_type_check CHECK ((scope_type = ANY (ARRAY['organization'::text, 'instance'::text]))),
    CONSTRAINT domain_events_status_chk CHECK ((status = ANY (ARRAY['pending'::text, 'claimed'::text, 'dispatching'::text, 'dispatched'::text, 'failed'::text])))
);


--
-- Name: domain_events_dispatch_position_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.domain_events_dispatch_position_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: event_delivery_outcomes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.event_delivery_outcomes (
    workflow_id text NOT NULL,
    scope_type text NOT NULL,
    scope_id text NOT NULL,
    succeeded_event_ids text[] NOT NULL,
    failed_event_ids text[] NOT NULL,
    attempts integer NOT NULL,
    error jsonb,
    failures jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT event_delivery_outcomes_attempts_chk CHECK ((attempts > 0)),
    CONSTRAINT event_delivery_outcomes_scope_id_check CHECK ((btrim(scope_id) <> ''::text)),
    CONSTRAINT event_delivery_outcomes_scope_type_check CHECK ((scope_type = ANY (ARRAY['organization'::text, 'instance'::text])))
);


--
-- Name: event_subject_counters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.event_subject_counters (
    scope_type text NOT NULL,
    scope_id text NOT NULL,
    subject_type text NOT NULL,
    subject_id text NOT NULL,
    last_number integer NOT NULL,
    CONSTRAINT event_subject_counters_last_number_check CHECK ((last_number > 0)),
    CONSTRAINT event_subject_counters_scope_id_check CHECK ((btrim(scope_id) <> ''::text)),
    CONSTRAINT event_subject_counters_scope_type_check CHECK ((scope_type = ANY (ARRAY['organization'::text, 'instance'::text])))
);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: app_zaytra_smtp; Owner: -
--

ALTER TABLE ONLY app_zaytra_smtp.pgmigrations ALTER COLUMN id SET DEFAULT nextval('app_zaytra_smtp.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.pgmigrations ALTER COLUMN id SET DEFAULT nextval('apps.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.pgmigrations ALTER COLUMN id SET DEFAULT nextval('audit.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.pgmigrations ALTER COLUMN id SET DEFAULT nextval('billing.pgmigrations_id_seq'::regclass);


--
-- Name: tag_changes id; Type: DEFAULT; Schema: cache; Owner: -
--

ALTER TABLE ONLY cache.tag_changes ALTER COLUMN id SET DEFAULT nextval('cache.tag_changes_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: events; Owner: -
--

ALTER TABLE ONLY events.pgmigrations ALTER COLUMN id SET DEFAULT nextval('events.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.pgmigrations ALTER COLUMN id SET DEFAULT nextval('iam.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.pgmigrations ALTER COLUMN id SET DEFAULT nextval('media.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.pgmigrations ALTER COLUMN id SET DEFAULT nextval('notifications.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.pgmigrations ALTER COLUMN id SET DEFAULT nextval('operations.pgmigrations_id_seq'::regclass);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: app_zaytra_smtp; Owner: -
--

ALTER TABLE ONLY app_zaytra_smtp.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: smtp_connections smtp_connections_pkey; Type: CONSTRAINT; Schema: app_zaytra_smtp; Owner: -
--

ALTER TABLE ONLY app_zaytra_smtp.smtp_connections
    ADD CONSTRAINT smtp_connections_pkey PRIMARY KEY (id);


--
-- Name: app_catalog app_catalog_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_catalog
    ADD CONSTRAINT app_catalog_pkey PRIMARY KEY (project_id, app_code);


--
-- Name: app_installation_manifest_snapshots app_installation_manifest_snapshot_key; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_manifest_snapshots
    ADD CONSTRAINT app_installation_manifest_snapshot_key UNIQUE (installation_id, version, manifest_hash);


--
-- Name: app_installation_manifest_snapshots app_installation_manifest_snapshots_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_manifest_snapshots
    ADD CONSTRAINT app_installation_manifest_snapshots_pkey PRIMARY KEY (id);


--
-- Name: app_installation_receiver_tokens app_installation_receiver_tokens_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_receiver_tokens
    ADD CONSTRAINT app_installation_receiver_tokens_pkey PRIMARY KEY (id);


--
-- Name: app_installation_schedules app_installation_schedules_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_schedules
    ADD CONSTRAINT app_installation_schedules_pkey PRIMARY KEY (installation_id, name);


--
-- Name: app_installation_scopes app_installation_scope_key; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_scopes
    ADD CONSTRAINT app_installation_scope_key UNIQUE (installation_id, scope);


--
-- Name: app_installation_scopes app_installation_scopes_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_scopes
    ADD CONSTRAINT app_installation_scopes_pkey PRIMARY KEY (id);


--
-- Name: app_installation_secrets app_installation_secret_key; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_secrets
    ADD CONSTRAINT app_installation_secret_key UNIQUE (installation_id, name);


--
-- Name: app_installation_secrets app_installation_secrets_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_secrets
    ADD CONSTRAINT app_installation_secrets_pkey PRIMARY KEY (id);


--
-- Name: app_installations app_installations_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installations
    ADD CONSTRAINT app_installations_pkey PRIMARY KEY (id);


--
-- Name: app_lifecycle_operations app_lifecycle_operation_idempotency_key; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_lifecycle_operations
    ADD CONSTRAINT app_lifecycle_operation_idempotency_key UNIQUE (installation_id, idempotency_key);


--
-- Name: app_lifecycle_operations app_lifecycle_operations_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_lifecycle_operations
    ADD CONSTRAINT app_lifecycle_operations_pkey PRIMARY KEY (id);


--
-- Name: app_secret_ingress app_secret_ingress_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_secret_ingress
    ADD CONSTRAINT app_secret_ingress_pkey PRIMARY KEY (id);


--
-- Name: app_staged_secrets app_staged_secrets_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_staged_secrets
    ADD CONSTRAINT app_staged_secrets_pkey PRIMARY KEY (id);


--
-- Name: command_result command_result_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.command_result
    ADD CONSTRAINT command_result_pkey PRIMARY KEY (command_id, operation);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: slot_assignments slot_assignments_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.slot_assignments
    ADD CONSTRAINT slot_assignments_pkey PRIMARY KEY (id);


--
-- Name: slots slots_pkey; Type: CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.slots
    ADD CONSTRAINT slots_pkey PRIMARY KEY (id);


--
-- Name: audit_comments audit_comments_mutation_unique; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_comments
    ADD CONSTRAINT audit_comments_mutation_unique UNIQUE (organization_id, project_id, client_mutation_id);


--
-- Name: audit_comments audit_comments_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_comments
    ADD CONSTRAINT audit_comments_pkey PRIMARY KEY (id);


--
-- Name: audit_entries audit_entries_event_organization_unique; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_entries
    ADD CONSTRAINT audit_entries_event_organization_unique UNIQUE (event_id, organization_id);


--
-- Name: audit_entries audit_entries_fact_unique; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_entries
    ADD CONSTRAINT audit_entries_fact_unique UNIQUE (organization_id, source_service, command, command_id, group_id);


--
-- Name: audit_entries audit_entries_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_entries
    ADD CONSTRAINT audit_entries_pkey PRIMARY KEY (event_id);


--
-- Name: audit_entries audit_entries_subject_sequence_unique; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_entries
    ADD CONSTRAINT audit_entries_subject_sequence_unique UNIQUE (organization_id, origin, subject_type, subject_id, event_sequence);


--
-- Name: audit_operations audit_operations_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_operations
    ADD CONSTRAINT audit_operations_pkey PRIMARY KEY (event_id, "position");


--
-- Name: audit_targets audit_targets_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_targets
    ADD CONSTRAINT audit_targets_pkey PRIMARY KEY (event_id, target_type, target_id);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: platform_audit_entries platform_audit_entries_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.platform_audit_entries
    ADD CONSTRAINT platform_audit_entries_pkey PRIMARY KEY (instance_id, caller, action_id);


--
-- Name: accounts accounts_binding_key; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.accounts
    ADD CONSTRAINT accounts_binding_key UNIQUE (binding);


--
-- Name: accounts accounts_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (scope, org);


--
-- Name: accounts accounts_scope_customer_key; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.accounts
    ADD CONSTRAINT accounts_scope_customer_key UNIQUE (scope, customer);


--
-- Name: checkouts checkouts_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.checkouts
    ADD CONSTRAINT checkouts_pkey PRIMARY KEY (scope, checkout_key);


--
-- Name: checkouts checkouts_scope_transaction_id_key; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.checkouts
    ADD CONSTRAINT checkouts_scope_transaction_id_key UNIQUE (scope, transaction_id);


--
-- Name: credit_entries credit_entries_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.credit_entries
    ADD CONSTRAINT credit_entries_pkey PRIMARY KEY (scope, purchase, line, kind);


--
-- Name: notices notices_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.notices
    ADD CONSTRAINT notices_pkey PRIMARY KEY (scope, event_id);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: purchases purchases_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.purchases
    ADD CONSTRAINT purchases_pkey PRIMARY KEY (scope, purchase);


--
-- Name: purchases purchases_scope_org_purchase_key; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.purchases
    ADD CONSTRAINT purchases_scope_org_purchase_key UNIQUE (scope, org, purchase);


--
-- Name: receipts receipts_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.receipts
    ADD CONSTRAINT receipts_pkey PRIMARY KEY (scope, event_id);


--
-- Name: recovery recovery_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.recovery
    ADD CONSTRAINT recovery_pkey PRIMARY KEY (token_hash);


--
-- Name: refunds refunds_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.refunds
    ADD CONSTRAINT refunds_pkey PRIMARY KEY (scope, refund);


--
-- Name: scan scan_pkey; Type: CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.scan
    ADD CONSTRAINT scan_pkey PRIMARY KEY (scope);


--
-- Name: epoch epoch_pkey; Type: CONSTRAINT; Schema: cache; Owner: -
--

ALTER TABLE ONLY cache.epoch
    ADD CONSTRAINT epoch_pkey PRIMARY KEY (id);


--
-- Name: tag_changes tag_changes_pkey; Type: CONSTRAINT; Schema: cache; Owner: -
--

ALTER TABLE ONLY cache.tag_changes
    ADD CONSTRAINT tag_changes_pkey PRIMARY KEY (id);


--
-- Name: tag_versions tag_versions_pkey; Type: CONSTRAINT; Schema: cache; Owner: -
--

ALTER TABLE ONLY cache.tag_versions
    ADD CONSTRAINT tag_versions_pkey PRIMARY KEY (tag);


--
-- Name: transaction_completion transaction_completion_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.transaction_completion
    ADD CONSTRAINT transaction_completion_pkey PRIMARY KEY (workflow_id, function_num);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: events; Owner: -
--

ALTER TABLE ONLY events.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: auth_account application_account_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_account
    ADD CONSTRAINT application_account_pkey PRIMARY KEY (id);


--
-- Name: auth_configuration application_auth_configuration_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_configuration
    ADD CONSTRAINT application_auth_configuration_pkey PRIMARY KEY (realm_id);


--
-- Name: auth_delivery_profile application_auth_delivery_profile_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_delivery_profile
    ADD CONSTRAINT application_auth_delivery_profile_pkey PRIMARY KEY (realm_id);


--
-- Name: auth_origin application_auth_origin_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_origin
    ADD CONSTRAINT application_auth_origin_pkey PRIMARY KEY (id);


--
-- Name: auth_provider application_auth_provider_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_provider
    ADD CONSTRAINT application_auth_provider_pkey PRIMARY KEY (id);


--
-- Name: auth_authorization_context application_authorization_context_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_authorization_context
    ADD CONSTRAINT application_authorization_context_pkey PRIMARY KEY (id);


--
-- Name: auth_headless_account_ticket application_headless_account_ticket_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_account_ticket
    ADD CONSTRAINT application_headless_account_ticket_pkey PRIMARY KEY (id);


--
-- Name: auth_headless_social_ticket application_headless_social_ticket_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_social_ticket
    ADD CONSTRAINT application_headless_social_ticket_pkey PRIMARY KEY (id);


--
-- Name: auth_jwks application_jwks_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_jwks
    ADD CONSTRAINT application_jwks_pkey PRIMARY KEY (id);


--
-- Name: oauth_access_token application_oauth_access_token_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_pkey PRIMARY KEY (id);


--
-- Name: oauth_client application_oauth_client_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client
    ADD CONSTRAINT application_oauth_client_pkey PRIMARY KEY (id);


--
-- Name: oauth_client_resource application_oauth_client_resource_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client_resource
    ADD CONSTRAINT application_oauth_client_resource_pkey PRIMARY KEY (id);


--
-- Name: oauth_consent application_oauth_consent_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_consent
    ADD CONSTRAINT application_oauth_consent_pkey PRIMARY KEY (id);


--
-- Name: oauth_refresh_token application_oauth_refresh_token_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_pkey PRIMARY KEY (id);


--
-- Name: oauth_resource application_oauth_resource_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_resource
    ADD CONSTRAINT application_oauth_resource_pkey PRIMARY KEY (id);


--
-- Name: application application_organization_id_id_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application
    ADD CONSTRAINT application_organization_id_id_unique UNIQUE (organization_id, id);


--
-- Name: application application_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application
    ADD CONSTRAINT application_pkey PRIMARY KEY (id);


--
-- Name: application_registration_confirmation application_registration_confirmation_application_user_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_registration_confirmation
    ADD CONSTRAINT application_registration_confirmation_application_user_unique UNIQUE (application_id, application_user_id);


--
-- Name: application_registration_confirmation application_registration_confirmation_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_registration_confirmation
    ADD CONSTRAINT application_registration_confirmation_pkey PRIMARY KEY (id);


--
-- Name: auth_session application_session_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_session
    ADD CONSTRAINT application_session_pkey PRIMARY KEY (id);


--
-- Name: application_user application_user_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_pkey PRIMARY KEY (id);


--
-- Name: application_user application_user_realm_id_global_user_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_realm_id_global_user_id_key UNIQUE (realm_id, global_user_id);


--
-- Name: application_user application_user_realm_id_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_realm_id_id_key UNIQUE (realm_id, id);


--
-- Name: auth_verification application_verification_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_verification
    ADD CONSTRAINT application_verification_pkey PRIMARY KEY (id);


--
-- Name: auth_authorization_context auth_authorization_context_realm_id_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_authorization_context
    ADD CONSTRAINT auth_authorization_context_realm_id_id_key UNIQUE (realm_id, id);


--
-- Name: auth_delivery auth_delivery_delivery_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_delivery
    ADD CONSTRAINT auth_delivery_delivery_id_key UNIQUE (delivery_id);


--
-- Name: auth_delivery auth_delivery_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_delivery
    ADD CONSTRAINT auth_delivery_pkey PRIMARY KEY (id);


--
-- Name: auth_delivery auth_delivery_realm_id_verification_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_delivery
    ADD CONSTRAINT auth_delivery_realm_id_verification_id_key UNIQUE (realm_id, verification_id);


--
-- Name: auth_realm auth_realm_application_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_realm
    ADD CONSTRAINT auth_realm_application_id_key UNIQUE (application_id);


--
-- Name: auth_realm auth_realm_id_application_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_realm
    ADD CONSTRAINT auth_realm_id_application_id_key UNIQUE (id, application_id);


--
-- Name: auth_realm auth_realm_id_kind_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_realm
    ADD CONSTRAINT auth_realm_id_kind_key UNIQUE (id, kind);


--
-- Name: auth_realm auth_realm_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_realm
    ADD CONSTRAINT auth_realm_pkey PRIMARY KEY (id);


--
-- Name: auth_session auth_session_realm_id_id_user_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_session
    ADD CONSTRAINT auth_session_realm_id_id_user_id_key UNIQUE (realm_id, id, user_id);


--
-- Name: auth_two_factor auth_two_factor_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_two_factor
    ADD CONSTRAINT auth_two_factor_pkey PRIMARY KEY (id);


--
-- Name: auth_two_factor auth_two_factor_realm_id_user_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_two_factor
    ADD CONSTRAINT auth_two_factor_realm_id_user_id_key UNIQUE (realm_id, user_id);


--
-- Name: auth_user auth_user_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_user
    ADD CONSTRAINT auth_user_pkey PRIMARY KEY (id);


--
-- Name: auth_user auth_user_realm_id_email_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_user
    ADD CONSTRAINT auth_user_realm_id_email_key UNIQUE (realm_id, email);


--
-- Name: auth_user auth_user_realm_id_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_user
    ADD CONSTRAINT auth_user_realm_id_id_key UNIQUE (realm_id, id);


--
-- Name: auth_user auth_user_realm_id_phone_number_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_user
    ADD CONSTRAINT auth_user_realm_id_phone_number_key UNIQUE (realm_id, phone_number);


--
-- Name: command_result command_result_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.command_result
    ADD CONSTRAINT command_result_pkey PRIMARY KEY (command_id, operation);


--
-- Name: instance_notice instance_notice_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.instance_notice
    ADD CONSTRAINT instance_notice_pkey PRIMARY KEY (id);


--
-- Name: instance_settings instance_settings_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.instance_settings
    ADD CONSTRAINT instance_settings_pkey PRIMARY KEY (instance);


--
-- Name: lifecycle_command lifecycle_command_command_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.lifecycle_command
    ADD CONSTRAINT lifecycle_command_command_id_key UNIQUE (command_id);


--
-- Name: lifecycle_command lifecycle_command_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.lifecycle_command
    ADD CONSTRAINT lifecycle_command_pkey PRIMARY KEY (scoped_key);


--
-- Name: oauth_access_token oauth_access_token_realm_id_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT oauth_access_token_realm_id_id_key UNIQUE (realm_id, id);


--
-- Name: oauth_client oauth_client_realm_id_client_id_resource_audience_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client
    ADD CONSTRAINT oauth_client_realm_id_client_id_resource_audience_key UNIQUE (realm_id, client_id, resource_audience);


--
-- Name: oauth_consent oauth_consent_realm_id_id_client_id_user_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_consent
    ADD CONSTRAINT oauth_consent_realm_id_id_client_id_user_id_key UNIQUE (realm_id, id, client_id, user_id);


--
-- Name: oauth_grant oauth_grant_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_pkey PRIMARY KEY (id);


--
-- Name: oauth_grant oauth_grant_realm_id_client_id_authorization_code_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_client_id_authorization_code_id_key UNIQUE (realm_id, client_id, authorization_code_id);


--
-- Name: oauth_grant oauth_grant_realm_id_id_client_id_user_id_authorization_cod_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_id_client_id_user_id_authorization_cod_key UNIQUE (realm_id, id, client_id, user_id, authorization_code_id);


--
-- Name: oauth_grant oauth_grant_realm_id_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_id_key UNIQUE (realm_id, id);


--
-- Name: oauth_grant oauth_grant_realm_id_id_session_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_id_session_id_key UNIQUE (realm_id, id, session_id);


--
-- Name: oauth_refresh_token oauth_refresh_token_realm_id_id_grant_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT oauth_refresh_token_realm_id_id_grant_id_key UNIQUE (realm_id, id, grant_id);


--
-- Name: operator_assignment operator_assignment_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.operator_assignment
    ADD CONSTRAINT operator_assignment_pkey PRIMARY KEY (user_id);


--
-- Name: operator_invitation operator_invitation_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.operator_invitation
    ADD CONSTRAINT operator_invitation_pkey PRIMARY KEY (id);


--
-- Name: operator_invitation operator_invitation_user_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.operator_invitation
    ADD CONSTRAINT operator_invitation_user_id_key UNIQUE (user_id);


--
-- Name: operator_state operator_state_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.operator_state
    ADD CONSTRAINT operator_state_pkey PRIMARY KEY (singleton);


--
-- Name: organization_logo_preparation organization_logo_preparation_attachment_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization_logo_preparation
    ADD CONSTRAINT organization_logo_preparation_attachment_id_key UNIQUE (attachment_id);


--
-- Name: organization_logo_preparation organization_logo_preparation_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization_logo_preparation
    ADD CONSTRAINT organization_logo_preparation_pkey PRIMARY KEY (organization_id, actor_id, command_id);


--
-- Name: organization_member organization_member_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization_member
    ADD CONSTRAINT organization_member_pkey PRIMARY KEY (id);


--
-- Name: organization organization_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization
    ADD CONSTRAINT organization_pkey PRIMARY KEY (id);


--
-- Name: organization_update_result organization_update_result_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization_update_result
    ADD CONSTRAINT organization_update_result_pkey PRIMARY KEY (organization_id, actor_id, command_id);


--
-- Name: owner_invitation owner_invitation_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.owner_invitation
    ADD CONSTRAINT owner_invitation_pkey PRIMARY KEY (id);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: platform_user platform_user_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.platform_user
    ADD CONSTRAINT platform_user_pkey PRIMARY KEY (id);


--
-- Name: platform_user platform_user_realm_id_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.platform_user
    ADD CONSTRAINT platform_user_realm_id_id_key UNIQUE (realm_id, id);


--
-- Name: policy_snapshots policy_snapshots_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.policy_snapshots
    ADD CONSTRAINT policy_snapshots_pkey PRIMARY KEY (scope, target);


--
-- Name: project project_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.project
    ADD CONSTRAINT project_pkey PRIMARY KEY (id);


--
-- Name: purge_claim purge_claim_command_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.purge_claim
    ADD CONSTRAINT purge_claim_command_id_key UNIQUE (command_id);


--
-- Name: purge_claim purge_claim_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.purge_claim
    ADD CONSTRAINT purge_claim_pkey PRIMARY KEY (request_id);


--
-- Name: resource_management resource_management_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.resource_management
    ADD CONSTRAINT resource_management_pkey PRIMARY KEY (id);


--
-- Name: role role_organization_id_domain_id_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role
    ADD CONSTRAINT role_organization_id_domain_id_unique UNIQUE (organization_id, domain, id);


--
-- Name: role role_organization_id_id_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role
    ADD CONSTRAINT role_organization_id_id_unique UNIQUE (organization_id, id);


--
-- Name: role_permission role_permission_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role_permission
    ADD CONSTRAINT role_permission_pkey PRIMARY KEY (role_id, resource, action);


--
-- Name: role role_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role
    ADD CONSTRAINT role_pkey PRIMARY KEY (id);


--
-- Name: service_linked_resource service_linked_resource_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.service_linked_resource
    ADD CONSTRAINT service_linked_resource_pkey PRIMARY KEY (id);


--
-- Name: system_mail system_mail_notice_id_user_id_key; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.system_mail
    ADD CONSTRAINT system_mail_notice_id_user_id_key UNIQUE (notice_id, user_id);


--
-- Name: system_mail system_mail_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.system_mail
    ADD CONSTRAINT system_mail_pkey PRIMARY KEY (id);


--
-- Name: transfer_proposal transfer_proposal_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.transfer_proposal
    ADD CONSTRAINT transfer_proposal_pkey PRIMARY KEY (id);


--
-- Name: user_role user_role_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.user_role
    ADD CONSTRAINT user_role_pkey PRIMARY KEY (id);


--
-- Name: asset_group_provision asset_group_provision_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.asset_group_provision
    ADD CONSTRAINT asset_group_provision_pkey PRIMARY KEY (owner_type, owner_id);


--
-- Name: asset_group_provision asset_group_provision_provision_id_key; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.asset_group_provision
    ADD CONSTRAINT asset_group_provision_provision_id_key UNIQUE (provision_id);


--
-- Name: asset_groups asset_groups_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.asset_groups
    ADD CONSTRAINT asset_groups_pkey PRIMARY KEY (id);


--
-- Name: buckets buckets_bucket_name_unique; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.buckets
    ADD CONSTRAINT buckets_bucket_name_unique UNIQUE (bucket_name);


--
-- Name: buckets buckets_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.buckets
    ADD CONSTRAINT buckets_pkey PRIMARY KEY (id);


--
-- Name: cdn_configurations cdn_configurations_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.cdn_configurations
    ADD CONSTRAINT cdn_configurations_pkey PRIMARY KEY (id);


--
-- Name: cdn_routing_rules cdn_routing_rules_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.cdn_routing_rules
    ADD CONSTRAINT cdn_routing_rules_pkey PRIMARY KEY (id);


--
-- Name: closed_logo_owner closed_logo_owner_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.closed_logo_owner
    ADD CONSTRAINT closed_logo_owner_pkey PRIMARY KEY (organization_id);


--
-- Name: command_result command_result_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.command_result
    ADD CONSTRAINT command_result_pkey PRIMARY KEY (command_id, operation);


--
-- Name: deletion_receipt deletion_receipt_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.deletion_receipt
    ADD CONSTRAINT deletion_receipt_pkey PRIMARY KEY (file_id);


--
-- Name: external_media external_media_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.external_media
    ADD CONSTRAINT external_media_pkey PRIMARY KEY (file_id);


--
-- Name: file_back_refs file_back_refs_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.file_back_refs
    ADD CONSTRAINT file_back_refs_pkey PRIMARY KEY (file_id, service, entity_type, entity_id, role, attachment_id);


--
-- Name: file_deletion_states file_deletion_states_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.file_deletion_states
    ADD CONSTRAINT file_deletion_states_pkey PRIMARY KEY (file_id);


--
-- Name: files files_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.files
    ADD CONSTRAINT files_pkey PRIMARY KEY (id);


--
-- Name: generated_upload generated_upload_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.generated_upload
    ADD CONSTRAINT generated_upload_pkey PRIMARY KEY (asset_group_id, command_key);


--
-- Name: logo_attachment logo_attachment_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.logo_attachment
    ADD CONSTRAINT logo_attachment_pkey PRIMARY KEY (attachment_id);


--
-- Name: logo_attachment logo_attachment_released_by_key; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.logo_attachment
    ADD CONSTRAINT logo_attachment_released_by_key UNIQUE (released_by);


--
-- Name: media_sources media_sources_media_file_id_source_file_id_pk; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.media_sources
    ADD CONSTRAINT media_sources_media_file_id_source_file_id_pk PRIMARY KEY (media_file_id, source_file_id);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: policy_snapshots policy_snapshots_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.policy_snapshots
    ADD CONSTRAINT policy_snapshots_pkey PRIMARY KEY (scope, target);


--
-- Name: profile_deletion_receipt profile_deletion_receipt_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.profile_deletion_receipt
    ADD CONSTRAINT profile_deletion_receipt_pkey PRIMARY KEY (file_id);


--
-- Name: s3_objects s3_objects_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.s3_objects
    ADD CONSTRAINT s3_objects_pkey PRIMARY KEY (file_id);


--
-- Name: s3_objects s3_objects_upload_attempt_id_key; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.s3_objects
    ADD CONSTRAINT s3_objects_upload_attempt_id_key UNIQUE (upload_attempt_id);


--
-- Name: upload_attempt upload_attempt_bucket_id_object_key_key; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.upload_attempt
    ADD CONSTRAINT upload_attempt_bucket_id_object_key_key UNIQUE (bucket_id, object_key);


--
-- Name: upload_attempt upload_attempt_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.upload_attempt
    ADD CONSTRAINT upload_attempt_pkey PRIMARY KEY (id);


--
-- Name: url_upload_item url_upload_item_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.url_upload_item
    ADD CONSTRAINT url_upload_item_pkey PRIMARY KEY (job_id, "position");


--
-- Name: url_upload_job url_upload_job_organization_id_project_id_id_key; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.url_upload_job
    ADD CONSTRAINT url_upload_job_organization_id_project_id_id_key UNIQUE (organization_id, project_id, id);


--
-- Name: url_upload_job url_upload_job_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.url_upload_job
    ADD CONSTRAINT url_upload_job_pkey PRIMARY KEY (id);


--
-- Name: command_result command_result_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.command_result
    ADD CONSTRAINT command_result_pkey PRIMARY KEY (command_id, operation);


--
-- Name: notification_audit_events notification_audit_events_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_audit_events
    ADD CONSTRAINT notification_audit_events_pkey PRIMARY KEY (id);


--
-- Name: notification_channel_settings notification_channel_settings_project_key_channel; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_channel_settings
    ADD CONSTRAINT notification_channel_settings_project_key_channel UNIQUE (project_id, definition_key, channel);


--
-- Name: notification_definition_settings notification_definition_settings_project_key; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_definition_settings
    ADD CONSTRAINT notification_definition_settings_project_key UNIQUE (project_id, definition_key);


--
-- Name: notification_deliveries notification_deliveries_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_deliveries
    ADD CONSTRAINT notification_deliveries_pkey PRIMARY KEY (id);


--
-- Name: notification_delivery_attempts notification_delivery_attempt_identity; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempt_identity UNIQUE (delivery_id, attempt_number);


--
-- Name: notification_delivery_attempts notification_delivery_attempts_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_pkey PRIMARY KEY (id);


--
-- Name: notification_deliveries notification_delivery_idempotency_key; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_deliveries
    ADD CONSTRAINT notification_delivery_idempotency_key UNIQUE (idempotency_key);


--
-- Name: notification_deliveries notification_delivery_identity; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_deliveries
    ADD CONSTRAINT notification_delivery_identity UNIQUE (occurrence_id, recipient_id, channel);


--
-- Name: notification_occurrences notification_occurrence_idempotency; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_occurrences
    ADD CONSTRAINT notification_occurrence_idempotency UNIQUE (project_id, source_idempotency_key, definition_key);


--
-- Name: notification_occurrences notification_occurrences_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_occurrences
    ADD CONSTRAINT notification_occurrences_pkey PRIMARY KEY (id);


--
-- Name: notification_recipients notification_recipient_occurrence_ref; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_recipients
    ADD CONSTRAINT notification_recipient_occurrence_ref UNIQUE (occurrence_id, recipient_ref);


--
-- Name: notification_recipients notification_recipients_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_recipients
    ADD CONSTRAINT notification_recipients_pkey PRIMARY KEY (id);


--
-- Name: notification_template_active_revisions notification_template_active_identity; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_template_active_revisions
    ADD CONSTRAINT notification_template_active_identity UNIQUE (project_id, definition_key, channel, locale);


--
-- Name: notification_template_revisions notification_template_revision_identity; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_template_revisions
    ADD CONSTRAINT notification_template_revision_identity UNIQUE (project_id, definition_key, channel, locale, revision);


--
-- Name: notification_template_revisions notification_template_revisions_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_template_revisions
    ADD CONSTRAINT notification_template_revisions_pkey PRIMARY KEY (id);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: staff_notification_recipient_events staff_notification_recipient_event_identity; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.staff_notification_recipient_events
    ADD CONSTRAINT staff_notification_recipient_event_identity UNIQUE (recipient_id, definition_key);


--
-- Name: staff_notification_recipients staff_notification_recipient_project_email; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.staff_notification_recipients
    ADD CONSTRAINT staff_notification_recipient_project_email UNIQUE (project_id, email_hash);


--
-- Name: staff_notification_recipients staff_notification_recipients_pkey; Type: CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.staff_notification_recipients
    ADD CONSTRAINT staff_notification_recipients_pkey PRIMARY KEY (id);


--
-- Name: assignment_command assignment_command_command_id_key; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.assignment_command
    ADD CONSTRAINT assignment_command_command_id_key UNIQUE (command_id);


--
-- Name: assignment_command assignment_command_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.assignment_command
    ADD CONSTRAINT assignment_command_pkey PRIMARY KEY (scoped_key);


--
-- Name: assignment assignment_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.assignment
    ADD CONSTRAINT assignment_pkey PRIMARY KEY (target);


--
-- Name: command_result command_result_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.command_result
    ADD CONSTRAINT command_result_pkey PRIMARY KEY (command_id, operation);


--
-- Name: instance_notice instance_notice_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.instance_notice
    ADD CONSTRAINT instance_notice_pkey PRIMARY KEY (id);


--
-- Name: instance_settings instance_settings_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.instance_settings
    ADD CONSTRAINT instance_settings_pkey PRIMARY KEY (instance);


--
-- Name: observation observation_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.observation
    ADD CONSTRAINT observation_pkey PRIMARY KEY (scope, target, service, key, sample_target);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: profile profile_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.profile
    ADD CONSTRAINT profile_pkey PRIMARY KEY (code);


--
-- Name: profile_version profile_version_code_version_key; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.profile_version
    ADD CONSTRAINT profile_version_code_version_key UNIQUE (code, version);


--
-- Name: profile_version profile_version_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.profile_version
    ADD CONSTRAINT profile_version_pkey PRIMARY KEY (id);


--
-- Name: setup setup_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.setup
    ADD CONSTRAINT setup_pkey PRIMARY KEY (instance);


--
-- Name: snapshot snapshot_pkey; Type: CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.snapshot
    ADD CONSTRAINT snapshot_pkey PRIMARY KEY (scope, target, service);


--
-- Name: audit_redeliveries audit_redeliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_redeliveries
    ADD CONSTRAINT audit_redeliveries_pkey PRIMARY KEY (scope_type, scope_id, event_id, generation);


--
-- Name: dead_letter_queue dead_letter_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dead_letter_queue
    ADD CONSTRAINT dead_letter_queue_pkey PRIMARY KEY (id);


--
-- Name: dead_letter_queue dlq_event_handler_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dead_letter_queue
    ADD CONSTRAINT dlq_event_handler_unique UNIQUE (scope_type, scope_id, event_id, handler_service, handler_action);


--
-- Name: domain_events domain_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_events
    ADD CONSTRAINT domain_events_pkey PRIMARY KEY (event_id);


--
-- Name: domain_events domain_events_subject_sequence_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_events
    ADD CONSTRAINT domain_events_subject_sequence_unique UNIQUE (scope_type, scope_id, subject_type, subject_id, event_sequence);


--
-- Name: event_delivery_outcomes event_delivery_outcomes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_delivery_outcomes
    ADD CONSTRAINT event_delivery_outcomes_pkey PRIMARY KEY (scope_type, scope_id, workflow_id);


--
-- Name: event_publications event_publications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_publications
    ADD CONSTRAINT event_publications_pkey PRIMARY KEY (event_id);


--
-- Name: event_publications event_publications_publication_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_publications
    ADD CONSTRAINT event_publications_publication_key_key UNIQUE (publication_key);


--
-- Name: event_subject_counters event_subject_counters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_subject_counters
    ADD CONSTRAINT event_subject_counters_pkey PRIMARY KEY (scope_type, scope_id, subject_type, subject_id);


--
-- Name: smtp_connections_installation_status_idx; Type: INDEX; Schema: app_zaytra_smtp; Owner: -
--

CREATE INDEX smtp_connections_installation_status_idx ON app_zaytra_smtp.smtp_connections USING btree (installation_id, status);


--
-- Name: smtp_connections_one_active_per_installation_idx; Type: INDEX; Schema: app_zaytra_smtp; Owner: -
--

CREATE UNIQUE INDEX smtp_connections_one_active_per_installation_idx ON app_zaytra_smtp.smtp_connections USING btree (installation_id) WHERE (status = 'ACTIVE'::app_zaytra_smtp.smtp_connection_status);


--
-- Name: smtp_connections_project_status_idx; Type: INDEX; Schema: app_zaytra_smtp; Owner: -
--

CREATE INDEX smtp_connections_project_status_idx ON app_zaytra_smtp.smtp_connections USING btree (project_id, status);


--
-- Name: app_catalog_project_display_name_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_catalog_project_display_name_idx ON apps.app_catalog USING btree (project_id, display_name, app_code);


--
-- Name: app_installation_manifest_installation_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_installation_manifest_installation_idx ON apps.app_installation_manifest_snapshots USING btree (installation_id);


--
-- Name: app_installation_scopes_installation_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_installation_scopes_installation_idx ON apps.app_installation_scopes USING btree (installation_id);


--
-- Name: app_installation_secrets_installation_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_installation_secrets_installation_idx ON apps.app_installation_secrets USING btree (installation_id);


--
-- Name: app_installations_active_project_app_key; Type: INDEX; Schema: apps; Owner: -
--

CREATE UNIQUE INDEX app_installations_active_project_app_key ON apps.app_installations USING btree (project_id, app_code) WHERE (status <> 'UNINSTALLED'::apps.app_installation_status);


--
-- Name: app_installations_organization_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_installations_organization_idx ON apps.app_installations USING btree (organization_id);


--
-- Name: app_installations_project_status_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_installations_project_status_idx ON apps.app_installations USING btree (project_id, status);


--
-- Name: app_lifecycle_operations_installation_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_lifecycle_operations_installation_idx ON apps.app_lifecycle_operations USING btree (installation_id, created_at);


--
-- Name: app_lifecycle_operations_status_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_lifecycle_operations_status_idx ON apps.app_lifecycle_operations USING btree (status);


--
-- Name: app_schedule_due; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_schedule_due ON apps.app_installation_schedules USING btree (next_run_at) WHERE (NOT paused);


--
-- Name: app_schedule_in_flight; Type: INDEX; Schema: apps; Owner: -
--

CREATE UNIQUE INDEX app_schedule_in_flight ON apps.app_installation_schedules USING btree (in_flight_workflow_id) WHERE (in_flight_workflow_id IS NOT NULL);


--
-- Name: app_secret_ingress_expiry; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_secret_ingress_expiry ON apps.app_secret_ingress USING btree (project_id, expires_at) WHERE (consumed_at IS NULL);


--
-- Name: app_staged_secrets_consumption; Type: INDEX; Schema: apps; Owner: -
--

CREATE UNIQUE INDEX app_staged_secrets_consumption ON apps.app_staged_secrets USING btree (installation_id, request_key, name) WHERE (request_key IS NOT NULL);


--
-- Name: app_staged_secrets_expiry; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX app_staged_secrets_expiry ON apps.app_staged_secrets USING btree (expires_at) WHERE (consumed_at IS NULL);


--
-- Name: idx_slot_assignments_resolve; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX idx_slot_assignments_resolve ON apps.slot_assignments USING btree (project_id, aggregate, aggregate_id, domain, status, precedence);


--
-- Name: idx_slot_assignments_slot; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX idx_slot_assignments_slot ON apps.slot_assignments USING btree (slot_id);


--
-- Name: receiver_token_active_unique; Type: INDEX; Schema: apps; Owner: -
--

CREATE UNIQUE INDEX receiver_token_active_unique ON apps.app_installation_receiver_tokens USING btree (installation_id) WHERE (status = 'ACTIVE'::text);


--
-- Name: receiver_token_retiring_unique; Type: INDEX; Schema: apps; Owner: -
--

CREATE UNIQUE INDEX receiver_token_retiring_unique ON apps.app_installation_receiver_tokens USING btree (installation_id) WHERE (status = 'RETIRING'::text);


--
-- Name: slot_assignments_target_slot_key; Type: INDEX; Schema: apps; Owner: -
--

CREATE UNIQUE INDEX slot_assignments_target_slot_key ON apps.slot_assignments USING btree (project_id, aggregate, aggregate_id, domain, slot_id);


--
-- Name: slots_capability_route_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX slots_capability_route_idx ON apps.slots USING btree (project_id, capability, operation_contract, status);


--
-- Name: slots_installation_capability_operation_key; Type: INDEX; Schema: apps; Owner: -
--

CREATE UNIQUE INDEX slots_installation_capability_operation_key ON apps.slots USING btree (installation_id, capability, operation_contract);


--
-- Name: slots_installation_idx; Type: INDEX; Schema: apps; Owner: -
--

CREATE INDEX slots_installation_idx ON apps.slots USING btree (installation_id);


--
-- Name: audit_comments_entity_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_comments_entity_timeline_idx ON audit.audit_comments USING btree (organization_id, project_id, entity_type, entity_id, created_at DESC, id);


--
-- Name: audit_entries_actor_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_entries_actor_timeline_idx ON audit.audit_entries USING btree (organization_id, actor_type, actor_id, history_at DESC);


--
-- Name: audit_entries_aggregate_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_entries_aggregate_timeline_idx ON audit.audit_entries USING btree (organization_id, aggregate_type, aggregate_id, history_at DESC, event_id);


--
-- Name: audit_entries_organization_history; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_entries_organization_history ON audit.audit_entries USING btree (organization_id, history_at DESC, event_id) WHERE (project_id IS NULL);


--
-- Name: audit_entries_project_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_entries_project_timeline_idx ON audit.audit_entries USING btree (organization_id, project_id, history_at DESC, event_id);


--
-- Name: audit_entries_trace; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_entries_trace ON audit.audit_entries USING btree (organization_id, project_id, correlation_id, history_at DESC, event_id);


--
-- Name: audit_targets_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_targets_timeline_idx ON audit.audit_targets USING btree (organization_id, target_type, target_id, event_id);


--
-- Name: platform_audit_retention; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_audit_retention ON audit.platform_audit_entries USING btree (retain_until);


--
-- Name: platform_fact_event; Type: INDEX; Schema: audit; Owner: -
--

CREATE UNIQUE INDEX platform_fact_event ON audit.platform_audit_entries USING btree (((fact ->> 'eventId'::text))) WHERE (fact IS NOT NULL);


--
-- Name: platform_fact_subject_sequence; Type: INDEX; Schema: audit; Owner: -
--

CREATE UNIQUE INDEX platform_fact_subject_sequence ON audit.platform_audit_entries USING btree (instance_id, ((fact ->> 'subjectType'::text)), ((fact ->> 'subjectId'::text)), ((fact ->> 'eventSequence'::text))) WHERE (fact IS NOT NULL);


--
-- Name: platform_history_command; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_history_command ON audit.platform_audit_entries USING btree (instance_id, ((security ->> 'commandAttemptId'::text))) WHERE ((security ->> 'outcome'::text) = 'started'::text);


--
-- Name: platform_history_receipt; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_history_receipt ON audit.platform_audit_entries USING btree (instance_id, recorded_at);


--
-- Name: platform_history_start; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_history_start ON audit.platform_audit_entries USING btree (instance_id, ((security ->> 'attemptId'::text))) WHERE ((security ->> 'phase'::text) = 'started'::text);


--
-- Name: platform_history_time; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_history_time ON audit.platform_audit_entries USING btree (instance_id, COALESCE(applied_at, recorded_at));


--
-- Name: platform_iam_attempts; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_iam_attempts ON audit.platform_audit_entries USING btree (instance_id, recorded_at) WHERE ((security ->> 'phase'::text) = ANY (ARRAY['started'::text, 'rejected'::text]));


--
-- Name: platform_iam_command_result; Type: INDEX; Schema: audit; Owner: -
--

CREATE UNIQUE INDEX platform_iam_command_result ON audit.platform_audit_entries USING btree (instance_id, ((security ->> 'commandAttemptId'::text))) WHERE ((security ? 'commandAttemptId'::text) AND ((security ->> 'outcome'::text) <> 'started'::text));


--
-- Name: platform_iam_effects; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_iam_effects ON audit.platform_audit_entries USING btree (instance_id, ((security ->> 'attemptId'::text))) WHERE (security ? 'transaction'::text);


--
-- Name: platform_iam_pending; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_iam_pending ON audit.platform_audit_entries USING btree (instance_id, recorded_at, action_id) WHERE (security ? 'transaction'::text);


--
-- Name: platform_iam_request; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX platform_iam_request ON audit.platform_audit_entries USING btree (instance_id, ((security ->> 'requestId'::text))) WHERE ((security ->> 'phase'::text) = 'administration'::text);


--
-- Name: platform_iam_result; Type: INDEX; Schema: audit; Owner: -
--

CREATE UNIQUE INDEX platform_iam_result ON audit.platform_audit_entries USING btree (instance_id, ((security ->> 'attemptId'::text))) WHERE ((security ->> 'phase'::text) = 'result'::text);


--
-- Name: tenant_history_receipt; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX tenant_history_receipt ON audit.audit_entries USING btree (instance_id, recorded_at) WHERE (origin = 'organization'::text);


--
-- Name: tenant_history_time; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX tenant_history_time ON audit.audit_entries USING btree (instance_id, history_at) WHERE (origin = 'organization'::text);


--
-- Name: checkouts_by_customer; Type: INDEX; Schema: billing; Owner: -
--

CREATE INDEX checkouts_by_customer ON billing.checkouts USING btree (scope, customer);


--
-- Name: credits_by_account; Type: INDEX; Schema: billing; Owner: -
--

CREATE INDEX credits_by_account ON billing.credit_entries USING btree (scope, org);


--
-- Name: receipts_unresolved; Type: INDEX; Schema: billing; Owner: -
--

CREATE INDEX receipts_unresolved ON billing.receipts USING btree (scope, customer) WHERE (reconciled_at IS NULL);


--
-- Name: tag_changes_created; Type: INDEX; Schema: cache; Owner: -
--

CREATE INDEX tag_changes_created ON cache.tag_changes USING btree (created_at);


--
-- Name: tag_changes_xid; Type: INDEX; Schema: cache; Owner: -
--

CREATE INDEX tag_changes_xid ON cache.tag_changes USING btree (xid);


--
-- Name: auth_delivery_due; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX auth_delivery_due ON iam.auth_delivery USING btree (next_attempt_at) WHERE (forwarded_at IS NULL);


--
-- Name: auth_delivery_expiration; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX auth_delivery_expiration ON iam.auth_delivery USING btree (expires_at);


--
-- Name: auth_one_login_code; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX auth_one_login_code ON iam.auth_verification USING btree (realm_id, purpose, address) WHERE (purpose = ANY (ARRAY['email_otp'::text, 'phone_otp'::text]));


--
-- Name: auth_one_platform; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX auth_one_platform ON iam.auth_realm USING btree (kind) WHERE (kind = 'platform'::text);


--
-- Name: auth_recovery_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX auth_recovery_token ON iam.auth_verification USING btree (realm_id, recovery_token_hash) WHERE (recovery_token_hash IS NOT NULL);


--
-- Name: auth_user_status; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX auth_user_status ON iam.auth_user USING btree (realm_id, status);


--
-- Name: auth_verification_owner; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX auth_verification_owner ON iam.auth_verification USING btree (realm_id, user_id, purpose);


--
-- Name: idx_application_account_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_account_application_id ON iam.auth_account USING btree (realm_id, id);


--
-- Name: idx_application_account_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_account_application_user ON iam.auth_account USING btree (realm_id, user_id);


--
-- Name: idx_application_account_provider; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_account_provider ON iam.auth_account USING btree (realm_id, provider_id, account_id);


--
-- Name: idx_application_auth_configuration_application_resource; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_configuration_application_resource ON iam.auth_configuration USING btree (realm_id, resource);


--
-- Name: idx_application_auth_configuration_resource; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_configuration_resource ON iam.auth_configuration USING btree (resource);


--
-- Name: idx_application_auth_origin_application; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_origin_application ON iam.auth_origin USING btree (realm_id);


--
-- Name: idx_application_auth_origin_application_origin; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_origin_application_origin ON iam.auth_origin USING btree (realm_id, origin);


--
-- Name: idx_application_auth_provider_application_enabled; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_provider_application_enabled ON iam.auth_provider USING btree (realm_id, enabled);


--
-- Name: idx_application_auth_provider_application_provider; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_provider_application_provider ON iam.auth_provider USING btree (realm_id, provider);


--
-- Name: idx_application_authorization_context_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_authorization_context_application_client ON iam.auth_authorization_context USING btree (realm_id, client_id);


--
-- Name: idx_application_authorization_context_cleanup; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_authorization_context_cleanup ON iam.auth_authorization_context USING btree (expires_at, consumed_at);


--
-- Name: idx_application_headless_account_ticket_cleanup; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_account_ticket_cleanup ON iam.auth_headless_account_ticket USING btree (expires_at, consumed_at);


--
-- Name: idx_application_headless_account_ticket_grant; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_account_ticket_grant ON iam.auth_headless_account_ticket USING btree (realm_id, grant_id);


--
-- Name: idx_application_headless_account_ticket_session; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_account_ticket_session ON iam.auth_headless_account_ticket USING btree (realm_id, session_id);


--
-- Name: idx_application_headless_social_ticket_cleanup; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_social_ticket_cleanup ON iam.auth_headless_social_ticket USING btree (expires_at, consumed_at);


--
-- Name: idx_application_headless_social_ticket_context; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_social_ticket_context ON iam.auth_headless_social_ticket USING btree (context_id);


--
-- Name: idx_application_jwks_application_created; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_jwks_application_created ON iam.auth_jwks USING btree (realm_id, created_at);


--
-- Name: idx_application_jwks_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_jwks_application_id ON iam.auth_jwks USING btree (realm_id, id);


--
-- Name: idx_application_oauth_access_token_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_application_client ON iam.oauth_access_token USING btree (realm_id, client_id);


--
-- Name: idx_application_oauth_access_token_application_refresh; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_application_refresh ON iam.oauth_access_token USING btree (realm_id, refresh_id);


--
-- Name: idx_application_oauth_access_token_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_application_user ON iam.oauth_access_token USING btree (realm_id, user_id);


--
-- Name: idx_application_oauth_access_token_authorization_code; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_authorization_code ON iam.oauth_access_token USING btree (realm_id, authorization_code_id);


--
-- Name: idx_application_oauth_access_token_expires; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_expires ON iam.oauth_access_token USING btree (realm_id, expires_at);


--
-- Name: idx_application_oauth_access_token_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_access_token_token ON iam.oauth_access_token USING btree (token);


--
-- Name: idx_application_oauth_client_application_client_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_client_application_client_id ON iam.oauth_client USING btree (realm_id, client_id);


--
-- Name: idx_application_oauth_client_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_client_application_id ON iam.oauth_client USING btree (realm_id, id);


--
-- Name: idx_application_oauth_client_application_state; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_client_application_state ON iam.oauth_client USING btree (realm_id, disabled, deleted_at);


--
-- Name: idx_application_oauth_client_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_client_application_user ON iam.oauth_client USING btree (realm_id, user_id);


--
-- Name: idx_application_oauth_client_client_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_client_client_id ON iam.oauth_client USING btree (client_id);


--
-- Name: idx_application_oauth_client_resource_pair; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_client_resource_pair ON iam.oauth_client_resource USING btree (realm_id, client_id, resource_id);


--
-- Name: idx_application_oauth_consent_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_consent_application_client ON iam.oauth_consent USING btree (realm_id, client_id);


--
-- Name: idx_application_oauth_consent_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_consent_application_id ON iam.oauth_consent USING btree (realm_id, id);


--
-- Name: idx_application_oauth_consent_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_consent_application_user ON iam.oauth_consent USING btree (realm_id, user_id);


--
-- Name: idx_application_oauth_refresh_token_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_refresh_token_application_client ON iam.oauth_refresh_token USING btree (realm_id, client_id);


--
-- Name: idx_application_oauth_refresh_token_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_refresh_token_application_id ON iam.oauth_refresh_token USING btree (realm_id, id);


--
-- Name: idx_application_oauth_refresh_token_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_refresh_token_application_user ON iam.oauth_refresh_token USING btree (realm_id, user_id);


--
-- Name: idx_application_oauth_refresh_token_authorization_code; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_refresh_token_authorization_code ON iam.oauth_refresh_token USING btree (realm_id, authorization_code_id);


--
-- Name: idx_application_oauth_refresh_token_expires; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_refresh_token_expires ON iam.oauth_refresh_token USING btree (realm_id, expires_at);


--
-- Name: idx_application_oauth_refresh_token_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_refresh_token_token ON iam.oauth_refresh_token USING btree (token_hash);


--
-- Name: idx_application_oauth_resource_application_identifier; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_resource_application_identifier ON iam.oauth_resource USING btree (realm_id, identifier);


--
-- Name: idx_application_oauth_resource_identifier; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_resource_identifier ON iam.oauth_resource USING btree (identifier);


--
-- Name: idx_application_org; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_org ON iam.application USING btree (organization_id);


--
-- Name: idx_application_org_name; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_org_name ON iam.application USING btree (organization_id, name);


--
-- Name: idx_application_session_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_session_application_id ON iam.auth_session USING btree (realm_id, id);


--
-- Name: idx_application_session_application_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_session_application_token ON iam.auth_session USING btree (realm_id, token);


--
-- Name: idx_application_session_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_session_application_user ON iam.auth_session USING btree (realm_id, user_id);


--
-- Name: idx_application_session_expires_at; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_session_expires_at ON iam.auth_session USING btree (expires_at);


--
-- Name: idx_application_verification_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_verification_application_id ON iam.auth_verification USING btree (realm_id, id);


--
-- Name: idx_application_verification_expires_at; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_verification_expires_at ON iam.auth_verification USING btree (expires_at);


--
-- Name: idx_application_verification_identifier; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_verification_identifier ON iam.auth_verification USING btree (realm_id, identifier);


--
-- Name: idx_application_verification_password_reset_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_verification_password_reset_user ON iam.auth_verification USING btree (realm_id, value) WHERE (purpose = 'recovery'::text);


--
-- Name: idx_org_member_one_owner; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_org_member_one_owner ON iam.organization_member USING btree (organization_id) WHERE is_owner;


--
-- Name: idx_org_member_org; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_org_member_org ON iam.organization_member USING btree (organization_id);


--
-- Name: idx_org_member_unique; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_org_member_unique ON iam.organization_member USING btree (organization_id, user_id);


--
-- Name: idx_org_member_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_org_member_user ON iam.organization_member USING btree (user_id);


--
-- Name: idx_organization_name; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_organization_name ON iam.organization USING btree (name) WHERE (lifecycle_state <> 'CANCELLED'::text);


--
-- Name: idx_role_domain; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_role_domain ON iam.role USING btree (organization_id, domain);


--
-- Name: idx_role_org; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_role_org ON iam.role USING btree (organization_id);


--
-- Name: idx_role_org_domain_name; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_role_org_domain_name ON iam.role USING btree (organization_id, domain, name);


--
-- Name: idx_role_permission_org; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_role_permission_org ON iam.role_permission USING btree (organization_id);


--
-- Name: idx_service_linked_owner_active; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_service_linked_owner_active ON iam.service_linked_resource USING btree (organization_id, linked_service, linked_owner_type, linked_owner_id) WHERE (deleted_at IS NULL);


--
-- Name: idx_user_role_domain; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_user_role_domain ON iam.user_role USING btree (domain);


--
-- Name: idx_user_role_org_role; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_user_role_org_role ON iam.user_role USING btree (organization_id, role_id);


--
-- Name: idx_user_role_org_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_user_role_org_user ON iam.user_role USING btree (organization_id, user_id);


--
-- Name: idx_user_role_unique; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_user_role_unique ON iam.user_role USING btree (organization_id, user_id, domain);


--
-- Name: idx_user_role_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_user_role_user ON iam.user_role USING btree (user_id);


--
-- Name: lifecycle_account_lookup; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX lifecycle_account_lookup ON iam.lifecycle_command USING btree (account_lookup) WHERE (account_lookup IS NOT NULL);


--
-- Name: lifecycle_command_target; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX lifecycle_command_target ON iam.lifecycle_command USING btree (organization_id, project_id);


--
-- Name: lifecycle_unsettled; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX lifecycle_unsettled ON iam.lifecycle_command USING btree (command_id) WHERE (NOT settled);


--
-- Name: oauth_access_token_grant; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX oauth_access_token_grant ON iam.oauth_access_token USING btree (grant_id, realm_id);


--
-- Name: oauth_access_token_session; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX oauth_access_token_session ON iam.oauth_access_token USING btree (session_id, realm_id);


--
-- Name: oauth_client_realm_unique; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX oauth_client_realm_unique ON iam.oauth_client USING btree (realm_id, resource_audience);


--
-- Name: oauth_grant_expiry; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX oauth_grant_expiry ON iam.oauth_grant USING btree (expires_at);


--
-- Name: oauth_grant_session; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX oauth_grant_session ON iam.oauth_grant USING btree (realm_id, user_id, session_id);


--
-- Name: oauth_grant_session_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX oauth_grant_session_id ON iam.oauth_grant USING btree (session_id);


--
-- Name: oauth_refresh_one_active; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX oauth_refresh_one_active ON iam.oauth_refresh_token USING btree (realm_id, grant_id) WHERE (revoked IS NULL);


--
-- Name: oauth_refresh_one_successor; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX oauth_refresh_one_successor ON iam.oauth_refresh_token USING btree (realm_id, predecessor_id) WHERE (predecessor_id IS NOT NULL);


--
-- Name: oauth_refresh_token_grant; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX oauth_refresh_token_grant ON iam.oauth_refresh_token USING btree (grant_id, realm_id);


--
-- Name: oauth_refresh_token_session; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX oauth_refresh_token_session ON iam.oauth_refresh_token USING btree (session_id, realm_id);


--
-- Name: one_instance_settings; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX one_instance_settings ON iam.instance_settings USING btree ((true));


--
-- Name: organization_due; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX organization_due ON iam.organization USING btree (purge_deadline_at, id) WHERE (request_id IS NOT NULL);


--
-- Name: project_due; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX project_due ON iam.project USING btree (purge_deadline_at, id) WHERE (request_id IS NOT NULL);


--
-- Name: project_name_key; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX project_name_key ON iam.project USING btree (name) WHERE (deleted_at IS NULL);


--
-- Name: project_org_page; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX project_org_page ON iam.project USING btree (organization_id, created_at, id) WHERE (deleted_at IS NULL);


--
-- Name: system_mail_pending; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX system_mail_pending ON iam.system_mail USING btree (next_attempt_at, id) WHERE (status = 'pending'::text);


--
-- Name: transfer_open; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX transfer_open ON iam.transfer_proposal USING btree (organization_id) WHERE (NOT closed);


--
-- Name: uq_resource_management_resource; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX uq_resource_management_resource ON iam.resource_management USING btree (organization_id, resource_kind, resource_id);


--
-- Name: uq_service_linked_resource_active; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX uq_service_linked_resource_active ON iam.service_linked_resource USING btree (organization_id, resource_kind, resource_id) WHERE (deleted_at IS NULL);


--
-- Name: asset_group_capacity; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX asset_group_capacity ON media.asset_groups USING btree (organization_id, id);


--
-- Name: idx_asset_groups_owner; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_asset_groups_owner ON media.asset_groups USING btree (owner_type, owner_id);


--
-- Name: idx_asset_groups_owner_type; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_asset_groups_owner_type ON media.asset_groups USING btree (owner_type);


--
-- Name: idx_buckets_project_id; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_buckets_project_id ON media.buckets USING btree (project_id);


--
-- Name: idx_buckets_status; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_buckets_status ON media.buckets USING btree (status) WHERE (deleted_at IS NULL);


--
-- Name: idx_cdn_configurations_default; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_cdn_configurations_default ON media.cdn_configurations USING btree (asset_group_id) WHERE ((enabled = true) AND (is_default = true));


--
-- Name: idx_cdn_configurations_name; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_cdn_configurations_name ON media.cdn_configurations USING btree (asset_group_id, name);


--
-- Name: idx_cdn_configurations_provider; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_cdn_configurations_provider ON media.cdn_configurations USING btree (asset_group_id, provider);


--
-- Name: idx_cdn_routing_rules_configuration; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_cdn_routing_rules_configuration ON media.cdn_routing_rules USING btree (cdn_configuration_id);


--
-- Name: idx_cdn_routing_rules_name; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_cdn_routing_rules_name ON media.cdn_routing_rules USING btree (asset_group_id, name);


--
-- Name: idx_cdn_routing_rules_priority; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_cdn_routing_rules_priority ON media.cdn_routing_rules USING btree (asset_group_id, priority) WHERE (enabled = true);


--
-- Name: idx_external_media_asset_group; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_external_media_asset_group ON media.external_media USING btree (asset_group_id);


--
-- Name: idx_external_media_external_id; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_external_media_external_id ON media.external_media USING btree (asset_group_id, external_id);


--
-- Name: idx_fbr_entity; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_fbr_entity ON media.file_back_refs USING btree (service, entity_type, entity_id);


--
-- Name: idx_fbr_file_usage; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_fbr_file_usage ON media.file_back_refs USING btree (file_id, entity_type, entity_id);


--
-- Name: idx_fds_gc_soft_deleted; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_fds_gc_soft_deleted ON media.file_deletion_states USING btree (file_id) WHERE ((deletion_state)::text = 'SOFT_DELETED'::text);


--
-- Name: idx_fds_gc_soft_deleted_clean; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_fds_gc_soft_deleted_clean ON media.file_deletion_states USING btree (file_id) WHERE (((deletion_state)::text = 'SOFT_DELETED'::text) AND (deletion_error_code IS NULL));


--
-- Name: idx_fds_stuck_deleting; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_fds_stuck_deleting ON media.file_deletion_states USING btree (deleting_started_at, file_id) WHERE (((deletion_state)::text = 'DELETING'::text) AND (deleting_started_at IS NOT NULL));


--
-- Name: idx_files_asset_group; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_files_asset_group ON media.files USING btree (asset_group_id) WHERE (deleted_at IS NULL);


--
-- Name: idx_files_content_hash; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_files_content_hash ON media.files USING btree (asset_group_id, content_hash) WHERE ((deleted_at IS NULL) AND (content_hash IS NOT NULL));


--
-- Name: idx_files_created_at; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_files_created_at ON media.files USING btree (asset_group_id, created_at DESC) WHERE (deleted_at IS NULL);


--
-- Name: idx_files_deleted_at; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_files_deleted_at ON media.files USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: idx_files_idempotency_key; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_files_idempotency_key ON media.files USING btree (asset_group_id, idempotency_key) WHERE ((deleted_at IS NULL) AND (idempotency_key IS NOT NULL));


--
-- Name: idx_files_media_type; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_files_media_type ON media.files USING btree (asset_group_id, media_type) WHERE (deleted_at IS NULL);


--
-- Name: idx_files_preview_file; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_files_preview_file ON media.files USING btree (preview_file_id);


--
-- Name: idx_files_provider; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_files_provider ON media.files USING btree (asset_group_id, provider) WHERE (deleted_at IS NULL);


--
-- Name: idx_files_source_url; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_files_source_url ON media.files USING btree (asset_group_id, source_url) WHERE ((deleted_at IS NULL) AND (source_url IS NOT NULL));


--
-- Name: idx_media_expiry; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_media_expiry ON media.files USING btree (expires_at, id) WHERE ((access = 'PRIVATE'::text) AND (deleted_at IS NULL));


--
-- Name: idx_media_sources_order; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_media_sources_order ON media.media_sources USING btree (media_file_id, kind, sort_order);


--
-- Name: idx_s3_objects_asset_group; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_s3_objects_asset_group ON media.s3_objects USING btree (asset_group_id);


--
-- Name: idx_s3_objects_bucket; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_s3_objects_bucket ON media.s3_objects USING btree (bucket_id);


--
-- Name: idx_s3_objects_key; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_s3_objects_key ON media.s3_objects USING btree (bucket_id, object_key);


--
-- Name: logo_attachment_active; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX logo_attachment_active ON media.logo_attachment USING btree (file_id, organization_id) WHERE (released_by IS NULL);


--
-- Name: managed_file_capacity; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX managed_file_capacity ON media.files USING btree (asset_group_id) INCLUDE (size_bytes) WHERE ((provider)::text = 'S3'::text);


--
-- Name: pending_media_cleanup; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX pending_media_cleanup ON media.deletion_receipt USING btree (asset_group_id, created_at) WHERE (accepted_at IS NULL);


--
-- Name: upload_attempt_expiry; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX upload_attempt_expiry ON media.upload_attempt USING btree (expires_at, id);


--
-- Name: upload_attempt_group; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX upload_attempt_group ON media.upload_attempt USING btree (asset_group_id);


--
-- Name: upload_attempt_worker; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX upload_attempt_worker ON media.upload_attempt USING btree (workflow_id) WHERE ((workflow_id IS NOT NULL) AND (NOT abandoned));


--
-- Name: url_upload_job_project_idx; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX url_upload_job_project_idx ON media.url_upload_job USING btree (project_id, created_at);


--
-- Name: notification_audit_project_created_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX notification_audit_project_created_idx ON notifications.notification_audit_events USING btree (project_id, created_at DESC);


--
-- Name: notification_delivery_attempt_project_delivery_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX notification_delivery_attempt_project_delivery_idx ON notifications.notification_delivery_attempts USING btree (project_id, delivery_id);


--
-- Name: notification_delivery_attempt_provider_open_key; Type: INDEX; Schema: notifications; Owner: -
--

CREATE UNIQUE INDEX notification_delivery_attempt_provider_open_key ON notifications.notification_delivery_attempts USING btree (delivery_id, provider_slot_id) WHERE ((provider_slot_id IS NOT NULL) AND (status <> 'FAILED'::notifications.notification_attempt_status));


--
-- Name: notification_delivery_operational_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX notification_delivery_operational_idx ON notifications.notification_deliveries USING btree (project_id, status, next_attempt_at);


--
-- Name: notification_occurrence_project_created_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX notification_occurrence_project_created_idx ON notifications.notification_occurrences USING btree (project_id, created_at DESC);


--
-- Name: notification_occurrence_retention_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX notification_occurrence_retention_idx ON notifications.notification_occurrences USING btree (pii_purged_at, created_at);


--
-- Name: notification_recipient_project_occurrence_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX notification_recipient_project_occurrence_idx ON notifications.notification_recipients USING btree (project_id, occurrence_id);


--
-- Name: notification_template_revision_lookup_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX notification_template_revision_lookup_idx ON notifications.notification_template_revisions USING btree (project_id, definition_key, channel, locale);


--
-- Name: staff_notification_recipient_event_lookup_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX staff_notification_recipient_event_lookup_idx ON notifications.staff_notification_recipient_events USING btree (project_id, definition_key, enabled);


--
-- Name: staff_notification_recipient_project_enabled_idx; Type: INDEX; Schema: notifications; Owner: -
--

CREATE INDEX staff_notification_recipient_project_enabled_idx ON notifications.staff_notification_recipients USING btree (project_id, enabled);


--
-- Name: assignment_command_target; Type: INDEX; Schema: operations; Owner: -
--

CREATE INDEX assignment_command_target ON operations.assignment_command USING btree (target);


--
-- Name: instance_notice_due; Type: INDEX; Schema: operations; Owner: -
--

CREATE INDEX instance_notice_due ON operations.instance_notice USING btree (send_at, id) WHERE (accepted_at IS NULL);


--
-- Name: audit_publication_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_publication_action ON public.event_publications USING btree (((audit_receipt ->> 'instanceId'::text)), ((audit_receipt ->> 'occurredAt'::text))) WHERE (audit_receipt IS NOT NULL);


--
-- Name: audit_publication_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_publication_time ON public.event_publications USING btree (((audit_receipt ->> 'instanceId'::text)), published_at) WHERE (audit_receipt IS NOT NULL);


--
-- Name: domain_events_unconfirmed_audit_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX domain_events_unconfirmed_audit_idx ON public.domain_events USING btree (scope_type, scope_id, "timestamp") WHERE ((event_type = 'auditFactRecorded'::text) AND (status <> 'dispatched'::text));


--
-- Name: idx_dlq_event_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dlq_event_type ON public.dead_letter_queue USING btree (event_type, status);


--
-- Name: idx_dlq_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dlq_expires ON public.dead_letter_queue USING btree (expires_at) WHERE (expires_at IS NOT NULL);


--
-- Name: idx_dlq_organization; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dlq_organization ON public.dead_letter_queue USING btree (scope_type, scope_id, status);


--
-- Name: idx_dlq_outcome_unknown; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dlq_outcome_unknown ON public.dead_letter_queue USING btree (failed_at) WHERE (error_code = 'EVENT_DELIVERY_OUTCOME_UNKNOWN'::text);


--
-- Name: idx_dlq_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dlq_status ON public.dead_letter_queue USING btree (status);


--
-- Name: idx_domain_events_dispatch_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domain_events_dispatch_pending ON public.domain_events USING btree (scope_type, scope_id, dispatch_position) WHERE (status = 'pending'::text);


--
-- Name: idx_domain_events_dispatch_window; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domain_events_dispatch_window ON public.domain_events USING btree (scope_type, scope_id, status, locked_by) WHERE (status = ANY (ARRAY['claimed'::text, 'dispatching'::text]));


--
-- Name: idx_domain_events_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domain_events_pending ON public.domain_events USING btree (status, created_at);


--
-- Name: idx_event_delivery_outcomes_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_event_delivery_outcomes_created ON public.event_delivery_outcomes USING btree (created_at, scope_type, scope_id);


--
-- Name: idx_events_correlation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_correlation ON public.domain_events USING btree (correlation_id);


--
-- Name: idx_events_organization_timestamp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_organization_timestamp ON public.domain_events USING btree (scope_type, scope_id, "timestamp" DESC);


--
-- Name: idx_events_parent_workflow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_parent_workflow ON public.domain_events USING btree (parent_workflow_id, event_type);


--
-- Name: idx_events_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_status ON public.domain_events USING btree (status) WHERE (status = ANY (ARRAY['pending'::text, 'dispatching'::text, 'failed'::text]));


--
-- Name: idx_events_subject_timeline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_subject_timeline ON public.domain_events USING btree (scope_type, scope_id, subject_type, subject_id, event_sequence DESC, "timestamp" DESC);


--
-- Name: idx_events_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_type ON public.domain_events USING btree (event_type);


--
-- Name: idx_events_type_timestamp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_type_timestamp ON public.domain_events USING btree (scope_type, scope_id, event_type, "timestamp" DESC);


--
-- Name: audit_comments audit_comments_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_comments_append_only BEFORE DELETE OR UPDATE ON audit.audit_comments FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_comments audit_comments_no_truncate; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_comments_no_truncate BEFORE TRUNCATE ON audit.audit_comments FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_entries audit_entries_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_entries_append_only BEFORE DELETE OR UPDATE ON audit.audit_entries FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_entries audit_entries_no_truncate; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_entries_no_truncate BEFORE TRUNCATE ON audit.audit_entries FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_operations audit_operations_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_operations_append_only BEFORE DELETE OR UPDATE ON audit.audit_operations FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_operations audit_operations_no_truncate; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_operations_no_truncate BEFORE TRUNCATE ON audit.audit_operations FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_targets audit_targets_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_targets_append_only BEFORE DELETE OR UPDATE ON audit.audit_targets FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_targets audit_targets_no_truncate; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_targets_no_truncate BEFORE TRUNCATE ON audit.audit_targets FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: platform_audit_entries platform_audit_immutable; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER platform_audit_immutable BEFORE UPDATE OR TRUNCATE ON audit.platform_audit_entries FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: platform_audit_entries platform_audit_retention; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER platform_audit_retention BEFORE DELETE ON audit.platform_audit_entries FOR EACH ROW WHEN ((old.retain_until > now())) EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: auth_account advance_password_version; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER advance_password_version AFTER UPDATE OF password ON iam.auth_account FOR EACH ROW WHEN ((old.password IS DISTINCT FROM new.password)) EXECUTE FUNCTION iam.advance_password_version();


--
-- Name: auth_configuration application_policy_required; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE CONSTRAINT TRIGGER application_policy_required AFTER DELETE ON iam.auth_configuration DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.require_application_realm();


--
-- Name: auth_realm application_realm_required; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE CONSTRAINT TRIGGER application_realm_required AFTER DELETE ON iam.auth_realm DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.require_application_realm();


--
-- Name: application application_requires_realm; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE CONSTRAINT TRIGGER application_requires_realm AFTER INSERT OR UPDATE OF id ON iam.application DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.require_application_realm();


--
-- Name: application archive_realm; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER archive_realm AFTER UPDATE OF deleted_at ON iam.application FOR EACH ROW WHEN ((new.deleted_at IS NOT NULL)) EXECUTE FUNCTION iam.archive_realm();


--
-- Name: auth_session cancel_session_email_change; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER cancel_session_email_change AFTER DELETE ON iam.auth_session FOR EACH ROW WHEN ((pg_trigger_depth() = 0)) EXECUTE FUNCTION iam.cancel_session_email_change();


--
-- Name: auth_jwks check_signing_key; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER check_signing_key BEFORE INSERT OR UPDATE ON iam.auth_jwks FOR EACH ROW EXECUTE FUNCTION iam.check_signing_key();


--
-- Name: oauth_client client_resource; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER client_resource BEFORE INSERT OR UPDATE OF realm_id, client_id, resource_audience ON iam.oauth_client FOR EACH ROW EXECUTE FUNCTION iam.check_realm_resource();


--
-- Name: oauth_client close_grants_on_client_policy; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER close_grants_on_client_policy AFTER UPDATE OF disabled, deleted_at, scopes, skip_consent, public, token_endpoint_auth_method, resource_audience ON iam.oauth_client FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();


--
-- Name: oauth_consent close_grants_on_consent_policy; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER close_grants_on_consent_policy AFTER UPDATE OF scopes, resources ON iam.oauth_consent FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();


--
-- Name: oauth_resource close_grants_on_resource_policy; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER close_grants_on_resource_policy AFTER DELETE OR UPDATE OF disabled, allowed_scopes ON iam.oauth_resource FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();


--
-- Name: oauth_client_resource close_grants_on_resource_unlink; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER close_grants_on_resource_unlink AFTER DELETE OR UPDATE OF resource_id, client_id ON iam.oauth_client_resource FOR EACH ROW EXECUTE FUNCTION iam.close_grants_outside_policy();


--
-- Name: auth_session close_session_grants; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER close_session_grants BEFORE DELETE ON iam.auth_session FOR EACH ROW EXECUTE FUNCTION iam.close_session_grants();


--
-- Name: auth_user guard_identity; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER guard_identity BEFORE UPDATE ON iam.auth_user FOR EACH ROW EXECUTE FUNCTION iam.guard_identity();


--
-- Name: auth_user invalidate_credential_proofs; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER invalidate_credential_proofs AFTER UPDATE ON iam.auth_user FOR EACH ROW WHEN ((old.credentials_version <> new.credentials_version)) EXECUTE FUNCTION iam.invalidate_credential_proofs();


--
-- Name: auth_user operator_identity_guard; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER operator_identity_guard AFTER UPDATE OF status, email, email_verified, synthetic_email ON iam.auth_user FOR EACH ROW EXECUTE FUNCTION iam.guard_operator_owner();


--
-- Name: operator_assignment operator_owner_guard; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER operator_owner_guard AFTER INSERT OR DELETE OR UPDATE ON iam.operator_assignment FOR EACH ROW EXECUTE FUNCTION iam.guard_operator_owner();


--
-- Name: auth_realm protect_realm; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER protect_realm BEFORE UPDATE ON iam.auth_realm FOR EACH ROW EXECUTE FUNCTION iam.protect_realm();


--
-- Name: auth_configuration realm_resource; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER realm_resource BEFORE INSERT OR UPDATE OF realm_id, resource ON iam.auth_configuration FOR EACH ROW EXECUTE FUNCTION iam.check_realm_resource();


--
-- Name: oauth_refresh_token refresh_lineage; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER refresh_lineage BEFORE UPDATE ON iam.oauth_refresh_token FOR EACH ROW EXECUTE FUNCTION iam.guard_refresh_lineage();


--
-- Name: auth_session require_session_owner; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER require_session_owner BEFORE INSERT OR UPDATE OF realm_id, user_id, operator_session, operator_epoch, expires_at ON iam.auth_session FOR EACH ROW EXECUTE FUNCTION iam.require_session_owner();


--
-- Name: auth_session session_factor_immutable; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER session_factor_immutable BEFORE UPDATE OF factor_state ON iam.auth_session FOR EACH ROW EXECUTE FUNCTION iam.keep_session_factor();


--
-- Name: notification_template_revisions notification_template_revisions_immutable; Type: TRIGGER; Schema: notifications; Owner: -
--

CREATE TRIGGER notification_template_revisions_immutable BEFORE DELETE OR UPDATE ON notifications.notification_template_revisions FOR EACH ROW EXECUTE FUNCTION notifications.reject_template_revision_mutation();


--
-- Name: smtp_connections smtp_connections_installation_id_app_installations_id_fk; Type: FK CONSTRAINT; Schema: app_zaytra_smtp; Owner: -
--

ALTER TABLE ONLY app_zaytra_smtp.smtp_connections
    ADD CONSTRAINT smtp_connections_installation_id_app_installations_id_fk FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id);


--
-- Name: app_installation_manifest_snapshots app_installation_manifest_snapshots_installation_id_app_install; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_manifest_snapshots
    ADD CONSTRAINT app_installation_manifest_snapshots_installation_id_app_install FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id) ON DELETE CASCADE;


--
-- Name: app_installation_receiver_tokens app_installation_receiver_tokens_installation_id_fkey; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_receiver_tokens
    ADD CONSTRAINT app_installation_receiver_tokens_installation_id_fkey FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id) ON DELETE CASCADE;


--
-- Name: app_installation_schedules app_installation_schedules_installation_id_fkey; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_schedules
    ADD CONSTRAINT app_installation_schedules_installation_id_fkey FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id) ON DELETE CASCADE;


--
-- Name: app_installation_scopes app_installation_scopes_installation_id_app_installations_id_fk; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_scopes
    ADD CONSTRAINT app_installation_scopes_installation_id_app_installations_id_fk FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id) ON DELETE CASCADE;


--
-- Name: app_installation_secrets app_installation_secrets_installation_id_app_installations_id_f; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_installation_secrets
    ADD CONSTRAINT app_installation_secrets_installation_id_app_installations_id_f FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id) ON DELETE CASCADE;


--
-- Name: app_lifecycle_operations app_lifecycle_operations_installation_id_app_installations_id_f; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.app_lifecycle_operations
    ADD CONSTRAINT app_lifecycle_operations_installation_id_app_installations_id_f FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id) ON DELETE CASCADE;


--
-- Name: slot_assignments slot_assignments_slot_id_slots_id_fk; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.slot_assignments
    ADD CONSTRAINT slot_assignments_slot_id_slots_id_fk FOREIGN KEY (slot_id) REFERENCES apps.slots(id) ON DELETE CASCADE;


--
-- Name: slots slots_installation_id_app_installations_id_fk; Type: FK CONSTRAINT; Schema: apps; Owner: -
--

ALTER TABLE ONLY apps.slots
    ADD CONSTRAINT slots_installation_id_app_installations_id_fk FOREIGN KEY (installation_id) REFERENCES apps.app_installations(id) ON DELETE CASCADE;


--
-- Name: audit_operations audit_operations_event_id_fkey; Type: FK CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_operations
    ADD CONSTRAINT audit_operations_event_id_fkey FOREIGN KEY (event_id) REFERENCES audit.audit_entries(event_id) ON DELETE RESTRICT;


--
-- Name: audit_targets audit_targets_entry_organization_fk; Type: FK CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_targets
    ADD CONSTRAINT audit_targets_entry_organization_fk FOREIGN KEY (event_id, organization_id) REFERENCES audit.audit_entries(event_id, organization_id) ON DELETE RESTRICT;


--
-- Name: checkouts checkouts_scope_customer_fkey; Type: FK CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.checkouts
    ADD CONSTRAINT checkouts_scope_customer_fkey FOREIGN KEY (scope, customer) REFERENCES billing.accounts(scope, customer);


--
-- Name: credit_entries credit_entries_scope_org_purchase_fkey; Type: FK CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.credit_entries
    ADD CONSTRAINT credit_entries_scope_org_purchase_fkey FOREIGN KEY (scope, org, purchase) REFERENCES billing.purchases(scope, org, purchase);


--
-- Name: purchases purchases_scope_org_fkey; Type: FK CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.purchases
    ADD CONSTRAINT purchases_scope_org_fkey FOREIGN KEY (scope, org) REFERENCES billing.accounts(scope, org);


--
-- Name: refunds refunds_scope_org_purchase_fkey; Type: FK CONSTRAINT; Schema: billing; Owner: -
--

ALTER TABLE ONLY billing.refunds
    ADD CONSTRAINT refunds_scope_org_purchase_fkey FOREIGN KEY (scope, org, purchase) REFERENCES billing.purchases(scope, org, purchase);


--
-- Name: auth_authorization_context application_authorization_context_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_authorization_context
    ADD CONSTRAINT application_authorization_context_client_fk FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;


--
-- Name: auth_authorization_context application_authorization_context_resource_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_authorization_context
    ADD CONSTRAINT application_authorization_context_resource_fk FOREIGN KEY (realm_id, client_id, resource) REFERENCES iam.oauth_client(realm_id, client_id, resource_audience) ON DELETE CASCADE;


--
-- Name: oauth_access_token application_oauth_access_token_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_client_fk FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;


--
-- Name: oauth_client_resource application_oauth_client_resource_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client_resource
    ADD CONSTRAINT application_oauth_client_resource_client_fk FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;


--
-- Name: oauth_client_resource application_oauth_client_resource_resource_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client_resource
    ADD CONSTRAINT application_oauth_client_resource_resource_fk FOREIGN KEY (realm_id, resource_id) REFERENCES iam.oauth_resource(realm_id, identifier) ON DELETE CASCADE;


--
-- Name: oauth_consent application_oauth_consent_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_consent
    ADD CONSTRAINT application_oauth_consent_client_fk FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;


--
-- Name: oauth_refresh_token application_oauth_refresh_token_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_client_fk FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;


--
-- Name: application application_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application
    ADD CONSTRAINT application_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: application_registration_confirmation application_registration_conf_realm_id_application_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_registration_confirmation
    ADD CONSTRAINT application_registration_conf_realm_id_application_user_id_fkey FOREIGN KEY (realm_id, application_user_id) REFERENCES iam.application_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: application_registration_confirmation application_registration_confirmat_realm_id_application_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_registration_confirmation
    ADD CONSTRAINT application_registration_confirmat_realm_id_application_id_fkey FOREIGN KEY (realm_id, application_id) REFERENCES iam.auth_realm(id, application_id) ON DELETE CASCADE;


--
-- Name: application_registration_confirmation application_registration_confirmation_application_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_registration_confirmation
    ADD CONSTRAINT application_registration_confirmation_application_fk FOREIGN KEY (organization_id, application_id) REFERENCES iam.application(organization_id, id) ON DELETE CASCADE;


--
-- Name: application_user application_user_global_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_global_user_id_fkey FOREIGN KEY (global_user_id) REFERENCES iam.platform_user(id) ON DELETE SET NULL;


--
-- Name: application_user application_user_realm_id_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_realm_id_id_fkey FOREIGN KEY (realm_id, id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: application_user application_user_realm_id_kind_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_realm_id_kind_fkey FOREIGN KEY (realm_id, kind) REFERENCES iam.auth_realm(id, kind) ON DELETE CASCADE;


--
-- Name: auth_account auth_account_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_account
    ADD CONSTRAINT auth_account_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_account auth_account_realm_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_account
    ADD CONSTRAINT auth_account_realm_id_user_id_fkey FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: auth_authorization_context auth_authorization_context_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_authorization_context
    ADD CONSTRAINT auth_authorization_context_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_configuration auth_configuration_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_configuration
    ADD CONSTRAINT auth_configuration_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_delivery_profile auth_delivery_profile_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_delivery_profile
    ADD CONSTRAINT auth_delivery_profile_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_delivery auth_delivery_realm_id_verification_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_delivery
    ADD CONSTRAINT auth_delivery_realm_id_verification_id_fkey FOREIGN KEY (realm_id, verification_id) REFERENCES iam.auth_verification(realm_id, id) ON DELETE CASCADE;


--
-- Name: auth_headless_account_ticket auth_headless_account_ticket_realm_id_client_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_account_ticket
    ADD CONSTRAINT auth_headless_account_ticket_realm_id_client_id_fkey FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;


--
-- Name: auth_headless_account_ticket auth_headless_account_ticket_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_account_ticket
    ADD CONSTRAINT auth_headless_account_ticket_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_headless_account_ticket auth_headless_account_ticket_realm_id_grant_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_account_ticket
    ADD CONSTRAINT auth_headless_account_ticket_realm_id_grant_id_fkey FOREIGN KEY (realm_id, grant_id) REFERENCES iam.oauth_grant(realm_id, id) ON DELETE CASCADE;


--
-- Name: auth_headless_account_ticket auth_headless_account_ticket_realm_id_session_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_account_ticket
    ADD CONSTRAINT auth_headless_account_ticket_realm_id_session_id_user_id_fkey FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id) ON DELETE CASCADE;


--
-- Name: auth_headless_social_ticket auth_headless_social_ticket_realm_id_context_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_social_ticket
    ADD CONSTRAINT auth_headless_social_ticket_realm_id_context_id_fkey FOREIGN KEY (realm_id, context_id) REFERENCES iam.auth_authorization_context(realm_id, id) ON DELETE CASCADE;


--
-- Name: auth_headless_social_ticket auth_headless_social_ticket_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_headless_social_ticket
    ADD CONSTRAINT auth_headless_social_ticket_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_jwks auth_jwks_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_jwks
    ADD CONSTRAINT auth_jwks_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_origin auth_origin_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_origin
    ADD CONSTRAINT auth_origin_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_provider auth_provider_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_provider
    ADD CONSTRAINT auth_provider_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_realm auth_realm_application_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_realm
    ADD CONSTRAINT auth_realm_application_id_fkey FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: auth_session auth_session_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_session
    ADD CONSTRAINT auth_session_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_session auth_session_realm_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_session
    ADD CONSTRAINT auth_session_realm_id_user_id_fkey FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: auth_two_factor auth_two_factor_realm_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_two_factor
    ADD CONSTRAINT auth_two_factor_realm_id_user_id_fkey FOREIGN KEY (realm_id, user_id) REFERENCES iam.platform_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: auth_user auth_user_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_user
    ADD CONSTRAINT auth_user_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_verification auth_verification_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_verification
    ADD CONSTRAINT auth_verification_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: auth_verification auth_verification_realm_id_session_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_verification
    ADD CONSTRAINT auth_verification_realm_id_session_id_user_id_fkey FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id) ON DELETE CASCADE;


--
-- Name: auth_verification auth_verification_realm_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.auth_verification
    ADD CONSTRAINT auth_verification_realm_id_user_id_fkey FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: organization_member member_platform_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization_member
    ADD CONSTRAINT member_platform_user_fk FOREIGN KEY (user_id) REFERENCES iam.platform_user(id) ON DELETE RESTRICT;


--
-- Name: oauth_access_token oauth_access_token_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT oauth_access_token_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: oauth_access_token oauth_access_token_realm_id_grant_id_client_id_user_id_aut_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT oauth_access_token_realm_id_grant_id_client_id_user_id_aut_fkey FOREIGN KEY (realm_id, grant_id, client_id, user_id, authorization_code_id) REFERENCES iam.oauth_grant(realm_id, id, client_id, user_id, authorization_code_id) ON DELETE CASCADE;


--
-- Name: oauth_access_token oauth_access_token_realm_id_grant_id_session_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT oauth_access_token_realm_id_grant_id_session_id_fkey FOREIGN KEY (realm_id, grant_id, session_id) REFERENCES iam.oauth_grant(realm_id, id, session_id);


--
-- Name: oauth_access_token oauth_access_token_realm_id_refresh_id_grant_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT oauth_access_token_realm_id_refresh_id_grant_id_fkey FOREIGN KEY (realm_id, refresh_id, grant_id) REFERENCES iam.oauth_refresh_token(realm_id, id, grant_id) ON DELETE CASCADE;


--
-- Name: oauth_access_token oauth_access_token_session_owner_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_access_token
    ADD CONSTRAINT oauth_access_token_session_owner_fk FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id) ON DELETE SET NULL (session_id);


--
-- Name: oauth_client oauth_client_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client
    ADD CONSTRAINT oauth_client_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: oauth_client oauth_client_realm_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client
    ADD CONSTRAINT oauth_client_realm_id_user_id_fkey FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE SET NULL (user_id);


--
-- Name: oauth_client_resource oauth_client_resource_realm_id_client_id_resource_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client_resource
    ADD CONSTRAINT oauth_client_resource_realm_id_client_id_resource_id_fkey FOREIGN KEY (realm_id, client_id, resource_id) REFERENCES iam.oauth_client(realm_id, client_id, resource_audience) ON DELETE CASCADE;


--
-- Name: oauth_client_resource oauth_client_resource_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_client_resource
    ADD CONSTRAINT oauth_client_resource_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: oauth_consent oauth_consent_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_consent
    ADD CONSTRAINT oauth_consent_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: oauth_consent oauth_consent_realm_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_consent
    ADD CONSTRAINT oauth_consent_realm_id_user_id_fkey FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: oauth_grant oauth_grant_realm_id_client_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_client_id_fkey FOREIGN KEY (realm_id, client_id) REFERENCES iam.oauth_client(realm_id, client_id) ON DELETE CASCADE;


--
-- Name: oauth_grant oauth_grant_realm_id_consent_id_client_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_consent_id_client_id_user_id_fkey FOREIGN KEY (realm_id, consent_id, client_id, user_id) REFERENCES iam.oauth_consent(realm_id, id, client_id, user_id) ON DELETE CASCADE;


--
-- Name: oauth_grant oauth_grant_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: oauth_grant oauth_grant_realm_id_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_realm_id_user_id_fkey FOREIGN KEY (realm_id, user_id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: oauth_grant oauth_grant_session_owner_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_grant
    ADD CONSTRAINT oauth_grant_session_owner_fk FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id) ON DELETE SET NULL (session_id);


--
-- Name: oauth_refresh_token oauth_refresh_token_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT oauth_refresh_token_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: oauth_refresh_token oauth_refresh_token_realm_id_grant_id_client_id_user_id_au_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT oauth_refresh_token_realm_id_grant_id_client_id_user_id_au_fkey FOREIGN KEY (realm_id, grant_id, client_id, user_id, authorization_code_id) REFERENCES iam.oauth_grant(realm_id, id, client_id, user_id, authorization_code_id) ON DELETE CASCADE;


--
-- Name: oauth_refresh_token oauth_refresh_token_realm_id_grant_id_session_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT oauth_refresh_token_realm_id_grant_id_session_id_fkey FOREIGN KEY (realm_id, grant_id, session_id) REFERENCES iam.oauth_grant(realm_id, id, session_id);


--
-- Name: oauth_refresh_token oauth_refresh_token_realm_id_predecessor_id_grant_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT oauth_refresh_token_realm_id_predecessor_id_grant_id_fkey FOREIGN KEY (realm_id, predecessor_id, grant_id) REFERENCES iam.oauth_refresh_token(realm_id, id, grant_id);


--
-- Name: oauth_refresh_token oauth_refresh_token_session_owner_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_refresh_token
    ADD CONSTRAINT oauth_refresh_token_session_owner_fk FOREIGN KEY (realm_id, session_id, user_id) REFERENCES iam.auth_session(realm_id, id, user_id) ON DELETE SET NULL (session_id);


--
-- Name: oauth_resource oauth_resource_realm_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.oauth_resource
    ADD CONSTRAINT oauth_resource_realm_id_fkey FOREIGN KEY (realm_id) REFERENCES iam.auth_realm(id) ON DELETE CASCADE;


--
-- Name: operator_assignment operator_assignment_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.operator_assignment
    ADD CONSTRAINT operator_assignment_user_id_fkey FOREIGN KEY (user_id) REFERENCES iam.platform_user(id) ON DELETE RESTRICT;


--
-- Name: operator_invitation operator_invitation_invited_by_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.operator_invitation
    ADD CONSTRAINT operator_invitation_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES iam.platform_user(id) ON DELETE CASCADE;


--
-- Name: operator_invitation operator_invitation_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.operator_invitation
    ADD CONSTRAINT operator_invitation_user_id_fkey FOREIGN KEY (user_id) REFERENCES iam.platform_user(id) ON DELETE CASCADE;


--
-- Name: organization_member organization_member_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization_member
    ADD CONSTRAINT organization_member_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: platform_user platform_user_realm_id_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.platform_user
    ADD CONSTRAINT platform_user_realm_id_id_fkey FOREIGN KEY (realm_id, id) REFERENCES iam.auth_user(realm_id, id) ON DELETE CASCADE;


--
-- Name: platform_user platform_user_realm_id_kind_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.platform_user
    ADD CONSTRAINT platform_user_realm_id_kind_fkey FOREIGN KEY (realm_id, kind) REFERENCES iam.auth_realm(id, kind) ON DELETE CASCADE;


--
-- Name: project project_organization_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.project
    ADD CONSTRAINT project_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES iam.organization(id);


--
-- Name: resource_management resource_management_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.resource_management
    ADD CONSTRAINT resource_management_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: role role_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role
    ADD CONSTRAINT role_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: role_permission role_permission_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role_permission
    ADD CONSTRAINT role_permission_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: role_permission role_permission_organization_role_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role_permission
    ADD CONSTRAINT role_permission_organization_role_fk FOREIGN KEY (organization_id, role_id) REFERENCES iam.role(organization_id, id) ON DELETE CASCADE;


--
-- Name: service_linked_resource service_linked_resource_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.service_linked_resource
    ADD CONSTRAINT service_linked_resource_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: system_mail system_mail_notice_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.system_mail
    ADD CONSTRAINT system_mail_notice_id_fkey FOREIGN KEY (notice_id) REFERENCES iam.instance_notice(id);


--
-- Name: system_mail system_mail_user_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.system_mail
    ADD CONSTRAINT system_mail_user_id_fkey FOREIGN KEY (user_id) REFERENCES iam.platform_user(id) ON DELETE CASCADE;


--
-- Name: transfer_proposal transfer_proposal_organization_id_fkey; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.transfer_proposal
    ADD CONSTRAINT transfer_proposal_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES iam.organization(id);


--
-- Name: user_role user_role_organization_domain_role_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.user_role
    ADD CONSTRAINT user_role_organization_domain_role_fk FOREIGN KEY (organization_id, domain, role_id) REFERENCES iam.role(organization_id, domain, id) ON DELETE CASCADE;


--
-- Name: user_role user_role_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.user_role
    ADD CONSTRAINT user_role_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: user_role user_role_organization_member_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.user_role
    ADD CONSTRAINT user_role_organization_member_fk FOREIGN KEY (organization_id, user_id) REFERENCES iam.organization_member(organization_id, user_id) ON DELETE CASCADE;


--
-- Name: cdn_configurations cdn_configurations_asset_group_id_asset_groups_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.cdn_configurations
    ADD CONSTRAINT cdn_configurations_asset_group_id_asset_groups_id_fk FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE CASCADE;


--
-- Name: cdn_routing_rules cdn_routing_rules_asset_group_id_asset_groups_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.cdn_routing_rules
    ADD CONSTRAINT cdn_routing_rules_asset_group_id_asset_groups_id_fk FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE CASCADE;


--
-- Name: cdn_routing_rules cdn_routing_rules_cdn_configuration_id_cdn_configurations_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.cdn_routing_rules
    ADD CONSTRAINT cdn_routing_rules_cdn_configuration_id_cdn_configurations_id_fk FOREIGN KEY (cdn_configuration_id) REFERENCES media.cdn_configurations(id) ON DELETE CASCADE;


--
-- Name: external_media external_media_asset_group_id_asset_groups_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.external_media
    ADD CONSTRAINT external_media_asset_group_id_asset_groups_id_fk FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE CASCADE;


--
-- Name: external_media external_media_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.external_media
    ADD CONSTRAINT external_media_file_id_files_id_fk FOREIGN KEY (file_id) REFERENCES media.files(id) ON DELETE CASCADE;


--
-- Name: file_back_refs file_back_refs_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.file_back_refs
    ADD CONSTRAINT file_back_refs_file_id_files_id_fk FOREIGN KEY (file_id) REFERENCES media.files(id) ON DELETE CASCADE;


--
-- Name: file_deletion_states file_deletion_states_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.file_deletion_states
    ADD CONSTRAINT file_deletion_states_file_id_files_id_fk FOREIGN KEY (file_id) REFERENCES media.files(id) ON DELETE CASCADE;


--
-- Name: files files_asset_group_id_asset_groups_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.files
    ADD CONSTRAINT files_asset_group_id_asset_groups_id_fk FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE RESTRICT;


--
-- Name: files files_preview_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.files
    ADD CONSTRAINT files_preview_file_id_files_id_fk FOREIGN KEY (preview_file_id) REFERENCES media.files(id) ON DELETE SET NULL;


--
-- Name: generated_upload generated_upload_asset_group_id_fkey; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.generated_upload
    ADD CONSTRAINT generated_upload_asset_group_id_fkey FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE CASCADE;


--
-- Name: media_sources media_sources_media_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.media_sources
    ADD CONSTRAINT media_sources_media_file_id_files_id_fk FOREIGN KEY (media_file_id) REFERENCES media.files(id) ON DELETE CASCADE;


--
-- Name: media_sources media_sources_source_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.media_sources
    ADD CONSTRAINT media_sources_source_file_id_files_id_fk FOREIGN KEY (source_file_id) REFERENCES media.files(id) ON DELETE RESTRICT;


--
-- Name: s3_objects s3_objects_asset_group_id_asset_groups_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.s3_objects
    ADD CONSTRAINT s3_objects_asset_group_id_asset_groups_id_fk FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE RESTRICT;


--
-- Name: s3_objects s3_objects_bucket_id_buckets_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.s3_objects
    ADD CONSTRAINT s3_objects_bucket_id_buckets_id_fk FOREIGN KEY (bucket_id) REFERENCES media.buckets(id) ON DELETE RESTRICT;


--
-- Name: s3_objects s3_objects_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.s3_objects
    ADD CONSTRAINT s3_objects_file_id_files_id_fk FOREIGN KEY (file_id) REFERENCES media.files(id) ON DELETE CASCADE;


--
-- Name: upload_attempt upload_attempt_asset_group_id_fkey; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.upload_attempt
    ADD CONSTRAINT upload_attempt_asset_group_id_fkey FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE RESTRICT;


--
-- Name: upload_attempt upload_attempt_bucket_id_fkey; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.upload_attempt
    ADD CONSTRAINT upload_attempt_bucket_id_fkey FOREIGN KEY (bucket_id) REFERENCES media.buckets(id) ON DELETE RESTRICT;


--
-- Name: url_upload_item url_upload_item_file_id_fkey; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.url_upload_item
    ADD CONSTRAINT url_upload_item_file_id_fkey FOREIGN KEY (file_id) REFERENCES media.files(id) ON DELETE SET NULL;


--
-- Name: url_upload_item url_upload_item_organization_id_project_id_job_id_fkey; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.url_upload_item
    ADD CONSTRAINT url_upload_item_organization_id_project_id_job_id_fkey FOREIGN KEY (organization_id, project_id, job_id) REFERENCES media.url_upload_job(organization_id, project_id, id) ON DELETE CASCADE;


--
-- Name: notification_deliveries notification_deliveries_occurrence_id_fkey; Type: FK CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_deliveries
    ADD CONSTRAINT notification_deliveries_occurrence_id_fkey FOREIGN KEY (occurrence_id) REFERENCES notifications.notification_occurrences(id) ON DELETE CASCADE;


--
-- Name: notification_deliveries notification_deliveries_recipient_id_fkey; Type: FK CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_deliveries
    ADD CONSTRAINT notification_deliveries_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES notifications.notification_recipients(id) ON DELETE CASCADE;


--
-- Name: notification_delivery_attempts notification_delivery_attempts_delivery_id_fkey; Type: FK CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES notifications.notification_deliveries(id) ON DELETE CASCADE;


--
-- Name: notification_recipients notification_recipients_occurrence_id_fkey; Type: FK CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_recipients
    ADD CONSTRAINT notification_recipients_occurrence_id_fkey FOREIGN KEY (occurrence_id) REFERENCES notifications.notification_occurrences(id) ON DELETE CASCADE;


--
-- Name: notification_template_active_revisions notification_template_active_revisions_revision_id_fkey; Type: FK CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.notification_template_active_revisions
    ADD CONSTRAINT notification_template_active_revisions_revision_id_fkey FOREIGN KEY (revision_id) REFERENCES notifications.notification_template_revisions(id) ON DELETE RESTRICT;


--
-- Name: staff_notification_recipient_events staff_notification_recipient_events_recipient_id_fkey; Type: FK CONSTRAINT; Schema: notifications; Owner: -
--

ALTER TABLE ONLY notifications.staff_notification_recipient_events
    ADD CONSTRAINT staff_notification_recipient_events_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES notifications.staff_notification_recipients(id) ON DELETE CASCADE;


--
-- Name: assignment assignment_version_id_fkey; Type: FK CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.assignment
    ADD CONSTRAINT assignment_version_id_fkey FOREIGN KEY (version_id) REFERENCES operations.profile_version(id);


--
-- Name: instance_notice instance_notice_instance_fkey; Type: FK CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.instance_notice
    ADD CONSTRAINT instance_notice_instance_fkey FOREIGN KEY (instance) REFERENCES operations.setup(instance);


--
-- Name: instance_settings instance_settings_instance_fkey; Type: FK CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.instance_settings
    ADD CONSTRAINT instance_settings_instance_fkey FOREIGN KEY (instance) REFERENCES operations.setup(instance);


--
-- Name: profile_version profile_version_code_fkey; Type: FK CONSTRAINT; Schema: operations; Owner: -
--

ALTER TABLE ONLY operations.profile_version
    ADD CONSTRAINT profile_version_code_fkey FOREIGN KEY (code) REFERENCES operations.profile(code);


--
-- PostgreSQL database dump complete
--


