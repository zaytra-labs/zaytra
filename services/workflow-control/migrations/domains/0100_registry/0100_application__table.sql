-- Up Migration

CREATE TABLE "workflow_control"."application" (
  "id" uuid NOT NULL,
  "name" text NOT NULL,
  "environment" text NOT NULL,
  "database_ref" text NOT NULL,
  "system_schema" text NOT NULL DEFAULT 'dbos',
  "enabled" boolean NOT NULL DEFAULT true,
  "executor_timeout_seconds" integer NOT NULL DEFAULT 60,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "application_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "application_unique_0" UNIQUE ("environment", "database_ref", "system_schema", "name"),
  CONSTRAINT "application_timeout_positive" CHECK (executor_timeout_seconds > 0),
  CONSTRAINT "application_identity_nonempty" CHECK (btrim(name) <> '' AND btrim(environment) <> '' AND btrim(database_ref) <> '' AND btrim(system_schema) <> '')
);

-- Changing the DBOS source requires a separate application record.
CREATE FUNCTION "workflow_control"."guard_application_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.name, NEW.environment, NEW.database_ref, NEW.system_schema, NEW.created_at)
     IS DISTINCT FROM
     ROW(OLD.id, OLD.name, OLD.environment, OLD.database_ref, OLD.system_schema, OLD.created_at) THEN
    RAISE EXCEPTION 'Application identity is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "application_guard_update"
BEFORE UPDATE ON "workflow_control"."application"
FOR EACH ROW EXECUTE FUNCTION "workflow_control"."guard_application_update"();
