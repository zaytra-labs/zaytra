-- Up Migration

CREATE TABLE "media"."buckets" (
  "id" uuid PRIMARY KEY NOT NULL,
  "project_id" uuid NOT NULL,
  "bucket_name" varchar(63) NOT NULL,
  "region" varchar(32) DEFAULT 'us-east-1' NOT NULL,
  "status" varchar(16) DEFAULT 'active' NOT NULL,
  "priority" integer DEFAULT 0 NOT NULL,
  "endpoint_url" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "buckets_bucket_name_unique" UNIQUE ("bucket_name")
);

CREATE INDEX "idx_buckets_project_id" ON "media"."buckets" USING btree ("project_id");

CREATE INDEX "idx_buckets_status" ON "media"."buckets" USING btree ("status") WHERE deleted_at IS NULL;
