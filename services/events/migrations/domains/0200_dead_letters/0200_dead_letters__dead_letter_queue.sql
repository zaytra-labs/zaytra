-- Up Migration

CREATE TABLE "public"."dead_letter_queue" (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  handler_service TEXT NOT NULL,
  handler_action TEXT NOT NULL,
  error TEXT NOT NULL,
  error_code TEXT,
  attempts INTEGER NOT NULL,
  scope_type text NOT NULL CHECK (scope_type IN ('organization','instance')),
  scope_id text NOT NULL CHECK (btrim(scope_id) <> ''),
  correlation_id TEXT,
  dbos_workflow_id TEXT,
  dbos_step_name TEXT,
  status TEXT NOT NULL DEFAULT 'failed',
  failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  CONSTRAINT dlq_event_handler_unique
    UNIQUE (scope_type, scope_id, event_id, handler_service, handler_action),
  CONSTRAINT dlq_status_chk
    CHECK (status IN ('failed', 'retried', 'resolved'))
);

CREATE INDEX idx_dlq_status ON "public"."dead_letter_queue" (status);
CREATE INDEX idx_dlq_event_type ON "public"."dead_letter_queue" (event_type, status);
CREATE INDEX idx_dlq_organization ON "public"."dead_letter_queue" (scope_type,scope_id, status);
CREATE INDEX idx_dlq_expires ON "public"."dead_letter_queue" (expires_at) WHERE expires_at IS NOT NULL;
