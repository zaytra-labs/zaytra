-- Up Migration

CREATE TABLE "public"."domain_events" (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  event_sequence INTEGER NOT NULL,
  source TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  scope_type text NOT NULL CHECK (scope_type IN ('organization','instance')),
  scope_id text NOT NULL CHECK (btrim(scope_id) <> ''),
  user_id TEXT,
  correlation_id TEXT NOT NULL,
  causation_id TEXT,
  causation JSONB,
  emit_key TEXT NOT NULL,
  parent_workflow_id TEXT,
  payload JSONB NOT NULL,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  dispatch_position BIGINT NOT NULL,
  locked_by TEXT,
  dispatch_started_at TIMESTAMPTZ,
  dispatch_completed_at TIMESTAMPTZ,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  actor_type TEXT NOT NULL DEFAULT 'service',
  actor_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT domain_events_status_chk
    CHECK (status IN ('pending', 'claimed', 'dispatching', 'dispatched', 'failed')),
  CONSTRAINT domain_events_actor_type_chk
    CHECK (actor_type IN ('user', 'service', 'system')),
  CONSTRAINT domain_events_event_sequence_chk
    CHECK (event_sequence > 0),
  CONSTRAINT domain_events_subject_sequence_unique
    UNIQUE (scope_type,scope_id, subject_type, subject_id, event_sequence)
);

CREATE INDEX idx_events_type ON "public"."domain_events" (event_type);
CREATE INDEX idx_events_correlation ON "public"."domain_events" (correlation_id);
CREATE INDEX idx_events_status ON "public"."domain_events" (status) WHERE status IN ('pending', 'dispatching', 'failed');
CREATE INDEX idx_events_parent_workflow ON "public"."domain_events" (parent_workflow_id, event_type);

CREATE INDEX idx_events_organization_timestamp ON "public"."domain_events" (scope_type,scope_id, timestamp DESC);
CREATE INDEX idx_events_subject_timeline ON "public"."domain_events" (scope_type,scope_id, subject_type, subject_id, event_sequence DESC, timestamp DESC);
CREATE INDEX idx_events_type_timestamp ON "public"."domain_events" (scope_type,scope_id, event_type, timestamp DESC);
CREATE INDEX idx_domain_events_pending ON "public"."domain_events" (status, created_at);
CREATE INDEX idx_domain_events_dispatch_pending
  ON "public"."domain_events" (scope_type,scope_id, dispatch_position) WHERE status = 'pending';
CREATE INDEX idx_domain_events_dispatch_window
  ON "public"."domain_events" (scope_type,scope_id, status, locked_by) WHERE status IN ('claimed', 'dispatching');
