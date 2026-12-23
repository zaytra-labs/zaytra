-- Up Migration
ALTER TABLE audit.audit_entries ADD COLUMN instance_id text NOT NULL CHECK (instance_id <> '');
ALTER TABLE audit.platform_audit_entries ADD COLUMN applied_at timestamptz;
CREATE INDEX platform_history_time ON audit.platform_audit_entries
  (instance_id, (coalesce(applied_at, recorded_at)));
CREATE INDEX platform_history_receipt ON audit.platform_audit_entries (instance_id, recorded_at);
CREATE INDEX platform_history_start ON audit.platform_audit_entries
  (instance_id, (security->>'attemptId')) WHERE security->>'phase'='started';
CREATE INDEX platform_history_command ON audit.platform_audit_entries
  (instance_id, (security->>'commandAttemptId')) WHERE security->>'outcome'='started';
CREATE INDEX tenant_history_time ON audit.audit_entries (instance_id, history_at) WHERE origin = 'organization';
CREATE INDEX tenant_history_receipt ON audit.audit_entries (instance_id, recorded_at) WHERE origin = 'organization';

-- Only opaque references leave the database. The caller cannot use this function to read a table.
CREATE FUNCTION audit.history_ref(scope text, value text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(scope, value)::text, 'UTF8')), 'hex')
$$;

-- Private, read-only export boundary. Never expose an entire fact, security event, reason,
-- role snapshot, target, transaction identifier, credential, or operation payload.
CREATE VIEW audit.security_history AS
SELECT instance_id,
       CASE WHEN fact IS NOT NULL THEN 'events'
            WHEN security IS NOT NULL THEN 'iam' ELSE 'disclosure' END AS kind,
       caller AS source,
       coalesce(fact->>'eventId', security->>'eventId', action_id) AS event_id,
       digest, coalesce(applied_at, recorded_at) AS occurred_at, recorded_at, retain_until,
       jsonb_strip_nulls(jsonb_build_object(
         'action', action, 'result', result,
         'schemaVersion', coalesce(fact->'schemaVersion', security->'schemaVersion', '1'::jsonb),
         'targetType', coalesce(fact->>'aggregateType', security->>'targetType'),
         'tenantSummary', CASE WHEN fact#>>'{platform,tenantVisible}' = 'true' THEN (
           SELECT jsonb_build_object('scope', t.scope_type, 'actorType', t.actor_type,
             'organizationId', t.organization_id, 'projectId', t.project_id)
           FROM audit.audit_entries t WHERE t.instance_id=p.instance_id AND t.origin='instance'
             AND t.event_id=p.fact->>'eventId' AND t.record_digest=p.digest
         ) END,
         'scope', CASE WHEN security->>'mode' = 'application' OR security ? 'applicationId' AND security->>'applicationId' IS NOT NULL
                       THEN 'APPLICATION' WHEN organization_id IS NOT NULL AND security IS NOT NULL THEN 'ORGANIZATION'
                       ELSE 'INSTANCE' END,
         'organizationId', organization_id, 'projectId', project_id,
         'applicationId', security->>'applicationId', 'realmId', security->>'realmId',
         'mode', coalesce(security->>'mode', mode),
         'actorType', coalesce(security->>'actorType', source),
         'actorRef', CASE WHEN actor_id <> 'anonymous' THEN
           audit.history_ref(coalesce(security->>'realmId', instance_id),actor_id) END,
         'targetRef', audit.history_ref(coalesce(security->>'realmId', instance_id),
           coalesce(security->>'targetId', target)),
         'role', role_snapshot->>'role', 'roleEpoch', role_snapshot->'roleEpoch',
         'requireMfa', CASE WHEN caller = 'operations' AND action = 'updateInstanceSettings'
           AND fact#>>'{operations,0,changes,0,path}' = 'requireMfa'
           AND jsonb_typeof(fact#>'{operations,0,changes,0,after,value}') = 'boolean'
           THEN fact#>'{operations,0,changes,0,after,value}' END,
         'phase', security->>'phase', 'outcome', security->>'outcome',
         'reasonCategory', security->>'reasonCategory',
         'channel', security#>>'{safeDiff,channel}', 'method', security#>>'{safeDiff,method}',
         'changedFields', security#>'{safeDiff,changedFields}', 'affected', security->'affected',
         'attemptId', security->>'attemptId', 'commandAttemptId', security->>'commandAttemptId',
         'requestRef', security->>'requestId', 'parentEventId', security->>'parentEventId',
         'commandRef', audit.history_ref(instance_id,fact->>'commandId'),
         'groupRef', audit.history_ref(instance_id,fact->>'groupId'),
         'sequence', fact->'eventSequence',
         'applicationSequence', fact#>>'{applications,0,applicationSequence}',
         'positions', fact#>'{applications,0,positions}'
       )) AS details,
       CASE
         WHEN p.fact#>>'{platform,tenantVisible}' = 'true' THEN NOT EXISTS (
           SELECT FROM audit.audit_entries t WHERE t.instance_id=p.instance_id AND t.origin='instance'
             AND t.event_id=p.fact->>'eventId' AND t.record_digest=p.digest)
         WHEN p.security->>'phase' = 'started' THEN NOT EXISTS (
           SELECT FROM audit.platform_audit_entries r WHERE r.instance_id=p.instance_id
             AND r.security->>'phase'='result' AND r.security->>'attemptId'=p.security->>'attemptId')
         WHEN p.security ? 'transaction' THEN NOT EXISTS (
           SELECT FROM audit.platform_audit_entries r WHERE r.instance_id=p.instance_id
             AND r.caller='iam' AND r.action_id='iam:resolution:' || (p.security->>'eventId')
             AND r.result <> 'UNKNOWN')
         WHEN p.security ? 'commandAttemptId' AND p.security->>'outcome'='started' THEN NOT EXISTS (
           SELECT FROM audit.platform_audit_entries r WHERE r.instance_id=p.instance_id
             AND r.security ? 'commandAttemptId' AND r.security->>'outcome'<>'started'
             AND r.security->>'commandAttemptId'=p.security->>'commandAttemptId')
         ELSE p.result='UNKNOWN' END AS unconfirmed,
       -- Revisit an earlier hour when a command or attempt finishes across a day boundary.
       CASE
         WHEN p.security->>'phase'='result' THEN (
           SELECT min(coalesce(a.applied_at,a.recorded_at)) FROM audit.platform_audit_entries a
           WHERE a.instance_id=p.instance_id AND a.security->>'phase'='started'
             AND a.security->>'attemptId'=p.security->>'attemptId')
         WHEN p.security->>'phase'='resolution' THEN (
           SELECT coalesce(a.applied_at,a.recorded_at) FROM audit.platform_audit_entries a
           WHERE a.instance_id=p.instance_id AND a.caller='iam'
             AND a.action_id='iam:' || (p.security->>'parentEventId'))
         WHEN p.security ? 'commandAttemptId' AND p.security->>'outcome'<>'started' THEN (
           SELECT min(coalesce(a.applied_at,a.recorded_at)) FROM audit.platform_audit_entries a
           WHERE a.instance_id=p.instance_id AND a.security->>'outcome'='started'
             AND a.security->>'commandAttemptId'=p.security->>'commandAttemptId')
       END AS related_at
FROM audit.platform_audit_entries p
UNION ALL
SELECT instance_id, 'events', source_service, event_id, record_digest,
       history_at, recorded_at, retention_until,
       jsonb_strip_nulls(jsonb_build_object(
         'action', command, 'result', 'ALLOWED', 'scope', scope_type,
         'schemaVersion', schema_version, 'targetType', aggregate_type,
         'accessChanges', CASE WHEN source_service='iam' AND command='organizationUpdate' THEN (
           SELECT jsonb_agg(jsonb_build_object(
             'position', o.position, 'type', o.operation_type,
             'targetRef', audit.history_ref(t.organization_id, o.target_id)
           ) ORDER BY o.position)
           FROM audit.audit_operations o WHERE o.event_id=t.event_id
             AND o.operation_type IN ('ownership','memberInvite','memberRemove','memberAccessGrant',
               'memberRoleChange','memberAccessRemove','roleCreate','roleUpdate','roleDelete')
         ) END,
         'organizationId', organization_id, 'projectId', project_id,
         'actorType', actor_type, 'actorRef', audit.history_ref(organization_id,actor_id),
         'targetRef', audit.history_ref(organization_id,aggregate_id),
         'commandRef', audit.history_ref(instance_id,command_id),
         'groupRef', audit.history_ref(instance_id,group_id), 'sequence', event_sequence,
         'applicationSequence', applications#>>'{0,applicationSequence}',
         'positions', applications#>'{0,positions}'
       )), false, NULL::timestamptz
FROM audit.audit_entries t WHERE origin = 'organization';
REVOKE ALL ON audit.security_history FROM PUBLIC;

-- A retention administrator can retire only the reviewed, expired private rows named by
-- their exact receipts. A concurrent late arrival is never covered by a time-only DELETE.
CREATE FUNCTION audit.retire_history(instance text, receipts jsonb) RETURNS bigint
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH removed AS (
    DELETE FROM audit.platform_audit_entries p
    USING jsonb_to_recordset(receipts) AS r(source text, kind text, id text, digest text)
    WHERE p.instance_id = instance AND p.retain_until <= now()
      AND p.caller = r.source AND p.digest = r.digest
      AND CASE WHEN p.fact IS NOT NULL THEN 'events'
               WHEN p.security IS NOT NULL THEN 'iam' ELSE 'disclosure' END = r.kind
      AND coalesce(p.fact->>'eventId',p.security->>'eventId',p.action_id) = r.id
    RETURNING 1
  ) SELECT count(*) FROM removed
$$;
REVOKE ALL ON FUNCTION audit.retire_history(text, jsonb) FROM PUBLIC;
