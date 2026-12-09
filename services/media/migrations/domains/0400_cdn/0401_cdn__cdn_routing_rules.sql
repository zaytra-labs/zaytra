-- Up Migration

CREATE TABLE "media"."cdn_routing_rules" (
  "id" uuid PRIMARY KEY NOT NULL,
  "asset_group_id" uuid NOT NULL,
  "cdn_configuration_id" uuid NOT NULL,
  "name" varchar(128) NOT NULL,
  "priority" integer DEFAULT 0 NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "transform_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "cdn_routing_rules_asset_group_id_asset_groups_id_fk" FOREIGN KEY ("asset_group_id") REFERENCES "media"."asset_groups" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "cdn_routing_rules_cdn_configuration_id_cdn_configurations_id_fk" FOREIGN KEY ("cdn_configuration_id") REFERENCES "media"."cdn_configurations" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX "idx_cdn_routing_rules_name" ON "media"."cdn_routing_rules" USING btree ("asset_group_id", "name");

CREATE INDEX "idx_cdn_routing_rules_priority" ON "media"."cdn_routing_rules" USING btree ("asset_group_id", "priority") WHERE enabled = true;

CREATE INDEX "idx_cdn_routing_rules_configuration" ON "media"."cdn_routing_rules" USING btree ("cdn_configuration_id");
