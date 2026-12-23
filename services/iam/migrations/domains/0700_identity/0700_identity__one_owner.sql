-- Up Migration
CREATE UNIQUE INDEX idx_org_member_one_owner
  ON iam.organization_member (organization_id)
  WHERE is_owner;
