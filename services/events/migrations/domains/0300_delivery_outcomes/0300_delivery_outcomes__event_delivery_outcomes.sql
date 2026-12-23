-- Up Migration

-- Outcome of one `events.deliver` workflow, written by its last step. `events.settlePage` reads
-- the outcome here instead of the DBOS history, which may be gone once the delivery has ended,
-- and deletes the row in the transaction that records the page outcome.
CREATE TABLE "public"."event_delivery_outcomes" (
  workflow_id TEXT NOT NULL,
  PRIMARY KEY(scope_type,scope_id,workflow_id),
  scope_type text NOT NULL CHECK (scope_type IN ('organization','instance')),
  scope_id text NOT NULL CHECK (btrim(scope_id) <> ''),
  succeeded_event_ids TEXT[] NOT NULL,
  failed_event_ids TEXT[] NOT NULL,
  attempts INTEGER NOT NULL,
  error JSONB,
  failures JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT event_delivery_outcomes_attempts_chk CHECK (attempts > 0)
);

-- Rows left by a delivery that ended after its page was settled are removed by the retention.
CREATE INDEX idx_event_delivery_outcomes_created
  ON "public"."event_delivery_outcomes" (created_at,scope_type,scope_id);
