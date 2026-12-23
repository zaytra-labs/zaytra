-- Up Migration
-- Assigned by the owner after applying the group. Rollback may leave a gap.
CREATE SEQUENCE iam.audit_application_order AS bigint;
