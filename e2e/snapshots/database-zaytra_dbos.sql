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
-- Name: workflow_runtime; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA workflow_runtime;


--
-- Name: enqueue_workflow(text, text, json[], json, text, text, text, text, bigint, bigint, text, integer, text, text, text, bigint, text, text, text); Type: FUNCTION; Schema: dbos; Owner: -
--

CREATE FUNCTION dbos.enqueue_workflow(workflow_name text, queue_name text, positional_args json[] DEFAULT ARRAY[]::json[], named_args json DEFAULT '{}'::json, class_name text DEFAULT NULL::text, config_name text DEFAULT NULL::text, workflow_id text DEFAULT NULL::text, app_version text DEFAULT NULL::text, timeout_ms bigint DEFAULT NULL::bigint, deadline_epoch_ms bigint DEFAULT NULL::bigint, deduplication_id text DEFAULT NULL::text, priority integer DEFAULT NULL::integer, queue_partition_key text DEFAULT NULL::text, authenticated_user text DEFAULT NULL::text, authenticated_roles text DEFAULT NULL::text, delay_until_epoch_ms bigint DEFAULT NULL::bigint, application_name text DEFAULT NULL::text, object_name text DEFAULT NULL::text, object_id text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
DECLARE
    v_workflow_id TEXT;
    v_serialized_inputs TEXT;
    v_owner_xid TEXT;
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
    IF (object_name IS NULL) != (object_id IS NULL) THEN
        RAISE EXCEPTION 'object_name and object_id must be given together';
    END IF;
    IF object_name = '' OR object_id = '' THEN
        RAISE EXCEPTION 'object_name and object_id cannot be empty strings';
    END IF;
    IF object_name IS NOT NULL AND (class_name IS NOT NULL OR config_name IS NOT NULL) THEN
        RAISE EXCEPTION 'object_name and object_id cannot be combined with class_name or config_name';
    END IF;

    v_workflow_id := COALESCE(workflow_id, gen_random_uuid()::TEXT);
    v_owner_xid := gen_random_uuid()::TEXT;
    v_priority := COALESCE(priority, 0);
    v_serialized_inputs := json_build_object(
        'positionalArgs', positional_args,
        'namedArgs', named_args
    )::TEXT;
    v_status := CASE WHEN delay_until_epoch_ms IS NULL THEN 'ENQUEUED' ELSE 'DELAYED' END;

    INSERT INTO "dbos".workflow_status (
        workflow_uuid, status,
        name, class_name, config_name,
        queue_name, deduplication_id, priority, queue_partition_key,
        application_version,
        recovery_attempts,
        workflow_timeout_ms, workflow_deadline_epoch_ms,
        parent_workflow_id, owner_xid, serialization,
        authenticated_user, authenticated_roles,
        delay_until_epoch_ms, application_name,
        object_name, object_id
    ) VALUES (
        v_workflow_id, v_status,
        workflow_name, class_name, config_name,
        queue_name, deduplication_id, v_priority, queue_partition_key,
        app_version,
        v_recovery_attempts,
        timeout_ms, deadline_epoch_ms,
        NULL, v_owner_xid, 'portable_json',
        authenticated_user, authenticated_roles,
        delay_until_epoch_ms, application_name,
        object_name, object_id
    )
    ON CONFLICT (workflow_uuid)
    DO UPDATE SET
        updated_at = EXCLUDED.updated_at;

    INSERT INTO "dbos".workflow_input (
        workflow_uuid, inputs
    ) VALUES (
        v_workflow_id, v_serialized_inputs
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
          IF TG_TABLE_NAME = 'workflow_status' THEN child := NEW.forked_from; END IF;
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
            UPDATE "dbos".workflow_status
            -- Status is tested in SET, not WHERE, so the planner cannot scan idx_workflow_status_suspended.
            SET delay_until_epoch_ms = CASE WHEN status = 'SUSPENDED' THEN 0 ELSE delay_until_epoch_ms END
            WHERE workflow_uuid = destination_id
                AND suspend_key = v_topic;
        EXCEPTION
            WHEN foreign_key_violation THEN
                RAISE EXCEPTION 'DBOS non-existent workflow'
                   USING DETAIL = format('Destination workflow %s does not exist', destination_id),
                        ERRCODE = 'foreign_key_violation';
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
-- Name: durable_object_state; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.durable_object_state (
    application_name text NOT NULL,
    object_name text NOT NULL,
    object_id text NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    serialization text,
    updated_at bigint DEFAULT ((EXTRACT(epoch FROM clock_timestamp()) * 1000.0))::bigint NOT NULL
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
-- Name: external_objects; Type: TABLE; Schema: dbos; Owner: -
--

CREATE TABLE dbos.external_objects (
    object_key text NOT NULL,
    store_id text NOT NULL,
    workflow_uuid text NOT NULL,
    created_at bigint NOT NULL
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
    consumed boolean DEFAULT false NOT NULL,
    consumed_by_function_id integer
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
    partition_rate_limit_period_sec double precision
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
    retention_timestamp bigint DEFAULT ((EXTRACT(epoch FROM clock_timestamp()) * 1000.0))::bigint NOT NULL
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
    application_name text,
    object_name text,
    object_id text,
    queue_partition_key text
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
    created_at bigint DEFAULT ((EXTRACT(epoch FROM clock_timestamp()) * 1000.0))::bigint NOT NULL,
    updated_at bigint DEFAULT ((EXTRACT(epoch FROM clock_timestamp()) * 1000.0))::bigint NOT NULL,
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
    application_name text,
    creator_xid text,
    suspend_key text,
    archive_pending boolean,
    result_waiter_ids text[],
    object_name text,
    object_id text
);


--
-- Name: command_window; Type: TABLE; Schema: workflow_runtime; Owner: -
--

CREATE TABLE workflow_runtime.command_window (
    application text NOT NULL,
    semantic_key text NOT NULL,
    first_ms bigint NOT NULL,
    expires_ms bigint NOT NULL,
    command_id text NOT NULL,
    request_hash text NOT NULL,
    source_service text,
    scope jsonb NOT NULL,
    state text NOT NULL,
    CONSTRAINT command_window_check CHECK ((expires_ms > first_ms)),
    CONSTRAINT command_window_state_check CHECK ((state = ANY (ARRAY['reserved'::text, 'accepted'::text])))
);


--
-- Name: executor_observation; Type: TABLE; Schema: workflow_runtime; Owner: -
--

CREATE TABLE workflow_runtime.executor_observation (
    deployment text NOT NULL,
    system_schema text NOT NULL,
    application text NOT NULL,
    executor_id text NOT NULL,
    version text NOT NULL,
    observed_at timestamp with time zone NOT NULL
);


--
-- Name: integration_admission; Type: TABLE; Schema: workflow_runtime; Owner: -
--

CREATE TABLE workflow_runtime.integration_admission (
    dispatcher text NOT NULL,
    request_hash text NOT NULL,
    workflow_id text NOT NULL,
    enqueued_at timestamp with time zone,
    claimed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    settled_at timestamp with time zone
);


--
-- Name: scheduled_task_run; Type: TABLE; Schema: workflow_runtime; Owner: -
--

CREATE TABLE workflow_runtime.scheduled_task_run (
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
-- Name: durable_object_state durable_object_state_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.durable_object_state
    ADD CONSTRAINT durable_object_state_pkey PRIMARY KEY (application_name, object_name, object_id, key);


--
-- Name: event_dispatch_kv event_dispatch_kv_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.event_dispatch_kv
    ADD CONSTRAINT event_dispatch_kv_pkey PRIMARY KEY (service_name, workflow_fn_name, key);


--
-- Name: external_objects external_objects_pkey; Type: CONSTRAINT; Schema: dbos; Owner: -
--

ALTER TABLE ONLY dbos.external_objects
    ADD CONSTRAINT external_objects_pkey PRIMARY KEY (store_id, object_key);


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
-- Name: command_window command_window_application_semantic_key_first_ms_key; Type: CONSTRAINT; Schema: workflow_runtime; Owner: -
--

ALTER TABLE ONLY workflow_runtime.command_window
    ADD CONSTRAINT command_window_application_semantic_key_first_ms_key UNIQUE (application, semantic_key, first_ms);


--
-- Name: command_window command_window_pkey; Type: CONSTRAINT; Schema: workflow_runtime; Owner: -
--

ALTER TABLE ONLY workflow_runtime.command_window
    ADD CONSTRAINT command_window_pkey PRIMARY KEY (application, command_id);


--
-- Name: executor_observation executor_observation_pkey; Type: CONSTRAINT; Schema: workflow_runtime; Owner: -
--

ALTER TABLE ONLY workflow_runtime.executor_observation
    ADD CONSTRAINT executor_observation_pkey PRIMARY KEY (deployment, system_schema, application, executor_id, version);


--
-- Name: integration_admission integration_admission_pkey; Type: CONSTRAINT; Schema: workflow_runtime; Owner: -
--

ALTER TABLE ONLY workflow_runtime.integration_admission
    ADD CONSTRAINT integration_admission_pkey PRIMARY KEY (dispatcher);


--
-- Name: integration_admission integration_admission_workflow_id_key; Type: CONSTRAINT; Schema: workflow_runtime; Owner: -
--

ALTER TABLE ONLY workflow_runtime.integration_admission
    ADD CONSTRAINT integration_admission_workflow_id_key UNIQUE (workflow_id);


--
-- Name: scheduled_task_run scheduled_task_run_pkey; Type: CONSTRAINT; Schema: workflow_runtime; Owner: -
--

ALTER TABLE ONLY workflow_runtime.scheduled_task_run
    ADD CONSTRAINT scheduled_task_run_pkey PRIMARY KEY (task, scope, bucket);


--
-- Name: idx_application_versions_owner_timestamp; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_application_versions_owner_timestamp ON dbos.application_versions USING btree (application_name, version_timestamp DESC);


--
-- Name: idx_application_versions_timestamp; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_application_versions_timestamp ON dbos.application_versions USING btree (version_timestamp DESC);


--
-- Name: idx_external_objects_store_created_at; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_external_objects_store_created_at ON dbos.external_objects USING btree (store_id, created_at);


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
-- Name: idx_workflow_status_archive_pending; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_archive_pending ON dbos.workflow_status USING btree (application_name, completed_at, workflow_uuid) WHERE (archive_pending IS TRUE);


--
-- Name: idx_workflow_status_attributes; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_attributes ON dbos.workflow_status USING gin (attributes) WHERE (attributes IS NOT NULL);


--
-- Name: idx_workflow_status_completed_at; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_completed_at ON dbos.workflow_status USING btree (completed_at) WHERE (completed_at IS NOT NULL);


--
-- Name: idx_workflow_status_deadline_v2; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_deadline_v2 ON dbos.workflow_status USING btree (workflow_deadline_epoch_ms) WHERE ((status = ANY (ARRAY['ENQUEUED'::text, 'PENDING'::text, 'DELAYED'::text, 'SUSPENDED'::text])) AND (workflow_deadline_epoch_ms IS NOT NULL));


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
-- Name: idx_workflow_status_object; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_object ON dbos.workflow_status USING btree (object_name, created_at) INCLUDE (application_name) WHERE (object_name IS NOT NULL);


--
-- Name: idx_workflow_status_object_id; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_object_id ON dbos.workflow_status USING btree (object_id, created_at) INCLUDE (application_name) WHERE (object_id IS NOT NULL);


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
-- Name: idx_workflow_status_suspended; Type: INDEX; Schema: dbos; Owner: -
--

CREATE INDEX idx_workflow_status_suspended ON dbos.workflow_status USING btree (delay_until_epoch_ms) WHERE (status = 'SUSPENDED'::text);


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
-- Name: command_window_expiry; Type: INDEX; Schema: workflow_runtime; Owner: -
--

CREATE INDEX command_window_expiry ON workflow_runtime.command_window USING btree (application, semantic_key, expires_ms);


--
-- Name: integration_outstanding; Type: INDEX; Schema: workflow_runtime; Owner: -
--

CREATE INDEX integration_outstanding ON workflow_runtime.integration_admission USING btree (workflow_id) WHERE (settled_at IS NULL);


--
-- Name: scheduled_task_run_retention_idx; Type: INDEX; Schema: workflow_runtime; Owner: -
--

CREATE INDEX scheduled_task_run_retention_idx ON workflow_runtime.scheduled_task_run USING btree (task, claimed_at);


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
-- PostgreSQL database dump complete
--


