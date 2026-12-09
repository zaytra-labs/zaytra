-- Better Auth OAuth provider 1.7: protected resources as rows, RFC 8707 resources and requested
-- userinfo claims on grants, refresh token rotation replay and sender-constrained token fields.
CREATE TABLE "iam"."application_oauth_resource" (
  "id" text PRIMARY KEY NOT NULL,
  "application_id" uuid NOT NULL,
  "identifier" text NOT NULL,
  "name" text NOT NULL,
  "access_token_ttl" integer,
  "refresh_token_ttl" integer,
  "signing_algorithm" text,
  "signing_key_id" text,
  "allowed_scopes" text[],
  "custom_claims" jsonb,
  "dpop_bound_access_tokens_required" boolean DEFAULT false NOT NULL,
  "disabled" boolean DEFAULT false NOT NULL,
  "policy_version" integer DEFAULT 1 NOT NULL,
  "metadata" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "application_oauth_resource_application_id_application_id_fk"
    FOREIGN KEY ("application_id") REFERENCES "iam"."application"("id") ON DELETE cascade
);
CREATE UNIQUE INDEX "idx_application_oauth_resource_identifier"
  ON "iam"."application_oauth_resource" USING btree ("identifier");
CREATE UNIQUE INDEX "idx_application_oauth_resource_application_identifier"
  ON "iam"."application_oauth_resource" USING btree ("application_id", "identifier");

-- Client to resource links. IAM keeps per-client linking off (`enforcePerClientResources: false`):
-- every client of an application may request the application resource. The table is read by
-- cross-client token introspection, which therefore stays issuer-only.
CREATE TABLE "iam"."application_oauth_client_resource" (
  "id" text PRIMARY KEY NOT NULL,
  "application_id" uuid NOT NULL,
  "client_id" text NOT NULL,
  "resource_id" text NOT NULL,
  "metadata" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "application_oauth_client_resource_application_id_application_id_fk"
    FOREIGN KEY ("application_id") REFERENCES "iam"."application"("id") ON DELETE cascade,
  CONSTRAINT "application_oauth_client_resource_client_fk"
    FOREIGN KEY ("application_id", "client_id")
    REFERENCES "iam"."application_oauth_client"("application_id", "client_id") ON DELETE cascade,
  CONSTRAINT "application_oauth_client_resource_resource_fk"
    FOREIGN KEY ("application_id", "resource_id")
    REFERENCES "iam"."application_oauth_resource"("application_id", "identifier") ON DELETE cascade
);
CREATE UNIQUE INDEX "idx_application_oauth_client_resource_pair"
  ON "iam"."application_oauth_client_resource" USING btree ("application_id", "client_id", "resource_id");

ALTER TABLE "iam"."application_oauth_client"
  ADD COLUMN "client_discovery_id" text,
  ADD COLUMN "client_credentials_scopes" text[] DEFAULT '{}'::text[] NOT NULL,
  ADD COLUMN "backchannel_logout_uri" text,
  ADD COLUMN "backchannel_logout_session_required" boolean,
  ADD COLUMN "application_type" text,
  ADD COLUMN "jwks" text,
  ADD COLUMN "jwks_uri" text,
  ADD COLUMN "dpop_bound_access_tokens" boolean DEFAULT false NOT NULL;

ALTER TABLE "iam"."application_oauth_access_token"
  ADD COLUMN "authorization_code_id" text,
  ADD COLUMN "resources" text[],
  ADD COLUMN "requested_user_info_claims" text[],
  ADD COLUMN "revoked" timestamp with time zone,
  ADD COLUMN "confirmation" jsonb;
CREATE INDEX "idx_application_oauth_access_token_authorization_code"
  ON "iam"."application_oauth_access_token" USING btree ("application_id", "authorization_code_id");

ALTER TABLE "iam"."application_oauth_refresh_token"
  ADD COLUMN "authorization_code_id" text,
  ADD COLUMN "resources" text[],
  ADD COLUMN "requested_user_info_claims" text[],
  ADD COLUMN "rotated_at" timestamp with time zone,
  ADD COLUMN "rotation_replay_response" text,
  ADD COLUMN "rotation_replay_expires_at" timestamp with time zone,
  ADD COLUMN "confirmation" jsonb;
CREATE INDEX "idx_application_oauth_refresh_token_authorization_code"
  ON "iam"."application_oauth_refresh_token" USING btree ("application_id", "authorization_code_id");

ALTER TABLE "iam"."application_oauth_consent"
  ADD COLUMN "resources" text[],
  ADD COLUMN "requested_user_info_claims" text[];
