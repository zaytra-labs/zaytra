CREATE SCHEMA IF NOT EXISTS "audit";

CREATE TYPE "audit"."audit_action" AS ENUM (
  'CREATE', 'UPDATE', 'DELETE'
);

CREATE TYPE "audit"."audit_actor_type" AS ENUM (
  'USER', 'SERVICE', 'SYSTEM'
);

CREATE TYPE "audit"."audit_operation_action" AS ENUM (
  'CREATE', 'UPDATE', 'DELETE', 'MOVE', 'LINK', 'UNLINK'
);

CREATE TABLE "audit"."audit_entries" (
  "event_id" text PRIMARY KEY,
  "organization_id" text NOT NULL,
  "scope_type" text NOT NULL,
  "project_id" text,
  "command_id" text NOT NULL,
  "group_id" text NOT NULL,
  CONSTRAINT audit_entries_scope CHECK (
    (scope_type = 'ORGANIZATION' AND project_id IS NULL) OR
    (scope_type = 'PROJECT' AND project_id IS NOT NULL AND project_id <> '')
  ),
  "origin" text NOT NULL DEFAULT 'organization',
  "event_sequence" integer NOT NULL,
  "event_type" varchar(128) NOT NULL,
  "subject_type" text NOT NULL,
  "subject_id" text NOT NULL,
  "aggregate_type" varchar(64) NOT NULL,
  "aggregate_id" text NOT NULL,
  "action" "audit"."audit_action" NOT NULL,
  "command" varchar(128) NOT NULL,
  "actor_type" "audit"."audit_actor_type" NOT NULL,
  "actor_id" text,
  "source_service" varchar(64) NOT NULL,
  "parent_workflow_id" text,
  "correlation_id" text NOT NULL,
  "schema_version" smallint NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "history_at" timestamptz NOT NULL,
  "recorded_at" timestamptz NOT NULL DEFAULT now(),
  "retention_until" timestamptz,
  "applications" jsonb NOT NULL,
  CONSTRAINT audit_entries_fact_unique UNIQUE (organization_id, source_service, command, command_id, group_id),
  "record_digest" varchar(64) NOT NULL,
  CONSTRAINT "audit_entries_event_sequence_positive" CHECK ("event_sequence" > 0),
  CONSTRAINT "audit_entries_schema_version_positive" CHECK ("schema_version" > 0),
  CONSTRAINT "audit_entries_actor_identity" CHECK (
    ("actor_type" = 'USER' AND "actor_id" IS NOT NULL)
    OR "actor_type" <> 'USER'
  ),
  CONSTRAINT "audit_entries_subject_aggregate_type_match"
    CHECK ("subject_type" = "aggregate_type"),
  CONSTRAINT "audit_entries_subject_sequence_unique" UNIQUE (
    "organization_id","origin", "subject_type", "subject_id", "event_sequence"
  ),
  CONSTRAINT "audit_entries_event_organization_unique" UNIQUE (
    "event_id", "organization_id"
  )
);

CREATE TABLE "audit"."audit_operations" (
  "event_id" text NOT NULL REFERENCES "audit"."audit_entries" ("event_id") ON DELETE RESTRICT,
  "position" integer NOT NULL,
  "operation_type" varchar(128) NOT NULL,
  "action" "audit"."audit_operation_action" NOT NULL,
  "target_type" varchar(64),
  "target_id" text,
  "changes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT "audit_operations_position_non_negative" CHECK ("position" >= 0),
  CONSTRAINT "audit_operations_target_identity" CHECK (
    ("target_type" IS NULL AND "target_id" IS NULL)
    OR ("target_type" IS NOT NULL AND "target_id" IS NOT NULL)
  ),
  PRIMARY KEY ("event_id", "position")
);

CREATE TABLE "audit"."audit_targets" (
  "event_id" text NOT NULL,
  "organization_id" text NOT NULL,
  "target_type" varchar(64) NOT NULL,
  "target_id" text NOT NULL,
  CONSTRAINT "audit_targets_entry_organization_fk" FOREIGN KEY (
    "event_id", "organization_id"
  ) REFERENCES "audit"."audit_entries" ("event_id", "organization_id") ON DELETE RESTRICT,
  PRIMARY KEY ("event_id", "target_type", "target_id")
);

CREATE FUNCTION "audit"."reject_append_only_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Audit table % is append-only; % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$function$;

CREATE TRIGGER "audit_entries_append_only"
BEFORE UPDATE OR DELETE ON "audit"."audit_entries"
FOR EACH ROW EXECUTE FUNCTION "audit"."reject_append_only_mutation"();

CREATE TRIGGER "audit_operations_append_only"
BEFORE UPDATE OR DELETE ON "audit"."audit_operations"
FOR EACH ROW EXECUTE FUNCTION "audit"."reject_append_only_mutation"();

CREATE TRIGGER "audit_targets_append_only"
BEFORE UPDATE OR DELETE ON "audit"."audit_targets"
FOR EACH ROW EXECUTE FUNCTION "audit"."reject_append_only_mutation"();

CREATE INDEX "audit_entries_project_timeline_idx"
  ON "audit"."audit_entries" ("organization_id", "project_id", "history_at" DESC, "event_id");

CREATE INDEX "audit_entries_aggregate_timeline_idx"
  ON "audit"."audit_entries" (
    "organization_id", "aggregate_type", "aggregate_id", "history_at" DESC, "event_id"
  );

CREATE INDEX "audit_entries_actor_timeline_idx"
  ON "audit"."audit_entries" ("organization_id", "actor_type", "actor_id", "history_at" DESC);

CREATE INDEX "audit_targets_timeline_idx"
  ON "audit"."audit_targets" ("organization_id", "target_type", "target_id", "event_id");

CREATE TABLE "audit"."audit_comments" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "organization_id" text NOT NULL,
  "project_id" text NOT NULL,
  "entity_type" varchar(64) NOT NULL,
  "entity_id" text NOT NULL,
  "author_user_id" text NOT NULL,
  "message" text NOT NULL,
  "client_mutation_id" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "audit_comments_message_length"
    CHECK (length(btrim("message")) BETWEEN 1 AND 5000),
  CONSTRAINT "audit_comments_mutation_unique"
    UNIQUE ("organization_id", "project_id", "client_mutation_id")
);

CREATE INDEX "audit_comments_entity_timeline_idx"
  ON "audit"."audit_comments" (
    "organization_id", "project_id", "entity_type", "entity_id", "created_at" DESC, "id"
  );

CREATE TRIGGER "audit_comments_append_only"
BEFORE UPDATE OR DELETE ON "audit"."audit_comments"
FOR EACH ROW EXECUTE FUNCTION "audit"."reject_append_only_mutation"();

CREATE INDEX audit_entries_organization_history ON audit.audit_entries
  (organization_id, history_at DESC, event_id) WHERE project_id IS NULL;

CREATE INDEX audit_entries_trace ON audit.audit_entries
  (organization_id, project_id, correlation_id, history_at DESC, event_id);

CREATE TRIGGER audit_entries_no_truncate BEFORE TRUNCATE ON audit.audit_entries
FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();

CREATE TRIGGER audit_operations_no_truncate BEFORE TRUNCATE ON audit.audit_operations
FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();

CREATE TRIGGER audit_targets_no_truncate BEFORE TRUNCATE ON audit.audit_targets
FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();

CREATE TRIGGER audit_comments_no_truncate BEFORE TRUNCATE ON audit.audit_comments
FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();

CREATE TABLE audit.platform_audit_entries (
  instance_id text NOT NULL CHECK (instance_id <> ''),
  caller text NOT NULL,
  action_id text NOT NULL,
  fact jsonb,
  CHECK ((fact IS NULL AND action_id NOT LIKE 'fact:%') OR (fact IS NOT NULL AND action_id LIKE 'fact:%')),
  CHECK (project_id IS NULL OR organization_id IS NOT NULL),
  digest text NOT NULL,
  actor_id text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('OPERATOR','TENANT','SYSTEM')),
  source text NOT NULL CHECK (source IN ('OPERATOR','TENANT','SYSTEM')),
  role_snapshot jsonb NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  reason text NOT NULL,
  result text NOT NULL CHECK (result IN ('ALLOWED','DENIED','FAILED')),
  organization_id text,
  project_id text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  retain_until timestamptz NOT NULL DEFAULT now() + interval '400 days',
  PRIMARY KEY (instance_id, caller, action_id)
);
CREATE UNIQUE INDEX platform_fact_event ON audit.platform_audit_entries ((fact->>'eventId')) WHERE fact IS NOT NULL;
CREATE UNIQUE INDEX platform_fact_subject_sequence ON audit.platform_audit_entries
  (instance_id, (fact->>'subjectType'), (fact->>'subjectId'), (fact->>'eventSequence')) WHERE fact IS NOT NULL;
CREATE INDEX platform_audit_retention ON audit.platform_audit_entries(retain_until);
CREATE TRIGGER platform_audit_immutable BEFORE UPDATE OR TRUNCATE ON audit.platform_audit_entries
  FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_append_only_mutation();
CREATE TRIGGER platform_audit_retention BEFORE DELETE ON audit.platform_audit_entries
  FOR EACH ROW WHEN (OLD.retain_until > now()) EXECUTE FUNCTION audit.reject_append_only_mutation();
