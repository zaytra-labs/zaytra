-- Up Migration
CREATE TABLE "apps"."app_installation_receiver_tokens" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "installation_id" uuid NOT NULL REFERENCES "apps"."app_installations"("id") ON DELETE CASCADE,
  "ciphertext" text NOT NULL,
  "token_hint" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('ACTIVE', 'RETIRING', 'REVOKED')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "endpoint_confirmed_at" timestamptz,
  "retire_at" timestamptz,
  "max_url_valid_until" timestamptz,
  CHECK ("retire_at" IS NULL OR "status" = 'RETIRING')
);
CREATE UNIQUE INDEX "receiver_token_active_unique" ON "apps"."app_installation_receiver_tokens" ("installation_id") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "receiver_token_retiring_unique" ON "apps"."app_installation_receiver_tokens" ("installation_id") WHERE "status" = 'RETIRING';
