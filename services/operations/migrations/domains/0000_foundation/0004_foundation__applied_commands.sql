-- Up Migration
-- Preserve the command identity used by Events even after a project is purged.
-- Return only references and sequence information to the independent reader.
CREATE VIEW operations.applied_commands AS
WITH applied(command_id, command, organization_id, application) AS (
  SELECT command_id, result#>>'{value,fact,command}', NULL::text,
         result#>'{value,fact,application}'
  FROM operations.command_result WHERE operation IN ('instance','mutate')
  UNION ALL
  SELECT command_id, 'applyEntitlements', result#>>'{value,event,payload,organizationId}',
         result#>'{value,event,application}'
  FROM operations.command_result WHERE operation='mutate'
)
SELECT command_id, command, organization_id, application->>'groupId' AS group_id,
       (application->>'appliedAt')::timestamptz AS occurred_at,
       application->>'applicationSequence' AS application_sequence,
       application->'positions' AS positions
FROM applied WHERE application->>'appliedAt' IS NOT NULL;
REVOKE ALL ON operations.applied_commands FROM PUBLIC;
