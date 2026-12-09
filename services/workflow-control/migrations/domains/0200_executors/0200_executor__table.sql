-- Up Migration

CREATE TABLE "workflow_control"."executor" (
  "application_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "executor_id" text NOT NULL,
  "application_version" text NOT NULL,
  "runtime" text NOT NULL,
  "instance" text NOT NULL,
  "state" text NOT NULL DEFAULT 'CONNECTED',
  "capabilities" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "registered_at" timestamp with time zone NOT NULL DEFAULT now(),
  "last_heartbeat_at" timestamp with time zone NOT NULL DEFAULT now(),
  "disconnected_at" timestamp with time zone,
  "retired_at" timestamp with time zone,
  CONSTRAINT "executor_pkey" PRIMARY KEY ("application_id", "id"),
  CONSTRAINT "executor_id_unique" UNIQUE ("id"),
  CONSTRAINT "executor_identity_unique" UNIQUE ("application_id", "id", "executor_id"),
  CONSTRAINT "executor_fk_0" FOREIGN KEY ("application_id") REFERENCES "workflow_control"."application" ("id") ON DELETE RESTRICT,
  CONSTRAINT "executor_state_valid" CHECK (state IN ('CONNECTED', 'DISCONNECTED', 'DEAD', 'RETIRED')),
  CONSTRAINT "executor_retirement_valid" CHECK ((state = 'RETIRED') = (retired_at IS NOT NULL)),
  CONSTRAINT "executor_capabilities_object" CHECK (jsonb_typeof(capabilities) = 'object'),
  CONSTRAINT "executor_heartbeat_order" CHECK (last_heartbeat_at >= registered_at),
  CONSTRAINT "executor_identity_nonempty" CHECK (btrim(executor_id) <> '' AND btrim(application_version) <> '' AND btrim(runtime) <> '' AND btrim(instance) <> '')
);

CREATE UNIQUE INDEX "executor_live_identity_idx" ON "workflow_control"."executor" ("application_id", "executor_id") WHERE retired_at IS NULL;

CREATE INDEX "executor_heartbeat_idx" ON "workflow_control"."executor" ("application_id", "last_heartbeat_at") WHERE state IN ('CONNECTED', 'DISCONNECTED');

-- The operation history must keep describing the original process.
CREATE FUNCTION "workflow_control"."guard_executor_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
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

CREATE TRIGGER "executor_guard_update"
BEFORE UPDATE ON "workflow_control"."executor"
FOR EACH ROW EXECUTE FUNCTION "workflow_control"."guard_executor_update"();
