-- Up Migration

CREATE TABLE "project"."project" (
  "id" uuid PRIMARY KEY NOT NULL,
  "organization_id" uuid NOT NULL,
  "external_system" varchar(64),
  "external_id" varchar(255),
  "name" varchar(63) NOT NULL,
  "display_name" varchar(255) NOT NULL,
  "status" "project"."project_status" DEFAULT 'active' NOT NULL,
  "timezone" varchar(64) DEFAULT 'UTC' NOT NULL,
  "email" varchar(255),
  "default_locale" "project"."locale_code" NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "project_name_format_check" CHECK ("project"."project"."name" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT "project_display_name_not_blank_check" CHECK (btrim("project"."project"."display_name") <> ''),
  CONSTRAINT "project_timezone_not_blank_check" CHECK (btrim("project"."project"."timezone") <> ''),
  CONSTRAINT "project_email_not_blank_check" CHECK ("project"."project"."email" IS NULL OR btrim("project"."project"."email") <> ''),
  CONSTRAINT "project_external_identity_pair_check" CHECK (("project"."project"."external_system" IS NULL) = ("project"."project"."external_id" IS NULL))
);

CREATE UNIQUE INDEX "project_name_key" ON "project"."project" USING btree ("name") WHERE "project"."project"."deleted_at" IS NULL;

CREATE INDEX "idx_project_status" ON "project"."project" USING btree ("status");

CREATE INDEX "idx_project_created_at" ON "project"."project" USING btree ("created_at");

CREATE INDEX "idx_project_deleted_at" ON "project"."project" USING btree ("deleted_at") WHERE deleted_at IS NOT NULL;

CREATE UNIQUE INDEX "project_external_identity_key" ON "project"."project" USING btree ("external_system", "external_id") WHERE "project"."project"."external_system" IS NOT NULL AND "project"."project"."external_id" IS NOT NULL AND "project"."project"."deleted_at" IS NULL;

CREATE INDEX "idx_project_organization" ON "project"."project" USING btree ("organization_id");
