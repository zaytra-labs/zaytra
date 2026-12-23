-- Up Migration

CREATE TABLE "media"."asset_groups" (
  "id" uuid PRIMARY KEY NOT NULL,
  "owner_type" varchar(50) NOT NULL,
  "owner_id" varchar(255) NOT NULL,
  "organization_id" uuid,
  "closing" boolean DEFAULT false NOT NULL,
  CONSTRAINT owner_binding CHECK (
    (owner_type='project' AND organization_id IS NOT NULL AND organization_id::text<>owner_id) OR
    (owner_type='organization' AND organization_id IS NOT NULL AND organization_id::text=owner_id) OR
    (owner_type='user_profile' AND organization_id IS NULL)
  ),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX "idx_asset_groups_owner" ON "media"."asset_groups" USING btree ("owner_type", "owner_id");

CREATE INDEX "idx_asset_groups_owner_type" ON "media"."asset_groups" USING btree ("owner_type");
