-- Up Migration

CREATE TABLE "media"."asset_groups" (
  "id" uuid PRIMARY KEY NOT NULL,
  "owner_type" varchar(50) NOT NULL,
  "owner_id" varchar(255) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX "idx_asset_groups_owner" ON "media"."asset_groups" USING btree ("owner_type", "owner_id");

CREATE INDEX "idx_asset_groups_owner_type" ON "media"."asset_groups" USING btree ("owner_type");
