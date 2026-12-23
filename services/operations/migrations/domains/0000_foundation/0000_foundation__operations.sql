-- Up Migration
CREATE SCHEMA IF NOT EXISTS operations;
CREATE SEQUENCE operations.audit_application_order;
CREATE TABLE operations.command_result (
 command_id text NOT NULL, operation text NOT NULL, input_hash text NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(command_id,operation)
);
CREATE TABLE operations.profile(code text PRIMARY KEY, draft jsonb NOT NULL, published integer NOT NULL DEFAULT 0);
CREATE TABLE operations.profile_version(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL REFERENCES operations.profile, version integer NOT NULL, terms jsonb NOT NULL, UNIQUE(code,version));
CREATE TABLE operations.assignment(target text PRIMARY KEY, version_id uuid REFERENCES operations.profile_version, overrides jsonb NOT NULL, provision text, active boolean NOT NULL, cancelled boolean NOT NULL DEFAULT false,
 initial_event jsonb, activation_error text,
 CONSTRAINT assignment_state CHECK ((version_id IS NOT NULL OR cancelled) AND NOT (active AND cancelled)));
CREATE TABLE operations.setup(instance text PRIMARY KEY, settings jsonb NOT NULL, catalog jsonb NOT NULL);
CREATE TABLE operations.snapshot (
 scope text NOT NULL, target text NOT NULL, service text NOT NULL, desired jsonb NOT NULL,
 installed jsonb, error text, updated_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz, report_revision bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(scope,target,service)
);
CREATE TABLE operations.observation (
 scope text NOT NULL,target text NOT NULL,service text NOT NULL,key text NOT NULL,sample_target text NOT NULL,
 sample jsonb NOT NULL, PRIMARY KEY(scope,target,service,key,sample_target)
);
-- Down Migration
DROP TABLE operations.observation,operations.snapshot,operations.setup,operations.assignment,operations.profile_version,operations.profile,operations.command_result;
DROP SEQUENCE operations.audit_application_order;
