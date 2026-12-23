-- Up Migration

CREATE TABLE "media"."s3_objects" (
  "file_id" uuid PRIMARY KEY NOT NULL,
  "asset_group_id" uuid NOT NULL,
  "bucket_id" uuid NOT NULL,
  "object_key" varchar(1024) NOT NULL,
  "etag" varchar(64),
  "storage_class" varchar(32) DEFAULT 'STANDARD' NOT NULL,
  CONSTRAINT "s3_objects_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "media"."files" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "s3_objects_asset_group_id_asset_groups_id_fk" FOREIGN KEY ("asset_group_id") REFERENCES "media"."asset_groups" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "s3_objects_bucket_id_buckets_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "media"."buckets" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX "idx_s3_objects_key" ON "media"."s3_objects" USING btree ("bucket_id", "object_key");

CREATE INDEX "idx_s3_objects_bucket" ON "media"."s3_objects" USING btree ("bucket_id");

CREATE INDEX "idx_s3_objects_asset_group" ON "media"."s3_objects" USING btree ("asset_group_id");
