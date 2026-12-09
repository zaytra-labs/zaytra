CREATE TABLE "iam"."application_headless_account_ticket" (
  "id" text PRIMARY KEY NOT NULL,
  "application_id" uuid NOT NULL,
  "session_id" text NOT NULL,
  "user_id" text NOT NULL,
  "client_id" text NOT NULL,
  "kind" varchar(16) NOT NULL,
  "provider" varchar(64) NOT NULL,
  "return_uri" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "application_headless_account_ticket_kind_check" CHECK ("kind" IN ('launch', 'return')),
  CONSTRAINT "application_headless_account_ticket_return_uri_check"
    CHECK (char_length("return_uri") BETWEEN 1 AND 2048),
  CONSTRAINT "application_headless_account_ticket_application_id_application_id_fk"
    FOREIGN KEY ("application_id") REFERENCES "iam"."application"("id") ON DELETE cascade,
  CONSTRAINT "application_headless_account_ticket_session_fk"
    FOREIGN KEY ("application_id", "session_id")
    REFERENCES "iam"."application_session"("application_id", "id") ON DELETE cascade
);
CREATE INDEX "idx_application_headless_account_ticket_session"
  ON "iam"."application_headless_account_ticket" USING btree ("application_id", "session_id");
CREATE INDEX "idx_application_headless_account_ticket_cleanup"
  ON "iam"."application_headless_account_ticket" USING btree ("expires_at", "consumed_at");
