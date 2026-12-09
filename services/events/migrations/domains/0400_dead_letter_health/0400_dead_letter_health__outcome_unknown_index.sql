-- Up Migration

-- The dispatch health snapshot counts deliveries with an unknown outcome every five minutes.
-- Without this partial index the count scans the whole DLQ.
CREATE INDEX idx_dlq_outcome_unknown ON "public"."dead_letter_queue" (failed_at)
  WHERE error_code = 'EVENT_DELIVERY_OUTCOME_UNKNOWN';
