-- Up Migration

CREATE TABLE "media"."bucket_rotation_log" (
  "id" uuid PRIMARY KEY NOT NULL,
  "project_id" uuid NOT NULL,
  "old_bucket_id" uuid,
  "new_bucket_id" uuid,
  "reason" varchar(64) NOT NULL,
  "details" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "bucket_rotation_log_old_bucket_id_buckets_id_fk" FOREIGN KEY ("old_bucket_id") REFERENCES "media"."buckets" ("id") ON DELETE SET NULL ON UPDATE NO ACTION,
  CONSTRAINT "bucket_rotation_log_new_bucket_id_buckets_id_fk" FOREIGN KEY ("new_bucket_id") REFERENCES "media"."buckets" ("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

CREATE INDEX "idx_bucket_rotation_log_project" ON "media"."bucket_rotation_log" USING btree ("project_id", "created_at" DESC);
