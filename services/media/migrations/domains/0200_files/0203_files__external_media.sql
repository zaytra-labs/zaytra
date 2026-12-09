-- Up Migration

CREATE TABLE "media"."external_media" (
  "file_id" uuid PRIMARY KEY NOT NULL,
  "asset_group_id" uuid NOT NULL,
  "external_id" varchar(255) NOT NULL,
  "provider_meta" jsonb,
  CONSTRAINT "external_media_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "media"."files" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "external_media_asset_group_id_asset_groups_id_fk" FOREIGN KEY ("asset_group_id") REFERENCES "media"."asset_groups" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX "idx_external_media_external_id" ON "media"."external_media" USING btree ("asset_group_id", "external_id");

CREATE INDEX "idx_external_media_asset_group" ON "media"."external_media" USING btree ("asset_group_id");
