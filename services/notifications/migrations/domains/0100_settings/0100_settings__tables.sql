CREATE TABLE "notifications"."notification_definition_settings" (
  "project_id" uuid NOT NULL,
  "definition_key" varchar(128) NOT NULL,
  "enabled" boolean NOT NULL,
  "updated_by" text,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "notification_definition_settings_project_key"
    UNIQUE ("project_id", "definition_key")
);

CREATE TABLE "notifications"."notification_channel_settings" (
  "project_id" uuid NOT NULL,
  "definition_key" varchar(128) NOT NULL,
  "channel" "notifications"."notification_channel" NOT NULL,
  "enabled" boolean NOT NULL,
  "sender_name" varchar(255),
  "sender_email" varchar(320),
  "reply_to" varchar(320),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "notification_channel_settings_project_key_channel"
    UNIQUE ("project_id", "definition_key", "channel")
);
