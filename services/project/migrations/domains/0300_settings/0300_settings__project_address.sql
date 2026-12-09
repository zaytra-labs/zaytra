-- Up Migration

CREATE TABLE "project"."project_address" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
  "project_id" uuid NOT NULL,
  "company_name" varchar(255),
  "country_code" varchar(2) NOT NULL,
  "address_line_1" varchar(255),
  "address_line_2" varchar(255),
  "city" varchar(128),
  "administrative_area" varchar(128),
  "postal_code" varchar(32),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "project_address_country_code_format_check" CHECK ("project"."project_address"."country_code" ~ '^[A-Z]{2}$'),
  CONSTRAINT "project_address_company_name_not_blank_check" CHECK ("project"."project_address"."company_name" IS NULL OR btrim("project"."project_address"."company_name") <> ''),
  CONSTRAINT "project_address_line_1_not_blank_check" CHECK ("project"."project_address"."address_line_1" IS NULL OR btrim("project"."project_address"."address_line_1") <> ''),
  CONSTRAINT "project_address_line_2_not_blank_check" CHECK ("project"."project_address"."address_line_2" IS NULL OR btrim("project"."project_address"."address_line_2") <> ''),
  CONSTRAINT "project_address_city_not_blank_check" CHECK ("project"."project_address"."city" IS NULL OR btrim("project"."project_address"."city") <> ''),
  CONSTRAINT "project_address_administrative_area_not_blank_check" CHECK ("project"."project_address"."administrative_area" IS NULL OR btrim("project"."project_address"."administrative_area") <> ''),
  CONSTRAINT "project_address_postal_code_not_blank_check" CHECK ("project"."project_address"."postal_code" IS NULL OR btrim("project"."project_address"."postal_code") <> '')
);

CREATE UNIQUE INDEX "project_address_project_unique" ON "project"."project_address" USING btree ("project_id");
