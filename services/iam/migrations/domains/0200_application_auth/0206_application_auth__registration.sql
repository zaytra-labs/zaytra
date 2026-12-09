CREATE TABLE iam.application_registration_confirmation (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  application_id uuid NOT NULL,
  application_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  policy_revision integer NOT NULL,
  completed_at timestamptz NOT NULL,
  CONSTRAINT application_registration_confirmation_application_fk
    FOREIGN KEY (organization_id, application_id)
    REFERENCES iam.application (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT application_registration_confirmation_application_user_fk
    FOREIGN KEY (application_id, application_user_id)
    REFERENCES iam.application_user (application_id, id)
    ON DELETE CASCADE,
  CONSTRAINT application_registration_confirmation_application_user_unique
    UNIQUE (application_id, application_user_id)
);
