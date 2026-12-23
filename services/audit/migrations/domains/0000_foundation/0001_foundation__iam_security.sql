-- Authentication is private platform history, including application-scoped
-- attempts. It never creates a tenant activity entry or an aggregate fact.
ALTER TABLE audit.platform_audit_entries
  ADD COLUMN security jsonb,
  DROP CONSTRAINT platform_audit_entries_result_check,
  ADD CONSTRAINT platform_audit_entries_result_check CHECK (
    result IN ('ALLOWED','DENIED','FAILED')
    OR (security IS NOT NULL AND result IN ('PENDING','UNKNOWN'))
  ),
  ADD CONSTRAINT platform_iam_security CHECK (
    (security IS NULL AND action_id NOT LIKE 'iam:%')
    OR (security IS NOT NULL AND caller = 'iam' AND action_id LIKE 'iam:%'
      AND fact IS NULL AND jsonb_typeof(security) = 'object'
      AND security ? 'eventId' AND security ? 'phase')
  );

CREATE UNIQUE INDEX platform_iam_result ON audit.platform_audit_entries
  (instance_id, (security->>'attemptId')) WHERE security->>'phase' = 'result';
CREATE UNIQUE INDEX platform_iam_command_result ON audit.platform_audit_entries
  (instance_id, (security->>'commandAttemptId'))
  WHERE security ? 'commandAttemptId' AND security->>'outcome' <> 'started';
CREATE INDEX platform_iam_pending ON audit.platform_audit_entries
  (instance_id, recorded_at, action_id) WHERE security ? 'transaction';
CREATE INDEX platform_iam_attempts ON audit.platform_audit_entries
  (instance_id, recorded_at) WHERE security->>'phase' IN ('started', 'rejected');
CREATE INDEX platform_iam_effects ON audit.platform_audit_entries
  (instance_id, (security->>'attemptId')) WHERE security ? 'transaction';
CREATE INDEX platform_iam_request ON audit.platform_audit_entries
  (instance_id, (security->>'requestId')) WHERE security->>'phase' = 'administration';

-- A separate effect can commit while the originating request stays unknown.
CREATE VIEW audit.iam_security_attempts AS
SELECT a.instance_id, a.security->>'attemptId' AS attempt_id, a.recorded_at AS started_at,
       CASE WHEN a.security->>'phase' = 'rejected' THEN a.recorded_at ELSE r.recorded_at END AS finished_at,
       a.security->>'mode' AS mode, a.security->>'realmId' AS realm_id,
       a.organization_id, a.security->>'applicationId' AS application_id,
       coalesce(r.action, a.action) AS action,
       CASE WHEN a.security->>'phase' = 'rejected' THEN 'failure'
            ELSE coalesce(r.security->>'outcome', 'unknown') END AS outcome,
       CASE WHEN a.security->>'phase' = 'rejected' THEN a.reason ELSE coalesce(r.reason, 'unknown') END AS reason,
       coalesce(r.security->'safeDiff', a.security->'safeDiff') AS details,
       CASE WHEN a.security->>'phase' = 'rejected' THEN false
            ELSE (r.security->>'providerEntered')::boolean END AS provider_entered
FROM audit.platform_audit_entries a
LEFT JOIN audit.platform_audit_entries r ON r.instance_id = a.instance_id
  AND r.security->>'phase' = 'result' AND r.security->>'attemptId' = a.security->>'attemptId'
WHERE a.security->>'phase' IN ('started', 'rejected');

CREATE VIEW audit.iam_security_changes AS
SELECT e.instance_id, e.security->>'eventId' AS event_id, e.security->>'attemptId' AS attempt_id,
       e.security->>'requestId' AS request_id, e.action, e.actor_id, e.organization_id,
       e.recorded_at, r.recorded_at AS resolved_at,
       coalesce(r.security->>'outcome', 'unknown') AS outcome
FROM audit.platform_audit_entries e
LEFT JOIN audit.platform_audit_entries r ON r.instance_id = e.instance_id AND r.caller = 'iam'
  AND r.action_id = 'iam:resolution:' || (e.security->>'eventId')
WHERE e.security ? 'transaction'
UNION ALL
SELECT a.instance_id, a.security->>'eventId', NULL::text, a.security->>'requestId',
       a.action, a.actor_id, a.organization_id, a.recorded_at, r.recorded_at,
       CASE WHEN r.result = 'ALLOWED' THEN 'committed'
            WHEN r.result IS NULL THEN 'unknown'
            ELSE r.reason END
FROM audit.platform_audit_entries a
LEFT JOIN audit.platform_audit_entries r ON r.instance_id = a.instance_id
  AND r.security ? 'commandAttemptId' AND r.security->>'outcome' <> 'started'
  AND r.security->>'commandAttemptId' = a.security->>'commandAttemptId'
WHERE a.security ? 'commandAttemptId' AND a.security->>'outcome' = 'started';
