-- Up Migration

CREATE TABLE "media"."media_sources" (
  "media_file_id" uuid NOT NULL,
  "source_file_id" uuid NOT NULL,
  "kind" varchar(32) NOT NULL,
  "format" varchar(64) NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "media_sources_media_file_id_source_file_id_pk" PRIMARY KEY ("media_file_id", "source_file_id"),
  CONSTRAINT "media_sources_media_file_id_files_id_fk" FOREIGN KEY ("media_file_id") REFERENCES "media"."files" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "media_sources_source_file_id_files_id_fk" FOREIGN KEY ("source_file_id") REFERENCES "media"."files" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX "idx_media_sources_order" ON "media"."media_sources" USING btree ("media_file_id", "kind", "sort_order");
