-- Up Migration

CREATE TABLE "project"."project_brand" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
  "project_id" uuid NOT NULL,
  "default_logo_media_id" uuid,
  "square_logo_media_id" uuid,
  "cover_image_media_id" uuid,
  "primary_color" varchar(7) DEFAULT '#1677FF' NOT NULL,
  "secondary_color" varchar(7) DEFAULT '#101112' NOT NULL,
  "slogan" varchar(255),
  "short_description" varchar(500),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "project_brand_primary_color_check" CHECK ("project"."project_brand"."primary_color" ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT "project_brand_secondary_color_check" CHECK ("project"."project_brand"."secondary_color" ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT "project_brand_slogan_not_blank_check" CHECK ("project"."project_brand"."slogan" IS NULL OR btrim("project"."project_brand"."slogan") <> ''),
  CONSTRAINT "project_brand_short_description_not_blank_check" CHECK ("project"."project_brand"."short_description" IS NULL OR btrim("project"."project_brand"."short_description") <> '')
);

CREATE UNIQUE INDEX "project_brand_project_unique" ON "project"."project_brand" USING btree ("project_id");
