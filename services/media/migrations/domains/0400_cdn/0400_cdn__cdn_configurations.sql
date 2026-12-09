-- Up Migration

CREATE TABLE "media"."cdn_configurations" (
  "id" uuid PRIMARY KEY NOT NULL,
  "asset_group_id" uuid NOT NULL,
  "name" varchar(128) NOT NULL,
  "provider" varchar(64) NOT NULL,
  "base_url" text NOT NULL,
  "path_prefix" text DEFAULT '' NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "is_default" boolean DEFAULT false NOT NULL,
  "signing_mode" varchar(32) DEFAULT 'NONE' NOT NULL,
  "secret_ref" text,
  "transform_strategy" varchar(64) DEFAULT 'NONE' NOT NULL,
  "url_template" text,
  "provider_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "transform_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "cdn_configurations_asset_group_id_asset_groups_id_fk" FOREIGN KEY ("asset_group_id") REFERENCES "media"."asset_groups" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX "idx_cdn_configurations_name" ON "media"."cdn_configurations" USING btree ("asset_group_id", "name");

CREATE UNIQUE INDEX "idx_cdn_configurations_default" ON "media"."cdn_configurations" USING btree ("asset_group_id") WHERE enabled = true AND is_default = true;

CREATE INDEX "idx_cdn_configurations_provider" ON "media"."cdn_configurations" USING btree ("asset_group_id", "provider");
