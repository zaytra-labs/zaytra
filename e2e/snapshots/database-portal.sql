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
-- Name: project; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA project;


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
-- Name: locale_code; Type: TYPE; Schema: project; Owner: -
--

CREATE TYPE project.locale_code AS ENUM (
    'ak',
    'sq',
    'am',
    'ar',
    'hy',
    'as',
    'az',
    'bm',
    'bn',
    'eu',
    'be',
    'bs',
    'br',
    'bg',
    'my',
    'ca',
    'ckb',
    'ce',
    'zh-CN',
    'zh-TW',
    'kw',
    'hr',
    'cs',
    'da',
    'nl',
    'dz',
    'en',
    'eo',
    'et',
    'ee',
    'fo',
    'fil',
    'fi',
    'fr',
    'ff',
    'gl',
    'lg',
    'ka',
    'de',
    'el',
    'gu',
    'ha',
    'he',
    'hi',
    'hu',
    'is',
    'ig',
    'id',
    'ia',
    'ga',
    'it',
    'ja',
    'jv',
    'kl',
    'kn',
    'ks',
    'kk',
    'km',
    'ki',
    'rw',
    'ko',
    'ku',
    'ky',
    'lo',
    'lv',
    'ln',
    'lt',
    'lu',
    'lb',
    'mk',
    'mg',
    'ms',
    'ml',
    'mt',
    'gv',
    'mr',
    'mn',
    'mi',
    'ne',
    'nd',
    'se',
    'no',
    'nb',
    'nn',
    'or',
    'om',
    'os',
    'ps',
    'fa',
    'pl',
    'pt-BR',
    'pt-PT',
    'pa',
    'qu',
    'ro',
    'rm',
    'rn',
    'ru',
    'sg',
    'sa',
    'sc',
    'gd',
    'sr',
    'sn',
    'ii',
    'sd',
    'si',
    'sk',
    'sl',
    'so',
    'es',
    'su',
    'sw',
    'sv',
    'tg',
    'ta',
    'tt',
    'te',
    'th',
    'bo',
    'ti',
    'to',
    'tr',
    'tk',
    'uk',
    'ur',
    'ug',
    'uz',
    'vi',
    'cy',
    'fy',
    'wo',
    'xh',
    'yi',
    'yo',
    'zu'
);


--
-- Name: project_status; Type: TYPE; Schema: project; Owner: -
--

CREATE TYPE project.project_status AS ENUM (
    'active',
    'inactive'
);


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
-- Name: assert_application_auth_configuration_exists(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.assert_application_auth_configuration_exists() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
	target_application_id uuid;
BEGIN
	IF TG_TABLE_NAME = 'application' THEN
		target_application_id := NEW.id;
	ELSIF TG_OP = 'DELETE' THEN
		target_application_id := OLD.application_id;
	ELSE
		target_application_id := NEW.application_id;
	END IF;

	IF EXISTS (
		SELECT 1 FROM "iam"."application" WHERE "id" = target_application_id
	) AND NOT EXISTS (
		SELECT 1
		FROM "iam"."application_auth_configuration"
		WHERE "application_id" = target_application_id
	) THEN
		RAISE EXCEPTION 'application % requires an auth configuration', target_application_id
			USING ERRCODE = '23503';
	END IF;
	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$$;


--
-- Name: prevent_application_auth_resource_update(); Type: FUNCTION; Schema: iam; Owner: -
--

CREATE FUNCTION iam.prevent_application_auth_resource_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF NEW.application_id IS DISTINCT FROM OLD.application_id
		OR NEW.resource IS DISTINCT FROM OLD.resource THEN
		RAISE EXCEPTION 'application auth resource is immutable' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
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
    request_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT audit_comments_message_length CHECK (((length(btrim(message)) >= 1) AND (length(btrim(message)) <= 5000)))
);


--
-- Name: audit_entries; Type: TABLE; Schema: audit; Owner: -
--

CREATE TABLE audit.audit_entries (
    event_id text NOT NULL,
    organization_id text NOT NULL,
    project_id text NOT NULL,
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
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    retention_until timestamp with time zone,
    payload jsonb NOT NULL,
    record_digest character varying(64) NOT NULL,
    CONSTRAINT audit_entries_actor_identity CHECK ((((actor_type = 'USER'::audit.audit_actor_type) AND (actor_id IS NOT NULL)) OR (actor_type <> 'USER'::audit.audit_actor_type))),
    CONSTRAINT audit_entries_event_sequence_positive CHECK ((event_sequence > 0)),
    CONSTRAINT audit_entries_schema_version_positive CHECK ((schema_version > 0)),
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
    entry.occurred_at
   FROM audit.audit_entry_target_list_view entry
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
-- Name: account; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.account (
    id text NOT NULL,
    user_id text NOT NULL,
    account_id text NOT NULL,
    provider_id text NOT NULL,
    access_token text,
    refresh_token text,
    access_token_expires_at timestamp with time zone,
    refresh_token_expires_at timestamp with time zone,
    scope text,
    id_token text,
    password text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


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
-- Name: application_account; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_account (
    id text NOT NULL,
    application_id uuid NOT NULL,
    user_id text NOT NULL,
    account_id text NOT NULL,
    provider_id text NOT NULL,
    access_token text,
    refresh_token text,
    access_token_expires_at timestamp with time zone,
    refresh_token_expires_at timestamp with time zone,
    scope text,
    id_token text,
    password text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: application_auth_admin_audit; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_auth_admin_audit (
    record_id uuid NOT NULL,
    schema_version integer NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    category character varying(64) NOT NULL,
    action character varying(64) NOT NULL,
    outcome character varying(16) NOT NULL,
    reason_category character varying(64) NOT NULL,
    actor_type character varying(32) NOT NULL,
    actor_id text,
    organization_id uuid,
    application_id uuid,
    target_type character varying(64) NOT NULL,
    target_id text,
    request_id character varying(256) NOT NULL,
    safe_diff_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT application_auth_admin_audit_actor_check CHECK (((((actor_type)::text = ANY ((ARRAY['platform_admin'::character varying, 'external_service'::character varying])::text[])) AND (actor_id IS NOT NULL)) OR (((actor_type)::text = 'anonymous'::text) AND (actor_id IS NULL)))),
    CONSTRAINT application_auth_admin_audit_outcome_check CHECK (((outcome)::text = ANY ((ARRAY['success'::character varying, 'failure'::character varying])::text[]))),
    CONSTRAINT application_auth_admin_audit_safe_diff_check CHECK ((jsonb_typeof(safe_diff_json) = 'object'::text)),
    CONSTRAINT application_auth_admin_audit_schema_check CHECK (((schema_version = 1) AND ((category)::text = ANY ((ARRAY['application_auth_admin'::character varying, 'iam_resource_admin'::character varying])::text[]))))
);


--
-- Name: application_auth_configuration; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_auth_configuration (
    application_id uuid NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    realm_enabled boolean DEFAULT false NOT NULL,
    resource text NOT NULL,
    registration_mode character varying(16) DEFAULT 'disabled'::character varying NOT NULL,
    password_sign_up_enabled boolean DEFAULT false CONSTRAINT application_auth_configuratio_password_sign_up_enabled_not_null NOT NULL,
    password_sign_in_enabled boolean DEFAULT false CONSTRAINT application_auth_configuratio_password_sign_in_enabled_not_null NOT NULL,
    password_reset_enabled boolean DEFAULT false NOT NULL,
    email_verification_required boolean DEFAULT true CONSTRAINT application_auth_configurat_email_verification_require_not_null NOT NULL,
    email_otp_sign_in_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_email_otp_sign_in_enabled_not_null NOT NULL,
    email_otp_sign_up_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_email_otp_sign_up_enabled_not_null NOT NULL,
    phone_otp_sign_in_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_phone_otp_sign_in_enabled_not_null NOT NULL,
    phone_otp_sign_up_enabled boolean DEFAULT false CONSTRAINT application_auth_configurati_phone_otp_sign_up_enabled_not_null NOT NULL,
    consent_mode character varying(16) DEFAULT 'explicit'::character varying NOT NULL,
    access_token_ttl_seconds integer DEFAULT 900 CONSTRAINT application_auth_configuratio_access_token_ttl_seconds_not_null NOT NULL,
    id_token_ttl_seconds integer DEFAULT 3600 NOT NULL,
    refresh_token_ttl_seconds integer DEFAULT 2592000 CONSTRAINT application_auth_configurati_refresh_token_ttl_seconds_not_null NOT NULL,
    session_ttl_seconds integer DEFAULT 2592000 NOT NULL,
    secret_key_version integer NOT NULL,
    branding_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    default_locale character varying(35) DEFAULT 'en'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT application_auth_configuration_access_ttl_check CHECK (((access_token_ttl_seconds >= 300) AND (access_token_ttl_seconds <= 1800))),
    CONSTRAINT application_auth_configuration_branding_check CHECK ((jsonb_typeof(branding_json) = 'object'::text)),
    CONSTRAINT application_auth_configuration_consent_mode_check CHECK (((consent_mode)::text = 'explicit'::text)),
    CONSTRAINT application_auth_configuration_id_ttl_check CHECK (((id_token_ttl_seconds >= 300) AND (id_token_ttl_seconds <= 3600))),
    CONSTRAINT application_auth_configuration_otp_flags_check CHECK (((NOT email_otp_sign_up_enabled) OR email_otp_sign_in_enabled)),
    CONSTRAINT application_auth_configuration_phone_otp_flags_check CHECK (((NOT phone_otp_sign_up_enabled) OR phone_otp_sign_in_enabled)),
    CONSTRAINT application_auth_configuration_refresh_ttl_check CHECK (((refresh_token_ttl_seconds >= 86400) AND (refresh_token_ttl_seconds <= 2592000))),
    CONSTRAINT application_auth_configuration_registration_mode_check CHECK (((registration_mode)::text = ANY ((ARRAY['open'::character varying, 'disabled'::character varying])::text[]))),
    CONSTRAINT application_auth_configuration_resource_check CHECK ((resource = ('urn:zaytra:application:'::text || (application_id)::text))),
    CONSTRAINT application_auth_configuration_revision_check CHECK ((revision > 0)),
    CONSTRAINT application_auth_configuration_secret_version_check CHECK ((secret_key_version > 0)),
    CONSTRAINT application_auth_configuration_session_ttl_check CHECK (((session_ttl_seconds >= 86400) AND (session_ttl_seconds <= 2592000)))
);


--
-- Name: application_auth_delivery_profile; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_auth_delivery_profile (
    application_id uuid NOT NULL,
    transport_profile character varying(128) NOT NULL,
    sender_identity character varying(320) NOT NULL,
    email_verification_template_id character varying(128) CONSTRAINT application_auth_delivery_p_email_verification_templat_not_null NOT NULL,
    password_reset_template_id character varying(128) CONSTRAINT application_auth_delivery_p_password_reset_template_id_not_null NOT NULL,
    email_otp_sign_in_template_id character varying(128) CONSTRAINT application_auth_delivery_p_email_otp_sign_in_template_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text NOT NULL,
    CONSTRAINT application_auth_delivery_templates_distinct_check CHECK ((((email_verification_template_id)::text <> (password_reset_template_id)::text) AND ((email_verification_template_id)::text <> (email_otp_sign_in_template_id)::text) AND ((password_reset_template_id)::text <> (email_otp_sign_in_template_id)::text)))
);


--
-- Name: application_auth_origin; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_auth_origin (
    id uuid DEFAULT uuidv7() NOT NULL,
    application_id uuid NOT NULL,
    origin text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT application_auth_origin_normalized_check CHECK (((origin ~ '^https://[^/?#@]+$'::text) OR (origin ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?$'::text)))
);


--
-- Name: application_auth_provider; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_auth_provider (
    id uuid DEFAULT uuidv7() NOT NULL,
    application_id uuid NOT NULL,
    provider character varying(64) NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    encrypted_client_id text NOT NULL,
    encrypted_client_secret text NOT NULL,
    secret_key_version integer NOT NULL,
    scopes_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text NOT NULL,
    CONSTRAINT application_auth_provider_ciphertext_check CHECK (((encrypted_client_id ~~ 'iam-auth-keyring.v1.%'::text) AND (encrypted_client_secret ~~ 'iam-auth-keyring.v1.%'::text))),
    CONSTRAINT application_auth_provider_name_check CHECK (((provider)::text ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'::text)),
    CONSTRAINT application_auth_provider_scopes_check CHECK ((jsonb_typeof(scopes_json) = 'array'::text)),
    CONSTRAINT application_auth_provider_secret_version_check CHECK (((secret_key_version > 0) AND (split_part(encrypted_client_id, '.'::text, 3) = (secret_key_version)::text) AND (split_part(encrypted_client_secret, '.'::text, 3) = (secret_key_version)::text)))
);


--
-- Name: application_authorization_context; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_authorization_context (
    id text NOT NULL,
    application_id uuid NOT NULL,
    client_id text NOT NULL,
    redirect_uri_hash text NOT NULL,
    post_login_return_path_hash text CONSTRAINT application_authorization_c_post_login_return_path_has_not_null NOT NULL,
    state text NOT NULL,
    nonce text NOT NULL,
    code_challenge text NOT NULL,
    code_challenge_method character varying(8) DEFAULT 'S256'::character varying CONSTRAINT application_authorization_contex_code_challenge_method_not_null NOT NULL,
    scopes text[] NOT NULL,
    resource text NOT NULL,
    current_step character varying(16) DEFAULT 'login'::character varying NOT NULL,
    session_id text,
    expires_at timestamp with time zone DEFAULT (now() + '00:10:00'::interval) NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    channel character varying(16) DEFAULT 'hosted'::character varying NOT NULL,
    failed_attempts smallint DEFAULT 0 NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT application_authorization_context_channel_check CHECK (((channel)::text = ANY ((ARRAY['hosted'::character varying, 'headless'::character varying])::text[]))),
    CONSTRAINT application_authorization_context_failed_attempts_check CHECK ((failed_attempts >= 0)),
    CONSTRAINT application_authorization_context_pkce_check CHECK (((code_challenge_method)::text = 'S256'::text)),
    CONSTRAINT application_authorization_context_scopes_check CHECK ((cardinality(scopes) > 0)),
    CONSTRAINT application_authorization_context_started_at_check CHECK ((started_at <= created_at)),
    CONSTRAINT application_authorization_context_step_check CHECK (((current_step)::text = ANY ((ARRAY['login'::character varying, 'consent'::character varying])::text[]))),
    CONSTRAINT application_authorization_context_ttl_check CHECK ((expires_at = (created_at + '00:10:00'::interval)))
);


--
-- Name: application_headless_account_ticket; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_headless_account_ticket (
    id text NOT NULL,
    application_id uuid NOT NULL,
    session_id text NOT NULL,
    user_id text NOT NULL,
    client_id text NOT NULL,
    kind character varying(16) NOT NULL,
    provider character varying(64) NOT NULL,
    return_uri text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT application_headless_account_ticket_kind_check CHECK (((kind)::text = ANY ((ARRAY['launch'::character varying, 'return'::character varying])::text[]))),
    CONSTRAINT application_headless_account_ticket_return_uri_check CHECK (((char_length(return_uri) >= 1) AND (char_length(return_uri) <= 2048)))
);


--
-- Name: application_headless_social_ticket; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_headless_social_ticket (
    id text NOT NULL,
    application_id uuid NOT NULL,
    context_id text NOT NULL,
    kind character varying(16) NOT NULL,
    provider character varying(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT application_headless_social_ticket_kind_check CHECK (((kind)::text = ANY ((ARRAY['launch'::character varying, 'error'::character varying])::text[])))
);


--
-- Name: application_jwks; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_jwks (
    id text NOT NULL,
    application_id uuid NOT NULL,
    public_key text NOT NULL,
    private_key text NOT NULL,
    private_key_key_version integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT application_jwks_private_key_ciphertext_check CHECK (((private_key ~~ 'iam-auth-keyring.v1.%'::text) AND (split_part(private_key, '.'::text, 3) = (private_key_key_version)::text))),
    CONSTRAINT application_jwks_private_key_version_check CHECK ((private_key_key_version > 0))
);


--
-- Name: application_oauth_access_token; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_oauth_access_token (
    id text NOT NULL,
    application_id uuid NOT NULL,
    token text,
    client_id text NOT NULL,
    session_id text,
    user_id text,
    reference_id text,
    refresh_id text,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    scopes text[] NOT NULL
);


--
-- Name: application_oauth_client; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_oauth_client (
    id text NOT NULL,
    application_id uuid NOT NULL,
    client_id text NOT NULL,
    client_secret text,
    disabled boolean DEFAULT false NOT NULL,
    skip_consent boolean DEFAULT false NOT NULL,
    enable_end_session boolean DEFAULT true NOT NULL,
    subject_type text,
    scopes text[],
    user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    name text,
    uri text,
    icon text,
    contacts text[],
    tos text,
    policy text,
    software_id text,
    software_version text,
    software_statement text,
    redirect_uris text[] NOT NULL,
    post_logout_redirect_uris text[],
    token_endpoint_auth_method text NOT NULL,
    grant_types text[] DEFAULT ARRAY['authorization_code'::text, 'refresh_token'::text] NOT NULL,
    response_types text[] DEFAULT ARRAY['code'::text] NOT NULL,
    public boolean NOT NULL,
    type text,
    require_pkce boolean DEFAULT true NOT NULL,
    reference_id text,
    metadata jsonb,
    resource_audience text NOT NULL,
    protocol_policy_version integer DEFAULT 1 NOT NULL,
    environment character varying(16) NOT NULL,
    created_by text NOT NULL,
    updated_by text NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    deleted_at timestamp with time zone,
    previous_client_secret text,
    previous_client_secret_expires_at timestamp with time zone,
    headless_enabled boolean DEFAULT false NOT NULL,
    CONSTRAINT application_oauth_client_auth_method_check CHECK ((token_endpoint_auth_method = ANY (ARRAY['none'::text, 'client_secret_basic'::text, 'client_secret_post'::text]))),
    CONSTRAINT application_oauth_client_environment_check CHECK (((environment)::text = ANY ((ARRAY['development'::character varying, 'production'::character varying])::text[]))),
    CONSTRAINT application_oauth_client_headless_check CHECK (((NOT headless_enabled) OR ((NOT public) AND skip_consent))),
    CONSTRAINT application_oauth_client_previous_secret_check CHECK ((((previous_client_secret IS NULL) = (previous_client_secret_expires_at IS NULL)) AND ((previous_client_secret IS NULL) OR (NOT public)))),
    CONSTRAINT application_oauth_client_protocol_policy_check CHECK (((protocol_policy_version = 1) AND (grant_types = ARRAY['authorization_code'::text, 'refresh_token'::text]) AND (response_types = ARRAY['code'::text]) AND require_pkce)),
    CONSTRAINT application_oauth_client_revision_check CHECK ((revision > 0)),
    CONSTRAINT application_oauth_client_secret_policy_check CHECK (((public AND (client_secret IS NULL) AND (token_endpoint_auth_method = 'none'::text)) OR ((NOT public) AND (client_secret IS NOT NULL) AND (token_endpoint_auth_method = ANY (ARRAY['client_secret_basic'::text, 'client_secret_post'::text])))))
);


--
-- Name: application_oauth_consent; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_oauth_consent (
    id text NOT NULL,
    application_id uuid NOT NULL,
    client_id text NOT NULL,
    user_id text,
    reference_id text,
    scopes text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: application_oauth_refresh_token; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_oauth_refresh_token (
    id text NOT NULL,
    application_id uuid NOT NULL,
    token text NOT NULL,
    client_id text NOT NULL,
    session_id text,
    user_id text NOT NULL,
    reference_id text,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked timestamp with time zone,
    auth_time timestamp with time zone,
    scopes text[] NOT NULL
);


--
-- Name: application_registration_confirmation; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_registration_confirmation (
    id uuid DEFAULT uuidv7() NOT NULL,
    application_id uuid NOT NULL,
    application_user_id text CONSTRAINT application_registration_confirmat_application_user_id_not_null NOT NULL,
    organization_id uuid NOT NULL,
    policy_revision integer NOT NULL,
    completed_at timestamp with time zone NOT NULL
);


--
-- Name: application_session; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_session (
    id text NOT NULL,
    application_id uuid NOT NULL,
    user_id text NOT NULL,
    token text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: application_user; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_user (
    id text NOT NULL,
    application_id uuid NOT NULL,
    global_user_id text,
    name text NOT NULL,
    first_name text,
    last_name text,
    email text NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    phone_number character varying(32),
    phone_number_verified boolean DEFAULT false NOT NULL,
    synthetic_email boolean DEFAULT false NOT NULL,
    image text,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT application_user_phone_e164_check CHECK (((phone_number IS NULL) OR ((phone_number)::text ~ '^[+][1-9][0-9]{6,14}$'::text))),
    CONSTRAINT application_user_phone_verified_check CHECK (((NOT phone_number_verified) OR (phone_number IS NOT NULL)))
);


--
-- Name: application_verification; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.application_verification (
    id text NOT NULL,
    application_id uuid NOT NULL,
    identifier text NOT NULL,
    value text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: casbin_rule; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.casbin_rule (
    id integer NOT NULL,
    ptype character varying(10) NOT NULL,
    v0 character varying(256),
    v1 character varying(256),
    v2 character varying(256),
    v3 character varying(256),
    v4 character varying(256),
    v5 character varying(256),
    organization_id uuid NOT NULL,
    CONSTRAINT casbin_rule_organization_scope_check CHECK (((((ptype)::text = 'p'::text) AND (v4 IS NOT NULL) AND ((v4)::text = (organization_id)::text)) OR (((ptype)::text = 'g'::text) AND (v3 IS NOT NULL) AND ((v3)::text = (organization_id)::text)))),
    CONSTRAINT casbin_rule_ptype_check CHECK (((ptype)::text = ANY ((ARRAY['p'::character varying, 'g'::character varying])::text[])))
);


--
-- Name: casbin_rule_id_seq; Type: SEQUENCE; Schema: iam; Owner: -
--

CREATE SEQUENCE iam.casbin_rule_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: casbin_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: iam; Owner: -
--

ALTER SEQUENCE iam.casbin_rule_id_seq OWNED BY iam.casbin_rule.id;


--
-- Name: jwks; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.jwks (
    id text NOT NULL,
    public_key text NOT NULL,
    private_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone
);


--
-- Name: organization; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.organization (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(128) NOT NULL,
    display_name character varying(256) NOT NULL,
    logo_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone
);


--
-- Name: organization_member; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.organization_member (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    user_id character varying(128) NOT NULL,
    is_owner boolean DEFAULT false NOT NULL,
    invited_by character varying(128),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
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
-- Name: registered_resource; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.registered_resource (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    service character varying(64) NOT NULL,
    name character varying(128) NOT NULL,
    display_name character varying(256),
    actions text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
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
-- Name: role_hierarchy; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.role_hierarchy (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    parent_role_id uuid NOT NULL,
    child_role_id uuid NOT NULL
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
-- Name: session; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.session (
    id text NOT NULL,
    user_id text NOT NULL,
    token text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam."user" (
    id text NOT NULL,
    name text NOT NULL,
    first_name text,
    last_name text,
    email text NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    image text,
    locale character varying(10),
    admin boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_role; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.user_role (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    user_id character varying(128) NOT NULL,
    role_id uuid NOT NULL,
    domain character varying(256) NOT NULL,
    granted_by character varying(128),
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: verification; Type: TABLE; Schema: iam; Owner: -
--

CREATE TABLE iam.verification (
    id text NOT NULL,
    identifier text NOT NULL,
    value text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: asset_groups; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.asset_groups (
    id uuid NOT NULL,
    owner_type character varying(50) NOT NULL,
    owner_id character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: bucket_rotation_log; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.bucket_rotation_log (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    old_bucket_id uuid,
    new_bucket_id uuid,
    reason character varying(64) NOT NULL,
    details jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: buckets; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.buckets (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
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
    entity_type character varying(64) NOT NULL,
    entity_id character varying(255) NOT NULL,
    role character varying(32) NOT NULL,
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
    CONSTRAINT chk_fds_active_has_no_deletion_fields CHECK ((((deletion_state)::text <> 'ACTIVE'::text) OR ((deleting_started_at IS NULL) AND (deletion_error_code IS NULL) AND (failed_at IS NULL) AND (last_deletion_error IS NULL)))),
    CONSTRAINT chk_fds_deleting_has_no_errors CHECK ((((deletion_state)::text <> 'DELETING'::text) OR ((deletion_error_code IS NULL) AND (failed_at IS NULL) AND (last_deletion_error IS NULL)))),
    CONSTRAINT chk_fds_deleting_has_started_at CHECK ((((deletion_state)::text <> 'DELETING'::text) OR (deleting_started_at IS NOT NULL))),
    CONSTRAINT chk_fds_deletion_error_code_valid CHECK (((deletion_error_code IS NULL) OR ((deletion_error_code)::text = ANY ((ARRAY['RETRYABLE'::character varying, 'FATAL'::character varying])::text[])))),
    CONSTRAINT chk_fds_deletion_state_valid CHECK (((deletion_state)::text = ANY ((ARRAY['ACTIVE'::character varying, 'SOFT_DELETED'::character varying, 'DELETING'::character varying])::text[]))),
    CONSTRAINT chk_fds_error_fields_paired CHECK (((deletion_error_code IS NULL) = (failed_at IS NULL)))
);


--
-- Name: files; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.files (
    id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    provider character varying(32) NOT NULL,
    url text NOT NULL,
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
    is_processed boolean DEFAULT false NOT NULL,
    meta jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone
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
-- Name: s3_objects; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.s3_objects (
    file_id uuid NOT NULL,
    asset_group_id uuid NOT NULL,
    bucket_id uuid NOT NULL,
    object_key character varying(1024) NOT NULL,
    etag character varying(64),
    storage_class character varying(32) DEFAULT 'STANDARD'::character varying NOT NULL
);


--
-- Name: upload_sessions; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.upload_sessions (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    bucket_id uuid NOT NULL,
    object_key character varying(1024) NOT NULL,
    original_name character varying(255),
    mime_type character varying(127),
    total_size_bytes bigint NOT NULL,
    uploaded_bytes bigint DEFAULT 0 NOT NULL,
    multipart_upload_id character varying(255),
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: url_upload_item; Type: TABLE; Schema: media; Owner: -
--

CREATE TABLE media.url_upload_item (
    job_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    "position" integer NOT NULL,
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
    admitted boolean DEFAULT false NOT NULL,
    activity_revision integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'QUEUED'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT url_upload_job_status_check CHECK ((status = ANY (ARRAY['QUEUED'::text, 'RUNNING'::text, 'COMPLETED'::text])))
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
-- Name: locale; Type: TABLE; Schema: project; Owner: -
--

CREATE TABLE project.locale (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    code project.locale_code NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: pgmigrations; Type: TABLE; Schema: project; Owner: -
--

CREATE TABLE project.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: project; Owner: -
--

CREATE SEQUENCE project.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: project; Owner: -
--

ALTER SEQUENCE project.pgmigrations_id_seq OWNED BY project.pgmigrations.id;


--
-- Name: project; Type: TABLE; Schema: project; Owner: -
--

CREATE TABLE project.project (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    external_system character varying(64),
    external_id character varying(255),
    name character varying(63) NOT NULL,
    display_name character varying(255) NOT NULL,
    status project.project_status DEFAULT 'active'::project.project_status NOT NULL,
    timezone character varying(64) DEFAULT 'UTC'::character varying NOT NULL,
    email character varying(255),
    default_locale project.locale_code NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT project_display_name_not_blank_check CHECK ((btrim((display_name)::text) <> ''::text)),
    CONSTRAINT project_email_not_blank_check CHECK (((email IS NULL) OR (btrim((email)::text) <> ''::text))),
    CONSTRAINT project_external_identity_pair_check CHECK (((external_system IS NULL) = (external_id IS NULL))),
    CONSTRAINT project_name_format_check CHECK (((name)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)),
    CONSTRAINT project_timezone_not_blank_check CHECK ((btrim((timezone)::text) <> ''::text))
);


--
-- Name: project_address; Type: TABLE; Schema: project; Owner: -
--

CREATE TABLE project.project_address (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    company_name character varying(255),
    country_code character varying(2) NOT NULL,
    address_line_1 character varying(255),
    address_line_2 character varying(255),
    city character varying(128),
    administrative_area character varying(128),
    postal_code character varying(32),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_address_administrative_area_not_blank_check CHECK (((administrative_area IS NULL) OR (btrim((administrative_area)::text) <> ''::text))),
    CONSTRAINT project_address_city_not_blank_check CHECK (((city IS NULL) OR (btrim((city)::text) <> ''::text))),
    CONSTRAINT project_address_company_name_not_blank_check CHECK (((company_name IS NULL) OR (btrim((company_name)::text) <> ''::text))),
    CONSTRAINT project_address_country_code_format_check CHECK (((country_code)::text ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT project_address_line_1_not_blank_check CHECK (((address_line_1 IS NULL) OR (btrim((address_line_1)::text) <> ''::text))),
    CONSTRAINT project_address_line_2_not_blank_check CHECK (((address_line_2 IS NULL) OR (btrim((address_line_2)::text) <> ''::text))),
    CONSTRAINT project_address_postal_code_not_blank_check CHECK (((postal_code IS NULL) OR (btrim((postal_code)::text) <> ''::text)))
);


--
-- Name: project_brand; Type: TABLE; Schema: project; Owner: -
--

CREATE TABLE project.project_brand (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    default_logo_media_id uuid,
    square_logo_media_id uuid,
    cover_image_media_id uuid,
    primary_color character varying(7) DEFAULT '#1677FF'::character varying NOT NULL,
    secondary_color character varying(7) DEFAULT '#101112'::character varying NOT NULL,
    slogan character varying(255),
    short_description character varying(500),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_brand_primary_color_check CHECK (((primary_color)::text ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT project_brand_secondary_color_check CHECK (((secondary_color)::text ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT project_brand_short_description_not_blank_check CHECK (((short_description IS NULL) OR (btrim((short_description)::text) <> ''::text))),
    CONSTRAINT project_brand_slogan_not_blank_check CHECK (((slogan IS NULL) OR (btrim((slogan)::text) <> ''::text)))
);


--
-- Name: project_brand_social_link; Type: TABLE; Schema: project; Owner: -
--

CREATE TABLE project.project_brand_social_link (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    brand_id uuid NOT NULL,
    platform character varying(32) NOT NULL,
    url text NOT NULL,
    "position" smallint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_brand_social_link_platform_format_check CHECK (((platform)::text ~ '^[a-z][a-z0-9_-]{0,31}$'::text)),
    CONSTRAINT project_brand_social_link_position_check CHECK (("position" >= 0)),
    CONSTRAINT project_brand_social_link_url_check CHECK ((url ~* '^https?://[^[:space:]]+$'::text))
);


--
-- Name: project_phone; Type: TABLE; Schema: project; Owner: -
--

CREATE TABLE project.project_phone (
    id uuid DEFAULT uuidv7() NOT NULL,
    project_id uuid NOT NULL,
    phone_number character varying(16) NOT NULL,
    "position" smallint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_phone_number_e164_check CHECK (((phone_number)::text ~ '^[+][1-9][0-9]{1,14}$'::text)),
    CONSTRAINT project_phone_position_check CHECK (("position" >= 0))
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
    organization_id text NOT NULL,
    correlation_id text,
    dbos_workflow_id text,
    dbos_step_name text,
    status text DEFAULT 'failed'::text NOT NULL,
    failed_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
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
    organization_id text NOT NULL,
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
    CONSTRAINT domain_events_actor_type_chk CHECK ((actor_type = ANY (ARRAY['user'::text, 'service'::text, 'system'::text]))),
    CONSTRAINT domain_events_event_sequence_chk CHECK ((event_sequence > 0)),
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
    organization_id text NOT NULL,
    succeeded_event_ids text[] NOT NULL,
    failed_event_ids text[] NOT NULL,
    attempts integer NOT NULL,
    error jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT event_delivery_outcomes_attempts_chk CHECK ((attempts > 0))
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
-- Name: tag_changes id; Type: DEFAULT; Schema: cache; Owner: -
--

ALTER TABLE ONLY cache.tag_changes ALTER COLUMN id SET DEFAULT nextval('cache.tag_changes_id_seq'::regclass);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: events; Owner: -
--

ALTER TABLE ONLY events.pgmigrations ALTER COLUMN id SET DEFAULT nextval('events.pgmigrations_id_seq'::regclass);


--
-- Name: casbin_rule id; Type: DEFAULT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.casbin_rule ALTER COLUMN id SET DEFAULT nextval('iam.casbin_rule_id_seq'::regclass);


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
-- Name: pgmigrations id; Type: DEFAULT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.pgmigrations ALTER COLUMN id SET DEFAULT nextval('project.pgmigrations_id_seq'::regclass);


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
-- Name: audit_comments audit_comments_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_comments
    ADD CONSTRAINT audit_comments_pkey PRIMARY KEY (id);


--
-- Name: audit_comments audit_comments_request_unique; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_comments
    ADD CONSTRAINT audit_comments_request_unique UNIQUE (organization_id, project_id, request_id);


--
-- Name: audit_entries audit_entries_event_organization_unique; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_entries
    ADD CONSTRAINT audit_entries_event_organization_unique UNIQUE (event_id, organization_id);


--
-- Name: audit_entries audit_entries_pkey; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_entries
    ADD CONSTRAINT audit_entries_pkey PRIMARY KEY (event_id);


--
-- Name: audit_entries audit_entries_subject_sequence_unique; Type: CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_entries
    ADD CONSTRAINT audit_entries_subject_sequence_unique UNIQUE (organization_id, subject_type, subject_id, event_sequence);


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
-- Name: account account_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.account
    ADD CONSTRAINT account_pkey PRIMARY KEY (id);


--
-- Name: application_account application_account_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_account
    ADD CONSTRAINT application_account_pkey PRIMARY KEY (id);


--
-- Name: application_auth_admin_audit application_auth_admin_audit_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_admin_audit
    ADD CONSTRAINT application_auth_admin_audit_pkey PRIMARY KEY (record_id);


--
-- Name: application_auth_configuration application_auth_configuration_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_configuration
    ADD CONSTRAINT application_auth_configuration_pkey PRIMARY KEY (application_id);


--
-- Name: application_auth_delivery_profile application_auth_delivery_profile_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_delivery_profile
    ADD CONSTRAINT application_auth_delivery_profile_pkey PRIMARY KEY (application_id);


--
-- Name: application_auth_origin application_auth_origin_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_origin
    ADD CONSTRAINT application_auth_origin_pkey PRIMARY KEY (id);


--
-- Name: application_auth_provider application_auth_provider_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_provider
    ADD CONSTRAINT application_auth_provider_pkey PRIMARY KEY (id);


--
-- Name: application_authorization_context application_authorization_context_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_authorization_context
    ADD CONSTRAINT application_authorization_context_pkey PRIMARY KEY (id);


--
-- Name: application_headless_account_ticket application_headless_account_ticket_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_headless_account_ticket
    ADD CONSTRAINT application_headless_account_ticket_pkey PRIMARY KEY (id);


--
-- Name: application_headless_social_ticket application_headless_social_ticket_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_headless_social_ticket
    ADD CONSTRAINT application_headless_social_ticket_pkey PRIMARY KEY (id);


--
-- Name: application_jwks application_jwks_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_jwks
    ADD CONSTRAINT application_jwks_pkey PRIMARY KEY (id);


--
-- Name: application_oauth_access_token application_oauth_access_token_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_pkey PRIMARY KEY (id);


--
-- Name: application_oauth_client application_oauth_client_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_client
    ADD CONSTRAINT application_oauth_client_pkey PRIMARY KEY (id);


--
-- Name: application_oauth_consent application_oauth_consent_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_consent
    ADD CONSTRAINT application_oauth_consent_pkey PRIMARY KEY (id);


--
-- Name: application_oauth_refresh_token application_oauth_refresh_token_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_pkey PRIMARY KEY (id);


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
-- Name: application_session application_session_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_session
    ADD CONSTRAINT application_session_pkey PRIMARY KEY (id);


--
-- Name: application_user application_user_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_pkey PRIMARY KEY (id);


--
-- Name: application_verification application_verification_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_verification
    ADD CONSTRAINT application_verification_pkey PRIMARY KEY (id);


--
-- Name: casbin_rule casbin_rule_identity_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.casbin_rule
    ADD CONSTRAINT casbin_rule_identity_unique UNIQUE NULLS NOT DISTINCT (ptype, v0, v1, v2, v3, v4, v5);


--
-- Name: casbin_rule casbin_rule_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.casbin_rule
    ADD CONSTRAINT casbin_rule_pkey PRIMARY KEY (id);


--
-- Name: jwks jwks_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.jwks
    ADD CONSTRAINT jwks_pkey PRIMARY KEY (id);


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
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: registered_resource registered_resource_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.registered_resource
    ADD CONSTRAINT registered_resource_pkey PRIMARY KEY (id);


--
-- Name: resource_management resource_management_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.resource_management
    ADD CONSTRAINT resource_management_pkey PRIMARY KEY (id);


--
-- Name: role_hierarchy role_hierarchy_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role_hierarchy
    ADD CONSTRAINT role_hierarchy_pkey PRIMARY KEY (id);


--
-- Name: role role_organization_id_id_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role
    ADD CONSTRAINT role_organization_id_id_unique UNIQUE (organization_id, id);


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
-- Name: session session_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.session
    ADD CONSTRAINT session_pkey PRIMARY KEY (id);


--
-- Name: session session_token_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.session
    ADD CONSTRAINT session_token_unique UNIQUE (token);


--
-- Name: user user_email_unique; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam."user"
    ADD CONSTRAINT user_email_unique UNIQUE (email);


--
-- Name: user user_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam."user"
    ADD CONSTRAINT user_pkey PRIMARY KEY (id);


--
-- Name: user_role user_role_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.user_role
    ADD CONSTRAINT user_role_pkey PRIMARY KEY (id);


--
-- Name: verification verification_pkey; Type: CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.verification
    ADD CONSTRAINT verification_pkey PRIMARY KEY (id);


--
-- Name: asset_groups asset_groups_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.asset_groups
    ADD CONSTRAINT asset_groups_pkey PRIMARY KEY (id);


--
-- Name: bucket_rotation_log bucket_rotation_log_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.bucket_rotation_log
    ADD CONSTRAINT bucket_rotation_log_pkey PRIMARY KEY (id);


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
-- Name: external_media external_media_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.external_media
    ADD CONSTRAINT external_media_pkey PRIMARY KEY (file_id);


--
-- Name: file_back_refs file_back_refs_file_id_service_entity_type_entity_id_role_pk; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.file_back_refs
    ADD CONSTRAINT file_back_refs_file_id_service_entity_type_entity_id_role_pk PRIMARY KEY (file_id, service, entity_type, entity_id, role);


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
-- Name: s3_objects s3_objects_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.s3_objects
    ADD CONSTRAINT s3_objects_pkey PRIMARY KEY (file_id);


--
-- Name: upload_sessions upload_sessions_pkey; Type: CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.upload_sessions
    ADD CONSTRAINT upload_sessions_pkey PRIMARY KEY (id);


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
-- Name: locale locale_pkey; Type: CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.locale
    ADD CONSTRAINT locale_pkey PRIMARY KEY (id);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: project_address project_address_pkey; Type: CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.project_address
    ADD CONSTRAINT project_address_pkey PRIMARY KEY (id);


--
-- Name: project_brand project_brand_pkey; Type: CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.project_brand
    ADD CONSTRAINT project_brand_pkey PRIMARY KEY (id);


--
-- Name: project_brand_social_link project_brand_social_link_pkey; Type: CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.project_brand_social_link
    ADD CONSTRAINT project_brand_social_link_pkey PRIMARY KEY (id);


--
-- Name: project_phone project_phone_pkey; Type: CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.project_phone
    ADD CONSTRAINT project_phone_pkey PRIMARY KEY (id);


--
-- Name: project project_pkey; Type: CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.project
    ADD CONSTRAINT project_pkey PRIMARY KEY (id);


--
-- Name: dead_letter_queue dead_letter_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dead_letter_queue
    ADD CONSTRAINT dead_letter_queue_pkey PRIMARY KEY (id);


--
-- Name: dead_letter_queue dlq_event_handler_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dead_letter_queue
    ADD CONSTRAINT dlq_event_handler_unique UNIQUE (event_id, handler_service, handler_action);


--
-- Name: domain_events domain_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_events
    ADD CONSTRAINT domain_events_pkey PRIMARY KEY (event_id);


--
-- Name: domain_events domain_events_subject_sequence_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_events
    ADD CONSTRAINT domain_events_subject_sequence_unique UNIQUE (organization_id, subject_type, subject_id, event_sequence);


--
-- Name: event_delivery_outcomes event_delivery_outcomes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_delivery_outcomes
    ADD CONSTRAINT event_delivery_outcomes_pkey PRIMARY KEY (workflow_id);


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

CREATE INDEX audit_entries_actor_timeline_idx ON audit.audit_entries USING btree (organization_id, actor_type, actor_id, occurred_at DESC);


--
-- Name: audit_entries_aggregate_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_entries_aggregate_timeline_idx ON audit.audit_entries USING btree (organization_id, aggregate_type, aggregate_id, event_sequence DESC);


--
-- Name: audit_entries_project_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_entries_project_timeline_idx ON audit.audit_entries USING btree (organization_id, project_id, occurred_at DESC, event_id);


--
-- Name: audit_targets_timeline_idx; Type: INDEX; Schema: audit; Owner: -
--

CREATE INDEX audit_targets_timeline_idx ON audit.audit_targets USING btree (organization_id, target_type, target_id, event_id);


--
-- Name: tag_changes_created; Type: INDEX; Schema: cache; Owner: -
--

CREATE INDEX tag_changes_created ON cache.tag_changes USING btree (created_at);


--
-- Name: tag_changes_xid; Type: INDEX; Schema: cache; Owner: -
--

CREATE INDEX tag_changes_xid ON cache.tag_changes USING btree (xid);


--
-- Name: idx_account_provider; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_account_provider ON iam.account USING btree (provider_id, account_id);


--
-- Name: idx_account_user_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_account_user_id ON iam.account USING btree (user_id);


--
-- Name: idx_application_account_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_account_application_id ON iam.application_account USING btree (application_id, id);


--
-- Name: idx_application_account_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_account_application_user ON iam.application_account USING btree (application_id, user_id);


--
-- Name: idx_application_account_provider; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_account_provider ON iam.application_account USING btree (application_id, provider_id, account_id);


--
-- Name: idx_application_auth_admin_audit_application_occurred; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_admin_audit_application_occurred ON iam.application_auth_admin_audit USING btree (application_id, occurred_at);


--
-- Name: idx_application_auth_admin_audit_org_occurred; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_admin_audit_org_occurred ON iam.application_auth_admin_audit USING btree (organization_id, occurred_at);


--
-- Name: idx_application_auth_admin_audit_request; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_admin_audit_request ON iam.application_auth_admin_audit USING btree (request_id);


--
-- Name: idx_application_auth_configuration_active; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_configuration_active ON iam.application_auth_configuration USING btree (realm_enabled, application_id);


--
-- Name: idx_application_auth_configuration_application_resource; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_configuration_application_resource ON iam.application_auth_configuration USING btree (application_id, resource);


--
-- Name: idx_application_auth_configuration_resource; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_configuration_resource ON iam.application_auth_configuration USING btree (resource);


--
-- Name: idx_application_auth_origin_application; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_origin_application ON iam.application_auth_origin USING btree (application_id);


--
-- Name: idx_application_auth_origin_application_origin; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_origin_application_origin ON iam.application_auth_origin USING btree (application_id, origin);


--
-- Name: idx_application_auth_provider_application_enabled; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_auth_provider_application_enabled ON iam.application_auth_provider USING btree (application_id, enabled);


--
-- Name: idx_application_auth_provider_application_provider; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_auth_provider_application_provider ON iam.application_auth_provider USING btree (application_id, provider);


--
-- Name: idx_application_authorization_context_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_authorization_context_application_client ON iam.application_authorization_context USING btree (application_id, client_id);


--
-- Name: idx_application_authorization_context_cleanup; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_authorization_context_cleanup ON iam.application_authorization_context USING btree (expires_at, consumed_at);


--
-- Name: idx_application_headless_account_ticket_cleanup; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_account_ticket_cleanup ON iam.application_headless_account_ticket USING btree (expires_at, consumed_at);


--
-- Name: idx_application_headless_account_ticket_session; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_account_ticket_session ON iam.application_headless_account_ticket USING btree (application_id, session_id);


--
-- Name: idx_application_headless_social_ticket_cleanup; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_social_ticket_cleanup ON iam.application_headless_social_ticket USING btree (expires_at, consumed_at);


--
-- Name: idx_application_headless_social_ticket_context; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_headless_social_ticket_context ON iam.application_headless_social_ticket USING btree (context_id);


--
-- Name: idx_application_jwks_application_created; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_jwks_application_created ON iam.application_jwks USING btree (application_id, created_at);


--
-- Name: idx_application_jwks_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_jwks_application_id ON iam.application_jwks USING btree (application_id, id);


--
-- Name: idx_application_oauth_access_token_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_application_client ON iam.application_oauth_access_token USING btree (application_id, client_id);


--
-- Name: idx_application_oauth_access_token_application_refresh; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_application_refresh ON iam.application_oauth_access_token USING btree (application_id, refresh_id);


--
-- Name: idx_application_oauth_access_token_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_application_user ON iam.application_oauth_access_token USING btree (application_id, user_id);


--
-- Name: idx_application_oauth_access_token_expires; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_access_token_expires ON iam.application_oauth_access_token USING btree (application_id, expires_at);


--
-- Name: idx_application_oauth_access_token_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_access_token_token ON iam.application_oauth_access_token USING btree (token);


--
-- Name: idx_application_oauth_client_application_client_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_client_application_client_id ON iam.application_oauth_client USING btree (application_id, client_id);


--
-- Name: idx_application_oauth_client_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_client_application_id ON iam.application_oauth_client USING btree (application_id, id);


--
-- Name: idx_application_oauth_client_application_state; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_client_application_state ON iam.application_oauth_client USING btree (application_id, disabled, deleted_at);


--
-- Name: idx_application_oauth_client_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_client_application_user ON iam.application_oauth_client USING btree (application_id, user_id);


--
-- Name: idx_application_oauth_client_client_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_client_client_id ON iam.application_oauth_client USING btree (client_id);


--
-- Name: idx_application_oauth_consent_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_consent_application_client ON iam.application_oauth_consent USING btree (application_id, client_id);


--
-- Name: idx_application_oauth_consent_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_consent_application_id ON iam.application_oauth_consent USING btree (application_id, id);


--
-- Name: idx_application_oauth_consent_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_consent_application_user ON iam.application_oauth_consent USING btree (application_id, user_id);


--
-- Name: idx_application_oauth_refresh_token_application_client; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_refresh_token_application_client ON iam.application_oauth_refresh_token USING btree (application_id, client_id);


--
-- Name: idx_application_oauth_refresh_token_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_refresh_token_application_id ON iam.application_oauth_refresh_token USING btree (application_id, id);


--
-- Name: idx_application_oauth_refresh_token_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_refresh_token_application_user ON iam.application_oauth_refresh_token USING btree (application_id, user_id);


--
-- Name: idx_application_oauth_refresh_token_expires; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_oauth_refresh_token_expires ON iam.application_oauth_refresh_token USING btree (application_id, expires_at);


--
-- Name: idx_application_oauth_refresh_token_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_oauth_refresh_token_token ON iam.application_oauth_refresh_token USING btree (token);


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

CREATE UNIQUE INDEX idx_application_session_application_id ON iam.application_session USING btree (application_id, id);


--
-- Name: idx_application_session_application_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_session_application_token ON iam.application_session USING btree (application_id, token);


--
-- Name: idx_application_session_application_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_session_application_user ON iam.application_session USING btree (application_id, user_id);


--
-- Name: idx_application_session_expires_at; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_session_expires_at ON iam.application_session USING btree (expires_at);


--
-- Name: idx_application_user_application_email; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_user_application_email ON iam.application_user USING btree (application_id, email);


--
-- Name: idx_application_user_application_global_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_user_application_global_user ON iam.application_user USING btree (application_id, global_user_id);


--
-- Name: idx_application_user_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_user_application_id ON iam.application_user USING btree (application_id, id);


--
-- Name: idx_application_user_application_phone; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_user_application_phone ON iam.application_user USING btree (application_id, phone_number) WHERE (phone_number IS NOT NULL);


--
-- Name: idx_application_user_application_status; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_user_application_status ON iam.application_user USING btree (application_id, status);


--
-- Name: idx_application_verification_application_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_verification_application_id ON iam.application_verification USING btree (application_id, id);


--
-- Name: idx_application_verification_expires_at; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_verification_expires_at ON iam.application_verification USING btree (expires_at);


--
-- Name: idx_application_verification_identifier; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_application_verification_identifier ON iam.application_verification USING btree (application_id, identifier);


--
-- Name: idx_application_verification_password_reset_user; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_application_verification_password_reset_user ON iam.application_verification USING btree (application_id, value) WHERE (identifier ~~ 'reset-password:%'::text);


--
-- Name: idx_casbin_rule_org; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_casbin_rule_org ON iam.casbin_rule USING btree (organization_id);


--
-- Name: idx_casbin_rule_org_domain; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_casbin_rule_org_domain ON iam.casbin_rule USING btree (organization_id, v1);


--
-- Name: idx_casbin_rule_org_ptype_v0; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_casbin_rule_org_ptype_v0 ON iam.casbin_rule USING btree (organization_id, ptype, v0);


--
-- Name: idx_casbin_rule_ptype; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_casbin_rule_ptype ON iam.casbin_rule USING btree (ptype);


--
-- Name: idx_casbin_rule_v0; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_casbin_rule_v0 ON iam.casbin_rule USING btree (v0);


--
-- Name: idx_casbin_rule_v1; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_casbin_rule_v1 ON iam.casbin_rule USING btree (v1);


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

CREATE UNIQUE INDEX idx_organization_name ON iam.organization USING btree (name);


--
-- Name: idx_registered_resource_service; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_registered_resource_service ON iam.registered_resource USING btree (service);


--
-- Name: idx_registered_resource_unique; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_registered_resource_unique ON iam.registered_resource USING btree (service, name);


--
-- Name: idx_role_domain; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_role_domain ON iam.role USING btree (organization_id, domain);


--
-- Name: idx_role_hierarchy_unique; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_role_hierarchy_unique ON iam.role_hierarchy USING btree (organization_id, parent_role_id, child_role_id);


--
-- Name: idx_role_org; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_role_org ON iam.role USING btree (organization_id);


--
-- Name: idx_role_org_domain_name; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_role_org_domain_name ON iam.role USING btree (organization_id, domain, name);


--
-- Name: idx_service_linked_owner_active; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_service_linked_owner_active ON iam.service_linked_resource USING btree (organization_id, linked_service, linked_owner_type, linked_owner_id) WHERE (deleted_at IS NULL);


--
-- Name: idx_session_expires_at; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_session_expires_at ON iam.session USING btree (expires_at);


--
-- Name: idx_session_token; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX idx_session_token ON iam.session USING btree (token);


--
-- Name: idx_session_user_id; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_session_user_id ON iam.session USING btree (user_id);


--
-- Name: idx_user_created_at; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_user_created_at ON iam."user" USING btree (created_at);


--
-- Name: idx_user_email; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_user_email ON iam."user" USING btree (email);


--
-- Name: idx_user_role_domain; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_user_role_domain ON iam.user_role USING btree (domain);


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
-- Name: idx_verification_expires_at; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_verification_expires_at ON iam.verification USING btree (expires_at);


--
-- Name: idx_verification_identifier; Type: INDEX; Schema: iam; Owner: -
--

CREATE INDEX idx_verification_identifier ON iam.verification USING btree (identifier);


--
-- Name: uq_resource_management_resource; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX uq_resource_management_resource ON iam.resource_management USING btree (organization_id, resource_kind, resource_id);


--
-- Name: uq_service_linked_resource_active; Type: INDEX; Schema: iam; Owner: -
--

CREATE UNIQUE INDEX uq_service_linked_resource_active ON iam.service_linked_resource USING btree (organization_id, resource_kind, resource_id) WHERE (deleted_at IS NULL);


--
-- Name: idx_asset_groups_owner; Type: INDEX; Schema: media; Owner: -
--

CREATE UNIQUE INDEX idx_asset_groups_owner ON media.asset_groups USING btree (owner_type, owner_id);


--
-- Name: idx_asset_groups_owner_type; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_asset_groups_owner_type ON media.asset_groups USING btree (owner_type);


--
-- Name: idx_bucket_rotation_log_project; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_bucket_rotation_log_project ON media.bucket_rotation_log USING btree (project_id, created_at DESC);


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
-- Name: idx_upload_sessions_expires; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_upload_sessions_expires ON media.upload_sessions USING btree (expires_at) WHERE ((status)::text = 'pending'::text);


--
-- Name: idx_upload_sessions_project; Type: INDEX; Schema: media; Owner: -
--

CREATE INDEX idx_upload_sessions_project ON media.upload_sessions USING btree (project_id);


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
-- Name: idx_locale_project_active; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX idx_locale_project_active ON project.locale USING btree (project_id, is_active);


--
-- Name: idx_locale_project_id; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX idx_locale_project_id ON project.locale USING btree (project_id);


--
-- Name: idx_project_created_at; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX idx_project_created_at ON project.project USING btree (created_at);


--
-- Name: idx_project_deleted_at; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX idx_project_deleted_at ON project.project USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: idx_project_organization; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX idx_project_organization ON project.project USING btree (organization_id);


--
-- Name: idx_project_status; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX idx_project_status ON project.project USING btree (status);


--
-- Name: locale_project_code_unique; Type: INDEX; Schema: project; Owner: -
--

CREATE UNIQUE INDEX locale_project_code_unique ON project.locale USING btree (project_id, code);


--
-- Name: project_address_project_unique; Type: INDEX; Schema: project; Owner: -
--

CREATE UNIQUE INDEX project_address_project_unique ON project.project_address USING btree (project_id);


--
-- Name: project_brand_project_unique; Type: INDEX; Schema: project; Owner: -
--

CREATE UNIQUE INDEX project_brand_project_unique ON project.project_brand USING btree (project_id);


--
-- Name: project_brand_social_link_platform_unique; Type: INDEX; Schema: project; Owner: -
--

CREATE UNIQUE INDEX project_brand_social_link_platform_unique ON project.project_brand_social_link USING btree (brand_id, platform);


--
-- Name: project_brand_social_link_project_position_idx; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX project_brand_social_link_project_position_idx ON project.project_brand_social_link USING btree (project_id, "position", id);


--
-- Name: project_external_identity_key; Type: INDEX; Schema: project; Owner: -
--

CREATE UNIQUE INDEX project_external_identity_key ON project.project USING btree (external_system, external_id) WHERE ((external_system IS NOT NULL) AND (external_id IS NOT NULL) AND (deleted_at IS NULL));


--
-- Name: project_name_key; Type: INDEX; Schema: project; Owner: -
--

CREATE UNIQUE INDEX project_name_key ON project.project USING btree (name) WHERE (deleted_at IS NULL);


--
-- Name: project_phone_project_number_unique; Type: INDEX; Schema: project; Owner: -
--

CREATE UNIQUE INDEX project_phone_project_number_unique ON project.project_phone USING btree (project_id, phone_number);


--
-- Name: project_phone_project_position_idx; Type: INDEX; Schema: project; Owner: -
--

CREATE INDEX project_phone_project_position_idx ON project.project_phone USING btree (project_id, "position", id);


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

CREATE INDEX idx_dlq_organization ON public.dead_letter_queue USING btree (organization_id, status);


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

CREATE INDEX idx_domain_events_dispatch_pending ON public.domain_events USING btree (organization_id, dispatch_position) WHERE (status = 'pending'::text);


--
-- Name: idx_domain_events_dispatch_window; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domain_events_dispatch_window ON public.domain_events USING btree (organization_id, status, locked_by) WHERE (status = ANY (ARRAY['claimed'::text, 'dispatching'::text]));


--
-- Name: idx_domain_events_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domain_events_pending ON public.domain_events USING btree (status, created_at);


--
-- Name: idx_event_delivery_outcomes_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_event_delivery_outcomes_created ON public.event_delivery_outcomes USING btree (created_at);


--
-- Name: idx_events_correlation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_correlation ON public.domain_events USING btree (correlation_id);


--
-- Name: idx_events_organization_timestamp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_organization_timestamp ON public.domain_events USING btree (organization_id, "timestamp" DESC);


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

CREATE INDEX idx_events_subject_timeline ON public.domain_events USING btree (organization_id, subject_type, subject_id, event_sequence DESC, "timestamp" DESC);


--
-- Name: idx_events_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_type ON public.domain_events USING btree (event_type);


--
-- Name: idx_events_type_timestamp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_type_timestamp ON public.domain_events USING btree (organization_id, event_type, "timestamp" DESC);


--
-- Name: audit_comments audit_comments_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_comments_append_only BEFORE DELETE OR UPDATE ON audit.audit_comments FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_entries audit_entries_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_entries_append_only BEFORE DELETE OR UPDATE ON audit.audit_entries FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_operations audit_operations_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_operations_append_only BEFORE DELETE OR UPDATE ON audit.audit_operations FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: audit_targets audit_targets_append_only; Type: TRIGGER; Schema: audit; Owner: -
--

CREATE TRIGGER audit_targets_append_only BEFORE DELETE OR UPDATE ON audit.audit_targets FOR EACH ROW EXECUTE FUNCTION audit.reject_append_only_mutation();


--
-- Name: application application_auth_configuration_after_application_id_update; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE CONSTRAINT TRIGGER application_auth_configuration_after_application_id_update AFTER UPDATE OF id ON iam.application DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.assert_application_auth_configuration_exists();


--
-- Name: application application_auth_configuration_after_application_insert; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE CONSTRAINT TRIGGER application_auth_configuration_after_application_insert AFTER INSERT ON iam.application DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.assert_application_auth_configuration_exists();


--
-- Name: application_auth_configuration application_auth_configuration_after_configuration_delete; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE CONSTRAINT TRIGGER application_auth_configuration_after_configuration_delete AFTER DELETE ON iam.application_auth_configuration DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iam.assert_application_auth_configuration_exists();


--
-- Name: application_auth_configuration application_auth_configuration_resource_immutable; Type: TRIGGER; Schema: iam; Owner: -
--

CREATE TRIGGER application_auth_configuration_resource_immutable BEFORE UPDATE OF application_id, resource ON iam.application_auth_configuration FOR EACH ROW EXECUTE FUNCTION iam.prevent_application_auth_resource_update();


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
    ADD CONSTRAINT audit_operations_event_id_fkey FOREIGN KEY (event_id) REFERENCES audit.audit_entries(event_id) ON DELETE CASCADE;


--
-- Name: audit_targets audit_targets_entry_organization_fk; Type: FK CONSTRAINT; Schema: audit; Owner: -
--

ALTER TABLE ONLY audit.audit_targets
    ADD CONSTRAINT audit_targets_entry_organization_fk FOREIGN KEY (event_id, organization_id) REFERENCES audit.audit_entries(event_id, organization_id) ON DELETE CASCADE;


--
-- Name: account account_user_id_user_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.account
    ADD CONSTRAINT account_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES iam."user"(id) ON DELETE CASCADE;


--
-- Name: application_account application_account_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_account
    ADD CONSTRAINT application_account_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_account application_account_application_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_account
    ADD CONSTRAINT application_account_application_user_fk FOREIGN KEY (application_id, user_id) REFERENCES iam.application_user(application_id, id) ON DELETE CASCADE;


--
-- Name: application_auth_configuration application_auth_configuration_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_configuration
    ADD CONSTRAINT application_auth_configuration_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_auth_delivery_profile application_auth_delivery_profile_application_id_application_id; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_delivery_profile
    ADD CONSTRAINT application_auth_delivery_profile_application_id_application_id FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_auth_origin application_auth_origin_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_origin
    ADD CONSTRAINT application_auth_origin_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_auth_provider application_auth_provider_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_auth_provider
    ADD CONSTRAINT application_auth_provider_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_authorization_context application_authorization_context_application_id_application_id; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_authorization_context
    ADD CONSTRAINT application_authorization_context_application_id_application_id FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_authorization_context application_authorization_context_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_authorization_context
    ADD CONSTRAINT application_authorization_context_client_fk FOREIGN KEY (application_id, client_id) REFERENCES iam.application_oauth_client(application_id, client_id) ON DELETE CASCADE;


--
-- Name: application_authorization_context application_authorization_context_resource_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_authorization_context
    ADD CONSTRAINT application_authorization_context_resource_fk FOREIGN KEY (application_id, resource) REFERENCES iam.application_auth_configuration(application_id, resource) ON DELETE CASCADE;


--
-- Name: application_authorization_context application_authorization_context_session_id_application_sessio; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_authorization_context
    ADD CONSTRAINT application_authorization_context_session_id_application_sessio FOREIGN KEY (session_id) REFERENCES iam.application_session(id) ON DELETE SET NULL;


--
-- Name: application_authorization_context application_authorization_context_session_scope_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_authorization_context
    ADD CONSTRAINT application_authorization_context_session_scope_fk FOREIGN KEY (application_id, session_id) REFERENCES iam.application_session(application_id, id);


--
-- Name: application_headless_account_ticket application_headless_account_ticket_application_id_application_; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_headless_account_ticket
    ADD CONSTRAINT application_headless_account_ticket_application_id_application_ FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_headless_account_ticket application_headless_account_ticket_session_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_headless_account_ticket
    ADD CONSTRAINT application_headless_account_ticket_session_fk FOREIGN KEY (application_id, session_id) REFERENCES iam.application_session(application_id, id) ON DELETE CASCADE;


--
-- Name: application_headless_social_ticket application_headless_social_ticket_application_id_application_i; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_headless_social_ticket
    ADD CONSTRAINT application_headless_social_ticket_application_id_application_i FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_headless_social_ticket application_headless_social_ticket_context_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_headless_social_ticket
    ADD CONSTRAINT application_headless_social_ticket_context_id_fk FOREIGN KEY (context_id) REFERENCES iam.application_authorization_context(id) ON DELETE CASCADE;


--
-- Name: application_jwks application_jwks_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_jwks
    ADD CONSTRAINT application_jwks_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_oauth_access_token application_oauth_access_token_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_oauth_access_token application_oauth_access_token_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_client_fk FOREIGN KEY (application_id, client_id) REFERENCES iam.application_oauth_client(application_id, client_id) ON DELETE CASCADE;


--
-- Name: application_oauth_access_token application_oauth_access_token_refresh_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_refresh_fk FOREIGN KEY (application_id, refresh_id) REFERENCES iam.application_oauth_refresh_token(application_id, id) ON DELETE CASCADE;


--
-- Name: application_oauth_access_token application_oauth_access_token_session_id_application_session_i; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_session_id_application_session_i FOREIGN KEY (session_id) REFERENCES iam.application_session(id) ON DELETE SET NULL;


--
-- Name: application_oauth_access_token application_oauth_access_token_session_scope_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_session_scope_fk FOREIGN KEY (application_id, session_id) REFERENCES iam.application_session(application_id, id);


--
-- Name: application_oauth_access_token application_oauth_access_token_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_access_token
    ADD CONSTRAINT application_oauth_access_token_user_fk FOREIGN KEY (application_id, user_id) REFERENCES iam.application_user(application_id, id) ON DELETE CASCADE;


--
-- Name: application_oauth_client application_oauth_client_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_client
    ADD CONSTRAINT application_oauth_client_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_oauth_client application_oauth_client_application_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_client
    ADD CONSTRAINT application_oauth_client_application_user_fk FOREIGN KEY (application_id, user_id) REFERENCES iam.application_user(application_id, id);


--
-- Name: application_oauth_client application_oauth_client_resource_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_client
    ADD CONSTRAINT application_oauth_client_resource_fk FOREIGN KEY (application_id, resource_audience) REFERENCES iam.application_auth_configuration(application_id, resource) ON DELETE CASCADE;


--
-- Name: application_oauth_client application_oauth_client_user_id_application_user_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_client
    ADD CONSTRAINT application_oauth_client_user_id_application_user_id_fk FOREIGN KEY (user_id) REFERENCES iam.application_user(id) ON DELETE SET NULL;


--
-- Name: application_oauth_consent application_oauth_consent_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_consent
    ADD CONSTRAINT application_oauth_consent_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_oauth_consent application_oauth_consent_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_consent
    ADD CONSTRAINT application_oauth_consent_client_fk FOREIGN KEY (application_id, client_id) REFERENCES iam.application_oauth_client(application_id, client_id) ON DELETE CASCADE;


--
-- Name: application_oauth_consent application_oauth_consent_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_consent
    ADD CONSTRAINT application_oauth_consent_user_fk FOREIGN KEY (application_id, user_id) REFERENCES iam.application_user(application_id, id) ON DELETE CASCADE;


--
-- Name: application_oauth_refresh_token application_oauth_refresh_token_application_id_application_id_f; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_application_id_application_id_f FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_oauth_refresh_token application_oauth_refresh_token_client_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_client_fk FOREIGN KEY (application_id, client_id) REFERENCES iam.application_oauth_client(application_id, client_id) ON DELETE CASCADE;


--
-- Name: application_oauth_refresh_token application_oauth_refresh_token_session_id_application_session_; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_session_id_application_session_ FOREIGN KEY (session_id) REFERENCES iam.application_session(id) ON DELETE SET NULL;


--
-- Name: application_oauth_refresh_token application_oauth_refresh_token_session_scope_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_session_scope_fk FOREIGN KEY (application_id, session_id) REFERENCES iam.application_session(application_id, id);


--
-- Name: application_oauth_refresh_token application_oauth_refresh_token_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_oauth_refresh_token
    ADD CONSTRAINT application_oauth_refresh_token_user_fk FOREIGN KEY (application_id, user_id) REFERENCES iam.application_user(application_id, id) ON DELETE CASCADE;


--
-- Name: application application_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application
    ADD CONSTRAINT application_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: application_registration_confirmation application_registration_confirmation_application_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_registration_confirmation
    ADD CONSTRAINT application_registration_confirmation_application_fk FOREIGN KEY (organization_id, application_id) REFERENCES iam.application(organization_id, id) ON DELETE CASCADE;


--
-- Name: application_registration_confirmation application_registration_confirmation_application_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_registration_confirmation
    ADD CONSTRAINT application_registration_confirmation_application_user_fk FOREIGN KEY (application_id, application_user_id) REFERENCES iam.application_user(application_id, id) ON DELETE CASCADE;


--
-- Name: application_session application_session_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_session
    ADD CONSTRAINT application_session_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_session application_session_application_user_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_session
    ADD CONSTRAINT application_session_application_user_fk FOREIGN KEY (application_id, user_id) REFERENCES iam.application_user(application_id, id) ON DELETE CASCADE;


--
-- Name: application_user application_user_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: application_user application_user_global_user_id_user_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_user
    ADD CONSTRAINT application_user_global_user_id_user_id_fk FOREIGN KEY (global_user_id) REFERENCES iam."user"(id) ON DELETE SET NULL;


--
-- Name: application_verification application_verification_application_id_application_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.application_verification
    ADD CONSTRAINT application_verification_application_id_application_id_fk FOREIGN KEY (application_id) REFERENCES iam.application(id) ON DELETE CASCADE;


--
-- Name: casbin_rule casbin_rule_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.casbin_rule
    ADD CONSTRAINT casbin_rule_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: organization_member organization_member_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.organization_member
    ADD CONSTRAINT organization_member_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: resource_management resource_management_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.resource_management
    ADD CONSTRAINT resource_management_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: role_hierarchy role_hierarchy_organization_child_role_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role_hierarchy
    ADD CONSTRAINT role_hierarchy_organization_child_role_fk FOREIGN KEY (organization_id, child_role_id) REFERENCES iam.role(organization_id, id) ON DELETE CASCADE;


--
-- Name: role_hierarchy role_hierarchy_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role_hierarchy
    ADD CONSTRAINT role_hierarchy_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: role_hierarchy role_hierarchy_organization_parent_role_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role_hierarchy
    ADD CONSTRAINT role_hierarchy_organization_parent_role_fk FOREIGN KEY (organization_id, parent_role_id) REFERENCES iam.role(organization_id, id) ON DELETE CASCADE;


--
-- Name: role role_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.role
    ADD CONSTRAINT role_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: service_linked_resource service_linked_resource_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.service_linked_resource
    ADD CONSTRAINT service_linked_resource_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: session session_user_id_user_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.session
    ADD CONSTRAINT session_user_id_user_id_fk FOREIGN KEY (user_id) REFERENCES iam."user"(id) ON DELETE CASCADE;


--
-- Name: user_role user_role_organization_id_organization_id_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.user_role
    ADD CONSTRAINT user_role_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES iam.organization(id) ON DELETE CASCADE;


--
-- Name: user_role user_role_organization_role_fk; Type: FK CONSTRAINT; Schema: iam; Owner: -
--

ALTER TABLE ONLY iam.user_role
    ADD CONSTRAINT user_role_organization_role_fk FOREIGN KEY (organization_id, role_id) REFERENCES iam.role(organization_id, id) ON DELETE CASCADE;


--
-- Name: bucket_rotation_log bucket_rotation_log_new_bucket_id_buckets_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.bucket_rotation_log
    ADD CONSTRAINT bucket_rotation_log_new_bucket_id_buckets_id_fk FOREIGN KEY (new_bucket_id) REFERENCES media.buckets(id) ON DELETE SET NULL;


--
-- Name: bucket_rotation_log bucket_rotation_log_old_bucket_id_buckets_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.bucket_rotation_log
    ADD CONSTRAINT bucket_rotation_log_old_bucket_id_buckets_id_fk FOREIGN KEY (old_bucket_id) REFERENCES media.buckets(id) ON DELETE SET NULL;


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
    ADD CONSTRAINT files_asset_group_id_asset_groups_id_fk FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE CASCADE;


--
-- Name: files files_preview_file_id_files_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.files
    ADD CONSTRAINT files_preview_file_id_files_id_fk FOREIGN KEY (preview_file_id) REFERENCES media.files(id) ON DELETE SET NULL;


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
    ADD CONSTRAINT s3_objects_asset_group_id_asset_groups_id_fk FOREIGN KEY (asset_group_id) REFERENCES media.asset_groups(id) ON DELETE CASCADE;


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
-- Name: upload_sessions upload_sessions_bucket_id_buckets_id_fk; Type: FK CONSTRAINT; Schema: media; Owner: -
--

ALTER TABLE ONLY media.upload_sessions
    ADD CONSTRAINT upload_sessions_bucket_id_buckets_id_fk FOREIGN KEY (bucket_id) REFERENCES media.buckets(id) ON DELETE CASCADE;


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
-- Name: project_brand_social_link project_brand_social_link_brand_id_project_brand_id_fk; Type: FK CONSTRAINT; Schema: project; Owner: -
--

ALTER TABLE ONLY project.project_brand_social_link
    ADD CONSTRAINT project_brand_social_link_brand_id_project_brand_id_fk FOREIGN KEY (brand_id) REFERENCES project.project_brand(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


