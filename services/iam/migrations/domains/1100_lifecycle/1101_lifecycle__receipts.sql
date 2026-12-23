-- Up Migration
-- The selection-free lookup only locates a successful project receipt.
-- Its execution key separately binds the organization and project.
ALTER TABLE iam.lifecycle_command
  ADD COLUMN account_lookup text CHECK (account_lookup IS NULL OR project_id IS NOT NULL);
CREATE UNIQUE INDEX lifecycle_account_lookup ON iam.lifecycle_command(account_lookup)
  WHERE account_lookup IS NOT NULL;

-- A crash can leave a preparation without a group outcome. Preserve the
-- operation order needed to return a terminal outcome after Media closes the owner.
ALTER TABLE iam.organization_logo_preparation
  ADD COLUMN operation_types text[] NOT NULL CHECK (cardinality(operation_types)>0);

-- Down Migration
ALTER TABLE iam.organization_logo_preparation DROP COLUMN operation_types;
ALTER TABLE iam.lifecycle_command DROP COLUMN account_lookup;
