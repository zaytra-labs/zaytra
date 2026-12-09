-- Up Migration

CREATE TABLE "project"."locale" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
  "project_id" uuid NOT NULL,
  "code" "project"."locale_code" NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);

CREATE UNIQUE INDEX "locale_project_code_unique" ON "project"."locale" USING btree ("project_id", "code");

CREATE INDEX "idx_locale_project_id" ON "project"."locale" USING btree ("project_id");

CREATE INDEX "idx_locale_project_active" ON "project"."locale" USING btree ("project_id", "is_active");
