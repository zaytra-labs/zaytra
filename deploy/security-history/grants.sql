-- Run as the migration owner on the matching database only. The supplied
-- roles are dedicated NOINHERIT, non-owner logins with no application grants.
\set ON_ERROR_STOP on
BEGIN;
\if :audit
GRANT USAGE ON SCHEMA audit TO :"reader", :"retirement";
GRANT SELECT ON audit.security_history TO :"reader";
REVOKE ALL ON audit.platform_audit_entries, audit.audit_entries FROM :"reader", :"retirement";
REVOKE DELETE, TRUNCATE, UPDATE ON audit.platform_audit_entries FROM :"runtime";
-- SELECT FOR SHARE requires a column grant. The unconditional BEFORE UPDATE
-- statement trigger still rejects writes, even for an empty update.
GRANT UPDATE (action_id) ON audit.platform_audit_entries TO :"runtime";
GRANT EXECUTE ON FUNCTION audit.retire_history(text, jsonb) TO :"retirement";
\endif
\if :events
GRANT USAGE ON SCHEMA public TO :"reader";
GRANT SELECT ON public.audit_publications TO :"reader";
REVOKE ALL ON public.event_publications, public.domain_events FROM :"reader";
\endif
\if :iam
GRANT USAGE ON SCHEMA iam TO :"reader";
GRANT SELECT ON iam.applied_commands TO :"reader";
REVOKE ALL ON iam.command_result, iam.organization_update_result FROM :"reader";
\endif
\if :operations
GRANT USAGE ON SCHEMA operations TO :"reader";
GRANT SELECT ON operations.applied_commands TO :"reader";
REVOKE ALL ON operations.command_result FROM :"reader";
\endif
COMMIT;
