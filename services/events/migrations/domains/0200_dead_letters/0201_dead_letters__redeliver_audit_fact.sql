-- Up Migration
CREATE FUNCTION public.redeliver_audit_fact(kind text, scope_key text, fact text, reason text)
RETURNS integer LANGUAGE sql SECURITY INVOKER AS $$
  WITH requeued AS (
    UPDATE public.domain_events
    SET status='pending', redelivery=redelivery+1, locked_by=NULL,
        dispatch_started_at=NULL, dispatch_completed_at=NULL,
        dispatch_position=nextval('public.domain_events_dispatch_position_seq'),
        updated_at=now()
    WHERE scope_type=$1 AND scope_id=$2 AND event_id=$3
      AND event_type='auditFactRecorded' AND status='failed'
    RETURNING scope_type,scope_id,event_id,redelivery
  ), retried AS (
    UPDATE public.dead_letter_queue AS dlq SET status = 'retried'
    FROM requeued AS r
    WHERE dlq.event_id = r.event_id AND dlq.scope_type=r.scope_type AND dlq.scope_id=r.scope_id
      AND dlq.status = 'failed'
  )
  INSERT INTO public.audit_redeliveries(scope_type,scope_id,event_id,generation,reason)
  SELECT scope_type,scope_id,event_id,redelivery,$4 FROM requeued
  RETURNING generation;
$$;
REVOKE EXECUTE ON FUNCTION public.redeliver_audit_fact(text,text,text,text) FROM PUBLIC;
