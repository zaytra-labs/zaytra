-- Up Migration

CREATE TABLE "media"."upload_sessions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "project_id" uuid NOT NULL,
  "bucket_id" uuid NOT NULL,
  "object_key" varchar(1024) NOT NULL,
  "original_name" varchar(255),
  "mime_type" varchar(127),
  "total_size_bytes" bigint NOT NULL,
  "uploaded_bytes" bigint DEFAULT 0 NOT NULL,
  "multipart_upload_id" varchar(255),
  "status" varchar(32) DEFAULT 'pending' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "upload_sessions_bucket_id_buckets_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "media"."buckets" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX "idx_upload_sessions_project" ON "media"."upload_sessions" USING btree ("project_id");

CREATE INDEX "idx_upload_sessions_expires" ON "media"."upload_sessions" USING btree ("expires_at") WHERE status = 'pending';
