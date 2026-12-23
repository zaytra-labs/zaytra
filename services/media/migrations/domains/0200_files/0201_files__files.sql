-- Up Migration

CREATE TABLE "media"."files" (
  "id" uuid PRIMARY KEY NOT NULL,
  "asset_group_id" uuid NOT NULL,
  "provider" varchar(32) NOT NULL,
  "url" text,
  "origin" text DEFAULT 'UPLOAD' NOT NULL,
  "access" text DEFAULT 'PUBLIC' NOT NULL,
  "private_owner" text,
  "expires_at" timestamptz,
  "evidence" boolean DEFAULT false NOT NULL,
  "auto_collect" boolean DEFAULT false NOT NULL,
  CONSTRAINT file_origin CHECK (origin IN ('UPLOAD','IMPORT','EXTERNAL','GENERATED','DERIVED')),
  CONSTRAINT file_delivery CHECK (
    (access='PUBLIC' AND url IS NOT NULL AND private_owner IS NULL AND expires_at IS NULL AND NOT evidence) OR
    (access='PRIVATE' AND provider='S3' AND url IS NULL AND private_owner IS NOT NULL)
  ),
  CONSTRAINT file_kind CHECK (
    ((origin='EXTERNAL')=(provider<>'S3')) AND
    (origin<>'GENERATED' OR access='PRIVATE') AND
    (NOT evidence OR access='PRIVATE')
  ),
  CONSTRAINT file_retention CHECK (NOT auto_collect OR origin='DERIVED'),
  "mime_type" varchar(127),
  "ext" varchar(16),
  "size_bytes" bigint DEFAULT 0 NOT NULL,
  "original_name" varchar(255),
  "width" integer,
  "height" integer,
  "duration_ms" integer,
  "alt_text" varchar(255),
  "media_type" varchar(32) DEFAULT 'GENERIC_FILE' NOT NULL,
  "preview_file_id" uuid,
  "thumbhash" text,
  "processing_status" varchar(32) DEFAULT 'PENDING' NOT NULL,
  "processing_error" text,
  "processed_at" timestamp with time zone,
  "source_url" text,
  "content_hash" varchar(64),
  "idempotency_key" varchar(255),
  "is_processed" boolean GENERATED ALWAYS AS (processing_status='READY') STORED,
  "meta" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "files_asset_group_id_asset_groups_id_fk" FOREIGN KEY ("asset_group_id") REFERENCES "media"."asset_groups" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "files_preview_file_id_files_id_fk" FOREIGN KEY ("preview_file_id") REFERENCES "media"."files" ("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

CREATE INDEX "idx_files_asset_group" ON "media"."files" USING btree ("asset_group_id") WHERE deleted_at IS NULL;

CREATE INDEX "idx_files_provider" ON "media"."files" USING btree ("asset_group_id", "provider") WHERE deleted_at IS NULL;

CREATE INDEX "idx_files_media_type" ON "media"."files" USING btree ("asset_group_id", "media_type") WHERE deleted_at IS NULL;

CREATE INDEX "idx_files_preview_file" ON "media"."files" USING btree ("preview_file_id");

CREATE INDEX "idx_files_created_at" ON "media"."files" USING btree ("asset_group_id", "created_at" DESC) WHERE deleted_at IS NULL;

CREATE INDEX "idx_files_deleted_at" ON "media"."files" USING btree ("deleted_at") WHERE deleted_at IS NOT NULL;

CREATE UNIQUE INDEX "idx_files_source_url" ON "media"."files" USING btree ("asset_group_id", "source_url") WHERE deleted_at IS NULL AND source_url IS NOT NULL;

CREATE UNIQUE INDEX "idx_files_idempotency_key" ON "media"."files" USING btree ("asset_group_id", "idempotency_key") WHERE deleted_at IS NULL AND idempotency_key IS NOT NULL;

CREATE INDEX "idx_files_content_hash" ON "media"."files" USING btree ("asset_group_id", "content_hash") WHERE deleted_at IS NULL AND content_hash IS NOT NULL;

CREATE INDEX idx_media_expiry ON media.files(expires_at,id) WHERE access='PRIVATE' AND deleted_at IS NULL;
