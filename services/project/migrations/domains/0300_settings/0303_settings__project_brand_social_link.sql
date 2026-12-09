-- Up Migration

CREATE TABLE "project"."project_brand_social_link" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
  "project_id" uuid NOT NULL,
  "brand_id" uuid NOT NULL,
  "platform" varchar(32) NOT NULL,
  "url" text NOT NULL,
  "position" smallint DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "project_brand_social_link_platform_format_check" CHECK ("project"."project_brand_social_link"."platform" ~ '^[a-z][a-z0-9_-]{0,31}$'),
  CONSTRAINT "project_brand_social_link_url_check" CHECK ("project"."project_brand_social_link"."url" ~* '^https?://[^[:space:]]+$'),
  CONSTRAINT "project_brand_social_link_position_check" CHECK ("project"."project_brand_social_link"."position" >= 0),
  CONSTRAINT "project_brand_social_link_brand_id_project_brand_id_fk" FOREIGN KEY ("brand_id") REFERENCES "project"."project_brand" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX "project_brand_social_link_platform_unique" ON "project"."project_brand_social_link" USING btree ("brand_id", "platform");

CREATE INDEX "project_brand_social_link_project_position_idx" ON "project"."project_brand_social_link" USING btree ("project_id", "position", "id");
