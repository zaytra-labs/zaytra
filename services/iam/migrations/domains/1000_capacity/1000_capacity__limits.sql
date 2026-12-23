-- Up Migration
CREATE TABLE iam.policy_snapshots (
 scope text NOT NULL, target text NOT NULL, snapshot jsonb NOT NULL,
 PRIMARY KEY(scope,target)
);
CREATE SEQUENCE iam.observation_revision;
CREATE TABLE iam.owner_invitation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, handle text NOT NULL, display_name text NOT NULL,
 profile_code text NOT NULL, initiator text NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days', accepted_by text, accepted_provision_id text,
 CONSTRAINT invitation_acceptance_pair CHECK ((accepted_by IS NULL) = (accepted_provision_id IS NULL))
);
CREATE TABLE iam.transfer_proposal (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES iam.organization,
 previous_owner text NOT NULL, recipient text NOT NULL, initiator text NOT NULL, operator_epoch integer,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), closed boolean NOT NULL DEFAULT false
);
CREATE INDEX transfer_open ON iam.transfer_proposal(organization_id) WHERE NOT closed;
-- Down Migration
DROP TABLE iam.transfer_proposal,iam.owner_invitation,iam.policy_snapshots;
DROP SEQUENCE iam.observation_revision;
