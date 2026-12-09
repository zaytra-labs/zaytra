-- Up Migration

CREATE TABLE "project"."project_phone" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
  "project_id" uuid NOT NULL,
  "phone_number" varchar(16) NOT NULL,
  "position" smallint DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "project_phone_number_e164_check" CHECK ("project"."project_phone"."phone_number" ~ '^[+][1-9][0-9]{1,14}$'),
  CONSTRAINT "project_phone_position_check" CHECK ("project"."project_phone"."position" >= 0)
);

CREATE UNIQUE INDEX "project_phone_project_number_unique" ON "project"."project_phone" USING btree ("project_id", "phone_number");

CREATE INDEX "project_phone_project_position_idx" ON "project"."project_phone" USING btree ("project_id", "position", "id");
