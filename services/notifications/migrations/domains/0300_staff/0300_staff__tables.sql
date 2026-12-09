CREATE TABLE "notifications"."staff_notification_recipients" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "project_id" uuid NOT NULL,
  "user_id" text,
  "name" varchar(255) NOT NULL,
  "email_ciphertext" text NOT NULL,
  "email_hash" varchar(64) NOT NULL,
  "locale" varchar(16) NOT NULL DEFAULT 'en',
  "timezone" varchar(64) NOT NULL DEFAULT 'UTC',
  "enabled" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "staff_notification_recipient_project_email"
    UNIQUE ("project_id", "email_hash")
);

CREATE INDEX "staff_notification_recipient_project_enabled_idx"
  ON "notifications"."staff_notification_recipients" ("project_id", "enabled");

CREATE TABLE "notifications"."staff_notification_recipient_events" (
  "project_id" uuid NOT NULL,
  "recipient_id" uuid NOT NULL
    REFERENCES "notifications"."staff_notification_recipients"("id")
    ON DELETE CASCADE,
  "definition_key" varchar(128) NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  CONSTRAINT "staff_notification_recipient_event_identity"
    UNIQUE ("recipient_id", "definition_key")
);

CREATE INDEX "staff_notification_recipient_event_lookup_idx"
  ON "notifications"."staff_notification_recipient_events"
  ("project_id", "definition_key", "enabled");
