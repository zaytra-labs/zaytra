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
-- Name: dbos; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA dbos;


--
-- Name: workflow_control; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA workflow_control;


--
-- Name: enqueue_workflow(text, text, json[], json, text, text, text, text, bigint, bigint, text, integer, text, text, text, bigint, text); Type: FUNCTION; Schema: dbos; Owner: -
--

CREATE FUNCTION dbos.enqueue_workflow(workflow_name text, queue_name text, positional_args json[] DEFAULT ARRAY[]::json[], named_args json DEFAULT '{}'::json, class_name text DEFAULT NULL::text, config_name text DEFAULT NULL::text, workflow_id text DEFAULT NULL::text, app_version text DEFAULT NULL::text, timeout_ms bigint DEFAULT NULL::bigint, deadline_epoch_ms bigint DEFAULT NULL::bigint, deduplication_id text DEFAULT NULL::text, priority integer DEFAULT NULL::integer, queue_partition_key text DEFAULT NULL::text, authenticated_user text DEFAULT NULL::text, authenticated_roles text DEFAULT NULL::text, delay_until_epoch_ms bigint DEFAULT NULL::bigint, application_name text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
DECLARE
    v_workflow_id TEXT;
    v_serialized_inputs TEXT;
    v_owner_xid TEXT;
    v_now BIGINT;
    v_recovery_attempts INT4 := 0;
    v_priority INT4;
    v_status TEXT;
BEGIN

    -- Validate required parameters
    IF workflow_name IS NULL OR workflow_name = '' THEN
        RAISE EXCEPTION 'Workflow name cannot be null or empty';
    END IF;
    IF queue_name IS NULL OR queue_name = '' THEN
        RAISE EXCEPTION 'Queue name cannot be null or empty';
    END IF;
    IF named_args IS NOT NULL AND jsonb_typeof(named_args::jsonb) != 'object' THEN
        RAISE EXCEPTION 'Named args must be a JSON object';
    END IF;
    IF workflow_id IS NOT NULL AND workflow_id = '' THEN
        RAISE EXCEPTION 'Workflow ID cannot be an empty string if provided.';
    END IF;
    IF delay_until_epoch_ms IS NOT NULL AND delay_until_epoch_ms < 0 THEN
        RAISE EXCEPTION 'delay_until_epoch_ms must be >= 0';
    END IF;

    v_workflow_id := COALESCE(workflow_id, gen_random_uuid()::TEXT);
    v_owner_xid := gen_random_uuid()::TEXT;
    v_priority := COALESCE(priority, 0);
    v_serialized_inputs := json_build_object(
        'positionalArgs', positional_args,
        'namedArgs', named_args
    )::TEXT;
    v_now := EXTRACT(epoch FROM now()) * 1000;
    v_status := CASE WHEN delay_until_epoch_ms IS NULL THEN 'ENQUEUED' ELSE 'DELAYED' END;

    INSERT INTO "dbos".workflow_status (
        workflow_uuid, status,
        name, class_name, config_name,
        queue_name, deduplication_id, priority, queue_partition_key,
        application_version,
        created_at, updated_at, recovery_attempts,
        workflow_timeout_ms, workflow_deadline_epoch_ms,
        parent_workflow_id, owner_xid, serialization,
        authenticated_user, authenticated_roles,
        delay_until_epoch_ms, application_name
    ) VALUES (
        v_workflow_id, v_status,
        workflow_name, class_name, config_name,
        queue_name, deduplication_id, v_priority, queue_partition_key,
        app_version,
        v_now, v_now, v_recovery_attempts,
        timeout_ms, deadline_epoch_ms,
        NULL, v_owner_xid, 'portable_json',
        authenticated_user, authenticated_roles,
        delay_until_epoch_ms, application_name
    )
    ON CONFLICT (workflow_uuid)
    DO UPDATE SET
        updated_at = EXCLUDED.updated_at;

    INSERT INTO "dbos".workflow_input (
        workflow_uuid, inputs, retention_timestamp
    ) VALUES (
        v_workflow_id, v_serialized_inputs, v_now
    )
    ON CONFLICT (workflow_uuid) DO NOTHING;

    RETURN v_workflow_id;

EXCEPTION
    WHEN unique_violation THEN
        RAISE EXCEPTION 'DBOS queue duplicated'
            USING DETAIL = format('Workflow %s with queue %s and deduplication ID %s already exists', v_workflow_id, queue_name, deduplication_id),
                ERRCODE = 'unique_violation';
END;
$$;


--
-- Name: history_gc_guard(); Type: FUNCTION; Schema: dbos; Owner: -
--

CREATE FUNCTION dbos.history_gc_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
        DECLARE target text; child text;
        BEGIN
          IF TG_TABLE_NAME = 'notifications' THEN target := NEW.destination_uuid;
          ELSE target := NEW.workflow_uuid; END IF;
          IF TG_TABLE_NAME = 'operation_outputs' THEN child := NEW.child_workflow_id; END IF;
          IF TG_TABLE_NAME = 'workflow_status' OR child IS NOT NULL THEN
            PERFORM pg_advisory_xact_lock_shared(8151625904701557645::bigint);
          END IF;
          IF EXISTS (SELECT 1 FROM "dbos".history_gc_pending WHERE workflow_uuid=target OR workflow_uuid=child) THEN
            RAISE EXCEPTION 'Workflow history has expired and is being collected' USING ERRCODE='55000';
          END IF;
          RETURN NEW;
        END; $$;


--
-- Name: notifications_function(); Type: FUNCTION; Schema: dbos; Owner: -
--

CREATE FUNCTION dbos.notifications_function() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
    DECLARE
        payload text := NEW.destination_uuid || '::' || NEW.topic;
    BEGIN
        PERFORM pg_notify('dbos_notifications_channel', payload);
        RETURN NEW;
    END;
    $$;


--
-- Name: send_message(text, json, text, text); Type: FUNCTION; Schema: dbos; Owner: -
--

CREATE FUNCTION dbos.send_message(destination_id text, message json, topic text DEFAULT NULL::text, message_id text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
        DECLARE
            v_topic TEXT := COALESCE(topic, '__null__topic__');
            v_message_id TEXT := COALESCE(message_id, gen_random_uuid()::TEXT);
        BEGIN
            INSERT INTO "dbos".notifications (
                destination_uuid, topic, message, message_uuid, serialization
            ) VALUES (
                destination_id, v_topic, message, v_message_id, 'portable_json'
            )
            ON CONFLICT (message_uuid) DO NOTHING;
        EXCEPTION
            WHEN foreign_key_violation THEN
                RAISE EXCEPTION 'DBOS non-existent workflow'
                   USING DETAIL = format('Destination workflow %s does not exist', destination_id),
                        ERRCODE = 'foreign_key_violation';
        END;
        $$;


--
-- Name: guard_application_update(); Type: FUNCTION; Schema: workflow_control; Owner: -
--

CREATE FUNCTION workflow_control.guard_application_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF ROW(NEW.id, NEW.name, NEW.environment, NEW.database_ref, NEW.system_schema, NEW.created_at)
     IS DISTINCT FROM
     ROW(OLD.id, OLD.name, OLD.environment, OLD.database_ref, OLD.system_schema, OLD.created_at) THEN
    RAISE EXCEPTION 'Application identity is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: guard_executor_update(); Type: FUNCTION; Schema: workflow_control; Owner: -
--

CREATE FUNCTION workflow_control.guard_executor_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF ROW(NEW.application_id, NEW.id, NEW.executor_id, NEW.application_version,
         NEW.runtime, NEW.instance, NEW.registered_at)
     IS DISTINCT FROM
     ROW(OLD.application_id, OLD.id, OLD.executor_id, OLD.application_version,
         OLD.runtime, OLD.instance, OLD.registered_at) THEN
    RAISE EXCEPTION 'Executor incarnation identity is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: application_versions; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.application_versions (
    version_id text NOT NULL,
    version_name text NOT NULL,
    version_timestamp bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL,
    created_at bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL,
    application_name text
);


--
-- Name: dbos_migrations; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.dbos_migrations (
    version bigint NOT NULL
);


--
-- Name: event_dispatch_kv; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.event_dispatch_kv (
    service_name text NOT NULL,
    workflow_fn_name text NOT NULL,
    key text NOT NULL,
    value text,
    update_seq numeric(38,0),
    update_time numeric(38,15)
);


--
-- Name: history_gc_pending; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.history_gc_pending (
    workflow_uuid text NOT NULL
);


--
-- Name: history_gc_state; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.history_gc_state (
    singleton boolean DEFAULT true NOT NULL,
    cursor jsonb NOT NULL,
    CONSTRAINT history_gc_state_singleton_check CHECK (singleton)
);


--
-- Name: notifications; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.notifications (
    message_uuid text DEFAULT gen_random_uuid() NOT NULL,
    destination_uuid text NOT NULL,
    topic text,
    message text NOT NULL,
    created_at_epoch_ms bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL,
    serialization text,
    consumed boolean DEFAULT false NOT NULL
);


--
-- Name: operation_outputs; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.operation_outputs (
    workflow_uuid text NOT NULL,
    function_id integer NOT NULL,
    function_name text DEFAULT ''::text NOT NULL,
    output text,
    error text,
    child_workflow_id text,
    started_at_epoch_ms bigint,
    completed_at_epoch_ms bigint,
    serialization text,
    application_name text,
    retention_timestamp bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL
);


--
-- Name: queues; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.queues (
    queue_id text DEFAULT (gen_random_uuid())::text NOT NULL,
    name text NOT NULL,
    concurrency integer,
    worker_concurrency integer,
    rate_limit_max integer,
    rate_limit_period_sec double precision,
    priority_enabled boolean DEFAULT false NOT NULL,
    partition_queue boolean DEFAULT false NOT NULL,
    polling_interval_sec double precision DEFAULT 1.0 NOT NULL,
    created_at bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL,
    updated_at bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL,
    application_name text,
    partition_concurrency integer,
    partition_worker_concurrency integer,
    partition_rate_limit_max integer,
    partition_rate_limit_period_sec double precision,
    paused boolean DEFAULT false NOT NULL
);


--
-- Name: streams; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.streams (
    workflow_uuid text NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    "offset" integer NOT NULL,
    function_id integer DEFAULT 0 NOT NULL,
    serialization text
);


--
-- Name: workflow_events; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.workflow_events (
    workflow_uuid text NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    serialization text
);


--
-- Name: workflow_events_history; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.workflow_events_history (
    workflow_uuid text NOT NULL,
    function_id integer NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    serialization text
);


--
-- Name: workflow_input; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.workflow_input (
    workflow_uuid text NOT NULL,
    inputs text,
    retention_timestamp bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL
);


--
-- Name: workflow_output; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.workflow_output (
    workflow_uuid text NOT NULL,
    output text,
    error text,
    retention_timestamp bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL
);


--
-- Name: workflow_schedules; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.workflow_schedules (
    schedule_id text NOT NULL,
    schedule_name text NOT NULL,
    workflow_name text NOT NULL,
    workflow_class_name text,
    schedule text NOT NULL,
    status text DEFAULT 'ACTIVE'::text NOT NULL,
    context text NOT NULL,
    last_fired_at text,
    automatic_backfill boolean DEFAULT false NOT NULL,
    cron_timezone text,
    queue_name text,
    application_name text
);


--
-- Name: workflow_status; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.workflow_status (
    workflow_uuid text NOT NULL,
    status text,
    name text,
    authenticated_user text,
    assumed_role text,
    authenticated_roles text,
    request text,
    output text,
    error text,
    executor_id text,
    created_at bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL,
    updated_at bigint DEFAULT ((EXTRACT(epoch FROM now()) * 1000.0))::bigint NOT NULL,
    application_version text,
    application_id text,
    class_name character varying(255) DEFAULT NULL::character varying,
    config_name character varying(255) DEFAULT NULL::character varying,
    recovery_attempts bigint DEFAULT 0,
    queue_name text,
    workflow_timeout_ms bigint,
    workflow_deadline_epoch_ms bigint,
    inputs text,
    started_at_epoch_ms bigint,
    deduplication_id text,
    priority integer DEFAULT 0 NOT NULL,
    queue_partition_key text,
    forked_from text,
    owner_xid text,
    parent_workflow_id text,
    serialization text,
    delay_until_epoch_ms bigint,
    was_forked_from boolean DEFAULT false NOT NULL,
    rate_limited boolean DEFAULT false NOT NULL,
    completed_at bigint,
    attributes jsonb,
    schedule_name text,
    debounce_deadline_epoch_ms bigint,
    is_debounced boolean DEFAULT false NOT NULL,
    application_name text
);


--
-- Name: zaytra_dbos_migrations; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.zaytra_dbos_migrations (
    version bigint NOT NULL
);


--
-- Name: application; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.application (
    id uuid NOT NULL,
    name text NOT NULL,
    environment text NOT NULL,
    database_ref text NOT NULL,
    system_schema text DEFAULT 'dbos'::text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    executor_timeout_seconds integer DEFAULT 60 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT application_identity_nonempty CHECK (((btrim(name) <> ''::text) AND (btrim(environment) <> ''::text) AND (btrim(database_ref) <> ''::text) AND (btrim(system_schema) <> ''::text))),
    CONSTRAINT application_timeout_positive CHECK ((executor_timeout_seconds > 0))
);


--
-- Name: application_policy; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.application_policy (
    application_id uuid NOT NULL,
    retention_seconds integer,
    retention_batch_size integer DEFAULT 500 NOT NULL,
    workflow_timeout_seconds integer,
    interval_seconds integer DEFAULT 300 NOT NULL,
    next_run_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    alert_pending_threshold integer,
    target_queue_depth integer,
    min_executors integer DEFAULT 1 NOT NULL,
    max_executors integer DEFAULT 10 NOT NULL,
    observation jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT application_policy_alert_pending_threshold_check CHECK ((alert_pending_threshold >= 0)),
    CONSTRAINT application_policy_check CHECK ((max_executors >= min_executors)),
    CONSTRAINT application_policy_interval_seconds_check CHECK ((interval_seconds >= 10)),
    CONSTRAINT application_policy_min_executors_check CHECK ((min_executors >= 0)),
    CONSTRAINT application_policy_retention_batch_size_check CHECK (((retention_batch_size >= 1) AND (retention_batch_size <= 10000))),
    CONSTRAINT application_policy_retention_seconds_check CHECK ((retention_seconds > 0)),
    CONSTRAINT application_policy_target_queue_depth_check CHECK ((target_queue_depth > 0)),
    CONSTRAINT application_policy_workflow_timeout_seconds_check CHECK ((workflow_timeout_seconds > 0))
);


--
-- Name: control_node; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.control_node (
    id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL
);


--
-- Name: credential; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.credential (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    digest text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    revoked_at timestamp with time zone
);


--
-- Name: executor; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.executor (
    application_id uuid NOT NULL,
    id uuid NOT NULL,
    executor_id text NOT NULL,
    application_version text NOT NULL,
    runtime text NOT NULL,
    instance text NOT NULL,
    state text DEFAULT 'CONNECTED'::text NOT NULL,
    capabilities jsonb DEFAULT '{}'::jsonb NOT NULL,
    registered_at timestamp with time zone DEFAULT now() NOT NULL,
    last_heartbeat_at timestamp with time zone DEFAULT now() NOT NULL,
    disconnected_at timestamp with time zone,
    retired_at timestamp with time zone,
    owner_node_id uuid,
    CONSTRAINT executor_capabilities_object CHECK ((jsonb_typeof(capabilities) = 'object'::text)),
    CONSTRAINT executor_heartbeat_order CHECK ((last_heartbeat_at >= registered_at)),
    CONSTRAINT executor_identity_nonempty CHECK (((btrim(executor_id) <> ''::text) AND (btrim(application_version) <> ''::text) AND (btrim(runtime) <> ''::text) AND (btrim(instance) <> ''::text))),
    CONSTRAINT executor_retirement_valid CHECK (((state = 'RETIRED'::text) = (retired_at IS NOT NULL))),
    CONSTRAINT executor_state_valid CHECK ((state = ANY (ARRAY['CONNECTED'::text, 'DISCONNECTED'::text, 'DEAD'::text, 'RETIRED'::text])))
)
WITH (fillfactor='80');


--
-- Name: pgmigrations; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.pgmigrations (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    run_on timestamp without time zone NOT NULL
);


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE; Schema: workflow_control; Owner: -
--

CREATE SEQUENCE workflow_control.pgmigrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pgmigrations_id_seq; Type: SEQUENCE OWNED BY; Schema: workflow_control; Owner: -
--

ALTER SEQUENCE workflow_control.pgmigrations_id_seq OWNED BY workflow_control.pgmigrations.id;


--
-- Name: request_audit; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.request_audit (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    actor text NOT NULL,
    project_id text,
    command jsonb NOT NULL,
    comment text,
    response jsonb,
    transport_error text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    finished_at timestamp with time zone
);


--
-- Name: scheduled_task_run; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE TABLE workflow_control.scheduled_task_run (
    task text NOT NULL,
    scope text NOT NULL,
    bucket text NOT NULL,
    state text NOT NULL,
    attempt integer DEFAULT 1 NOT NULL,
    claimed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    lease_until timestamp with time zone NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT scheduled_task_run_attempt_check CHECK ((attempt >= 0)),
    CONSTRAINT scheduled_task_run_state_check CHECK ((state = ANY (ARRAY['RUNNING'::text, 'DONE'::text])))
);


--
-- Name: transport_request; Type: TABLE; Schema: workflow_control; Owner: -
--

CREATE UNLOGGED TABLE workflow_control.transport_request (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    command jsonb NOT NULL,
    executor_incarnation_id uuid NOT NULL,
    owner_node_id uuid NOT NULL,
    requester_node_id uuid NOT NULL,
    deadline timestamp with time zone NOT NULL,
    taken boolean DEFAULT false NOT NULL,
    completed boolean DEFAULT false NOT NULL,
    response jsonb,
    error text
);


--
-- Name: pgmigrations id; Type: DEFAULT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.pgmigrations ALTER COLUMN id SET DEFAULT nextval('workflow_control.pgmigrations_id_seq'::regclass);


--
-- Name: application_versions application_versions_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.application_versions
    ADD CONSTRAINT application_versions_pkey PRIMARY KEY (version_id);


--
-- Name: application_versions application_versions_version_name_key; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.application_versions
    ADD CONSTRAINT application_versions_version_name_key UNIQUE (version_name);


--
-- Name: dbos_migrations dbos_migrations_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.dbos_migrations
    ADD CONSTRAINT dbos_migrations_pkey PRIMARY KEY (version);


--
-- Name: event_dispatch_kv event_dispatch_kv_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.event_dispatch_kv
    ADD CONSTRAINT event_dispatch_kv_pkey PRIMARY KEY (service_name, workflow_fn_name, key);


--
-- Name: history_gc_pending history_gc_pending_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.history_gc_pending
    ADD CONSTRAINT history_gc_pending_pkey PRIMARY KEY (workflow_uuid);


--
-- Name: history_gc_state history_gc_state_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.history_gc_state
    ADD CONSTRAINT history_gc_state_pkey PRIMARY KEY (singleton);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (message_uuid);


--
-- Name: operation_outputs operation_outputs_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.operation_outputs
    ADD CONSTRAINT operation_outputs_pkey PRIMARY KEY (workflow_uuid, function_id);


--
-- Name: queues queues_name_key; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.queues
    ADD CONSTRAINT queues_name_key UNIQUE (name);


--
-- Name: queues queues_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.queues
    ADD CONSTRAINT queues_pkey PRIMARY KEY (queue_id);


--
-- Name: streams streams_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.streams
    ADD CONSTRAINT streams_pkey PRIMARY KEY (workflow_uuid, key, "offset");


--
-- Name: workflow_events_history workflow_events_history_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_events_history
    ADD CONSTRAINT workflow_events_history_pkey PRIMARY KEY (workflow_uuid, function_id, key);


--
-- Name: workflow_events workflow_events_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_events
    ADD CONSTRAINT workflow_events_pkey PRIMARY KEY (workflow_uuid, key);


--
-- Name: workflow_input workflow_input_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_input
    ADD CONSTRAINT workflow_input_pkey PRIMARY KEY (workflow_uuid);


--
-- Name: workflow_output workflow_output_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_output
    ADD CONSTRAINT workflow_output_pkey PRIMARY KEY (workflow_uuid);


--
-- Name: workflow_schedules workflow_schedules_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_schedules
    ADD CONSTRAINT workflow_schedules_pkey PRIMARY KEY (schedule_id);


--
-- Name: workflow_schedules workflow_schedules_schedule_name_key; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_schedules
    ADD CONSTRAINT workflow_schedules_schedule_name_key UNIQUE (schedule_name);


--
-- Name: workflow_status workflow_status_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_status
    ADD CONSTRAINT workflow_status_pkey PRIMARY KEY (workflow_uuid);


--
-- Name: zaytra_dbos_migrations zaytra_dbos_migrations_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.zaytra_dbos_migrations
    ADD CONSTRAINT zaytra_dbos_migrations_pkey PRIMARY KEY (version);


--
-- Name: application application_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.application
    ADD CONSTRAINT application_pkey PRIMARY KEY (id);


--
-- Name: application_policy application_policy_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.application_policy
    ADD CONSTRAINT application_policy_pkey PRIMARY KEY (application_id);


--
-- Name: application application_unique_0; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.application
    ADD CONSTRAINT application_unique_0 UNIQUE (environment, database_ref, system_schema, name);


--
-- Name: control_node control_node_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.control_node
    ADD CONSTRAINT control_node_pkey PRIMARY KEY (id);


--
-- Name: credential credential_digest_key; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.credential
    ADD CONSTRAINT credential_digest_key UNIQUE (digest);


--
-- Name: credential credential_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.credential
    ADD CONSTRAINT credential_pkey PRIMARY KEY (id);


--
-- Name: executor executor_id_unique; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.executor
    ADD CONSTRAINT executor_id_unique UNIQUE (id);


--
-- Name: executor executor_identity_unique; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.executor
    ADD CONSTRAINT executor_identity_unique UNIQUE (application_id, id, executor_id);


--
-- Name: executor executor_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.executor
    ADD CONSTRAINT executor_pkey PRIMARY KEY (application_id, id);


--
-- Name: pgmigrations pgmigrations_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.pgmigrations
    ADD CONSTRAINT pgmigrations_pkey PRIMARY KEY (id);


--
-- Name: request_audit request_audit_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.request_audit
    ADD CONSTRAINT request_audit_pkey PRIMARY KEY (id);


--
-- Name: scheduled_task_run scheduled_task_run_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.scheduled_task_run
    ADD CONSTRAINT scheduled_task_run_pkey PRIMARY KEY (task, scope, bucket);


--
-- Name: transport_request transport_request_pkey; Type: CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.transport_request
    ADD CONSTRAINT transport_request_pkey PRIMARY KEY (id);


--
-- Name: idx_operation_outputs_child_gc; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_operation_outputs_child_gc ON dbos.operation_outputs USING btree (child_workflow_id, workflow_uuid) WHERE (child_workflow_id IS NOT NULL);


--
-- Name: idx_operation_outputs_completed_at_function_name_v2; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_operation_outputs_completed_at_function_name_v2 ON dbos.operation_outputs USING btree (completed_at_epoch_ms, function_name) INCLUDE (application_name);


--
-- Name: idx_operation_outputs_retention; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_operation_outputs_retention ON dbos.operation_outputs USING btree (retention_timestamp);


--
-- Name: idx_workflow_input_retention; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_input_retention ON dbos.workflow_input USING btree (retention_timestamp);


--
-- Name: idx_workflow_output_retention; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_output_retention ON dbos.workflow_output USING btree (retention_timestamp);


--
-- Name: idx_workflow_status_completed_at; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_completed_at ON dbos.workflow_status USING btree (completed_at) WHERE (completed_at IS NOT NULL);


--
-- Name: idx_workflow_status_delayed; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_delayed ON dbos.workflow_status USING btree (delay_until_epoch_ms) WHERE (status = 'DELAYED'::text);


--
-- Name: idx_workflow_status_failed; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_failed ON dbos.workflow_status USING btree (status, created_at) WHERE (status = ANY (ARRAY['ERROR'::text, 'CANCELLED'::text, 'MAX_RECOVERY_ATTEMPTS_EXCEEDED'::text]));


--
-- Name: idx_workflow_status_forked_from; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_forked_from ON dbos.workflow_status USING btree (forked_from) WHERE (forked_from IS NOT NULL);


--
-- Name: idx_workflow_status_history_gc; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_history_gc ON dbos.workflow_status USING btree (completed_at, workflow_uuid) WHERE (completed_at IS NOT NULL);


--
-- Name: idx_workflow_status_in_flight_v2; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_in_flight_v2 ON dbos.workflow_status USING btree (queue_name, status, priority, created_at) INCLUDE (application_name) WHERE (status = ANY (ARRAY['ENQUEUED'::text, 'PENDING'::text]));


--
-- Name: idx_workflow_status_parent_workflow_id; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_parent_workflow_id ON dbos.workflow_status USING btree (parent_workflow_id) WHERE (parent_workflow_id IS NOT NULL);


--
-- Name: idx_workflow_status_partition_dequeue_v3; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_partition_dequeue_v3 ON dbos.workflow_status USING btree (queue_name, status, queue_partition_key, priority, created_at, workflow_uuid) INCLUDE (application_name) WHERE ((status = ANY (ARRAY['ENQUEUED'::text, 'PENDING'::text])) AND (queue_partition_key IS NOT NULL));


--
-- Name: idx_workflow_status_pending; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_pending ON dbos.workflow_status USING btree (created_at) WHERE (status = 'PENDING'::text);


--
-- Name: idx_workflow_status_rate_limited; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_rate_limited ON dbos.workflow_status USING btree (queue_name, started_at_epoch_ms) WHERE (rate_limited = true);


--
-- Name: idx_workflow_status_schedule_name; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_schedule_name ON dbos.workflow_status USING btree (schedule_name) WHERE (schedule_name IS NOT NULL);


--
-- Name: idx_workflow_status_started_at; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_started_at ON dbos.workflow_status USING btree (started_at_epoch_ms) WHERE (started_at_epoch_ms IS NOT NULL);


--
-- Name: idx_workflow_topic; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_topic ON dbos.notifications USING btree (destination_uuid, topic);


--
-- Name: uq_application_versions_owner_version; Type: INDEX; Schema: dbos; Owner: -
--

CREATE UNIQUE INDEX uq_application_versions_owner_version ON dbos.application_versions USING btree (application_name, version_name) WHERE (application_name IS NOT NULL);


--
-- Name: uq_application_versions_unclaimed_version; Type: INDEX; Schema: dbos; Owner: -
--

CREATE UNIQUE INDEX uq_application_versions_unclaimed_version ON dbos.application_versions USING btree (version_name) WHERE (application_name IS NULL);


--
-- Name: uq_workflow_status_dedup_id; Type: INDEX; Schema: dbos; Owner: -
--

CREATE UNIQUE INDEX uq_workflow_status_dedup_id ON dbos.workflow_status USING btree (queue_name, deduplication_id) WHERE (deduplication_id IS NOT NULL);


--
-- Name: workflow_status_created_at_index; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX workflow_status_created_at_index ON dbos.workflow_status USING btree (created_at);


--
-- Name: application_wire_name_idx; Type: INDEX; Schema: workflow_control; Owner: -
--

CREATE UNIQUE INDEX application_wire_name_idx ON workflow_control.application USING btree (name);


--
-- Name: executor_live_identity_idx; Type: INDEX; Schema: workflow_control; Owner: -
--

CREATE UNIQUE INDEX executor_live_identity_idx ON workflow_control.executor USING btree (application_id, executor_id) WHERE (retired_at IS NULL);


--
-- Name: executor_live_state_idx; Type: INDEX; Schema: workflow_control; Owner: -
--

CREATE INDEX executor_live_state_idx ON workflow_control.executor USING btree (application_id) WHERE (state = ANY (ARRAY['CONNECTED'::text, 'DISCONNECTED'::text]));


--
-- Name: request_audit_application_idx; Type: INDEX; Schema: workflow_control; Owner: -
--

CREATE INDEX request_audit_application_idx ON workflow_control.request_audit USING btree (application_id, id);


--
-- Name: request_audit_retention_idx; Type: INDEX; Schema: workflow_control; Owner: -
--

CREATE INDEX request_audit_retention_idx ON workflow_control.request_audit USING btree (created_at);


--
-- Name: scheduled_task_run_retention_idx; Type: INDEX; Schema: workflow_control; Owner: -
--

CREATE INDEX scheduled_task_run_retention_idx ON workflow_control.scheduled_task_run USING btree (task, claimed_at);


--
-- Name: transport_request_deadline_idx; Type: INDEX; Schema: workflow_control; Owner: -
--

CREATE INDEX transport_request_deadline_idx ON workflow_control.transport_request USING btree (deadline);


--
-- Name: notifications dbos_notifications_trigger; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER dbos_notifications_trigger AFTER INSERT ON dbos.notifications FOR EACH ROW EXECUTE FUNCTION dbos.notifications_function();


--
-- Name: operation_outputs history_gc_child_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_child_guard BEFORE INSERT ON dbos.operation_outputs FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: notifications history_gc_payload_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_payload_guard BEFORE INSERT ON dbos.notifications FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: streams history_gc_payload_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_payload_guard BEFORE INSERT ON dbos.streams FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: workflow_events history_gc_payload_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_payload_guard BEFORE INSERT ON dbos.workflow_events FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: workflow_events_history history_gc_payload_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_payload_guard BEFORE INSERT ON dbos.workflow_events_history FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: workflow_input history_gc_payload_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_payload_guard BEFORE INSERT ON dbos.workflow_input FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: workflow_output history_gc_payload_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_payload_guard BEFORE INSERT ON dbos.workflow_output FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: workflow_status history_gc_resume_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_resume_guard BEFORE UPDATE ON dbos.workflow_status FOR EACH ROW WHEN (((old.completed_at IS NOT NULL) AND (new.completed_at IS NULL))) EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: workflow_status history_gc_status_guard; Type: TRIGGER; Schema: dbos; Owner: -
--

CREATE TRIGGER history_gc_status_guard BEFORE INSERT ON dbos.workflow_status FOR EACH ROW EXECUTE FUNCTION dbos.history_gc_guard();


--
-- Name: application application_guard_update; Type: TRIGGER; Schema: workflow_control; Owner: -
--

CREATE TRIGGER application_guard_update BEFORE UPDATE ON workflow_control.application FOR EACH ROW EXECUTE FUNCTION workflow_control.guard_application_update();


--
-- Name: executor executor_guard_update; Type: TRIGGER; Schema: workflow_control; Owner: -
--

CREATE TRIGGER executor_guard_update BEFORE UPDATE ON workflow_control.executor FOR EACH ROW EXECUTE FUNCTION workflow_control.guard_executor_update();


--
-- Name: notifications notifications_destination_uuid_fkey; Type: FK CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.notifications
    ADD CONSTRAINT notifications_destination_uuid_fkey FOREIGN KEY (destination_uuid) REFERENCES dbos.workflow_status(workflow_uuid) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: streams streams_workflow_uuid_fkey; Type: FK CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.streams
    ADD CONSTRAINT streams_workflow_uuid_fkey FOREIGN KEY (workflow_uuid) REFERENCES dbos.workflow_status(workflow_uuid) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: workflow_events_history workflow_events_history_workflow_uuid_fkey; Type: FK CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_events_history
    ADD CONSTRAINT workflow_events_history_workflow_uuid_fkey FOREIGN KEY (workflow_uuid) REFERENCES dbos.workflow_status(workflow_uuid) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: workflow_events workflow_events_workflow_uuid_fkey; Type: FK CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.workflow_events
    ADD CONSTRAINT workflow_events_workflow_uuid_fkey FOREIGN KEY (workflow_uuid) REFERENCES dbos.workflow_status(workflow_uuid) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: application_policy application_policy_application_id_fkey; Type: FK CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.application_policy
    ADD CONSTRAINT application_policy_application_id_fkey FOREIGN KEY (application_id) REFERENCES workflow_control.application(id);


--
-- Name: credential credential_application_id_fkey; Type: FK CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.credential
    ADD CONSTRAINT credential_application_id_fkey FOREIGN KEY (application_id) REFERENCES workflow_control.application(id);


--
-- Name: executor executor_fk_0; Type: FK CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.executor
    ADD CONSTRAINT executor_fk_0 FOREIGN KEY (application_id) REFERENCES workflow_control.application(id) ON DELETE RESTRICT;


--
-- Name: executor executor_owner_node_id_fkey; Type: FK CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.executor
    ADD CONSTRAINT executor_owner_node_id_fkey FOREIGN KEY (owner_node_id) REFERENCES workflow_control.control_node(id);


--
-- Name: request_audit request_audit_application_id_fkey; Type: FK CONSTRAINT; Schema: workflow_control; Owner: -
--

ALTER TABLE ONLY workflow_control.request_audit
    ADD CONSTRAINT request_audit_application_id_fkey FOREIGN KEY (application_id) REFERENCES workflow_control.application(id);


--
-- PostgreSQL database dump complete
--


