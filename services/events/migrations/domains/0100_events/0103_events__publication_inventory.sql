-- Up Migration
-- Publication receipts already outlive dispatch snapshots. No new payload, queue or delivery flag.
ALTER TABLE public.event_publications ADD COLUMN audit_receipt jsonb;
CREATE INDEX audit_publication_time ON public.event_publications
  ((audit_receipt->>'instanceId'), published_at) WHERE audit_receipt IS NOT NULL;
CREATE INDEX audit_publication_action ON public.event_publications
  ((audit_receipt->>'instanceId'), (audit_receipt->>'occurredAt')) WHERE audit_receipt IS NOT NULL;

CREATE VIEW public.audit_publications AS
SELECT audit_receipt->>'instanceId' AS instance_id, event_id,
       audit_receipt->>'source' AS source, audit_receipt->>'digest' AS digest,
       audit_receipt->>'occurredAt' AS occurred_at, event_sequence, published_at
FROM public.event_publications WHERE audit_receipt IS NOT NULL;
REVOKE ALL ON public.audit_publications FROM PUBLIC;
