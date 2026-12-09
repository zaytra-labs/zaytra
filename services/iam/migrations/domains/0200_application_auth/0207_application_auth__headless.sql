ALTER TABLE "iam"."application_oauth_client"
  ADD COLUMN "previous_client_secret" text,
  ADD COLUMN "previous_client_secret_expires_at" timestamp with time zone,
  ADD COLUMN "headless_enabled" boolean DEFAULT false NOT NULL,
  ADD CONSTRAINT "application_oauth_client_headless_check"
    CHECK (NOT "headless_enabled" OR (NOT "public" AND "skip_consent")),
  ADD CONSTRAINT "application_oauth_client_previous_secret_check"
    CHECK (
      ("previous_client_secret" IS NULL) = ("previous_client_secret_expires_at" IS NULL)
      AND ("previous_client_secret" IS NULL OR NOT "public")
    );

ALTER TABLE "iam"."application_authorization_context"
  ADD COLUMN "channel" varchar(16) DEFAULT 'hosted' NOT NULL,
  ADD COLUMN "failed_attempts" smallint DEFAULT 0 NOT NULL,
  ADD COLUMN "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  ADD CONSTRAINT "application_authorization_context_channel_check"
    CHECK ("channel" IN ('hosted', 'headless')),
  ADD CONSTRAINT "application_authorization_context_failed_attempts_check"
    CHECK ("failed_attempts" >= 0),
  ADD CONSTRAINT "application_authorization_context_started_at_check"
    CHECK ("started_at" <= "created_at");

CREATE TABLE "iam"."application_headless_social_ticket" (
  "id" text PRIMARY KEY NOT NULL,
  "application_id" uuid NOT NULL,
  "context_id" text NOT NULL,
  "kind" varchar(16) NOT NULL,
  "provider" varchar(64) NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "application_headless_social_ticket_kind_check" CHECK ("kind" IN ('launch', 'error')),
  CONSTRAINT "application_headless_social_ticket_application_id_application_id_fk"
    FOREIGN KEY ("application_id") REFERENCES "iam"."application"("id") ON DELETE cascade,
  CONSTRAINT "application_headless_social_ticket_context_id_fk"
    FOREIGN KEY ("context_id") REFERENCES "iam"."application_authorization_context"("id") ON DELETE cascade
);
CREATE INDEX "idx_application_headless_social_ticket_context"
  ON "iam"."application_headless_social_ticket" USING btree ("context_id");
CREATE INDEX "idx_application_headless_social_ticket_cleanup"
  ON "iam"."application_headless_social_ticket" USING btree ("expires_at", "consumed_at");
