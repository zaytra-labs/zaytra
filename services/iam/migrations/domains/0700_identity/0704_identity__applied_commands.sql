-- Up Migration
-- Preserve the command identity used by Events even after a project is purged.
-- Return only references and sequence information to the independent reader.
CREATE VIEW iam.applied_commands AS
WITH applied(command_id, command, organization_id, application) AS (
  SELECT command_id, result#>>'{value,fact,command}', NULL::text,
         result#>'{value,fact,application}'
  FROM iam.command_result
  WHERE operation IN ('operatorAccess', 'ownershipProposal', 'lifecycle')
  UNION ALL
  SELECT command_id, 'organizationCreate', NULL, result->'value'
  FROM iam.command_result WHERE operation='organizationCreate.application'
  UNION ALL
  SELECT command_id, 'organizationUpdate', organization_id::text, outcome->'application'
  FROM iam.organization_update_result
  UNION ALL
  SELECT command_id, CASE operation WHEN 'projectUpdate' THEN operation ELSE 'projectCreate' END,
         result#>>'{value,organizationId}', result#>'{value,application}'
  FROM iam.command_result WHERE operation IN ('projectCreate.application','projectUpdate')
  UNION ALL
  SELECT result#>>'{value,publication,commandId}', 'purge', NULL, result#>'{value,fact,application}'
  FROM iam.command_result WHERE operation='purge.release'
  UNION ALL
  SELECT result#>>'{value,publication,commandId}', 'projectDelete',
         result#>>'{value,publication,organizationId}', a.item
  FROM iam.command_result c, LATERAL jsonb_array_elements(c.result#>'{value,applications}') AS a(item)
  WHERE operation='purge.release'
)
SELECT command_id, command, organization_id, application->>'groupId' AS group_id,
       (application->>'appliedAt')::timestamptz AS occurred_at,
       application->>'applicationSequence' AS application_sequence,
       application->'positions' AS positions
FROM applied WHERE application->>'appliedAt' IS NOT NULL;
REVOKE ALL ON iam.applied_commands FROM PUBLIC;
