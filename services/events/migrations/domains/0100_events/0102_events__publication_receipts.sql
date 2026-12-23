-- Up Migration
-- Publication identity and numbering outlive expiring transport snapshots.
CREATE TABLE public.event_subject_counters (
  scope_type text NOT NULL CHECK (scope_type IN ('organization','instance')),
  scope_id text NOT NULL CHECK (btrim(scope_id) <> ''),
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  last_number integer NOT NULL CHECK (last_number > 0),
  PRIMARY KEY (scope_type,scope_id, subject_type, subject_id)
);

CREATE TABLE public.event_publications (
  event_id text PRIMARY KEY,
  publication_key text UNIQUE,
  fingerprint text NOT NULL,
  published_at timestamptz NOT NULL,
  event_sequence integer NOT NULL CHECK (event_sequence > 0)
);

CREATE INDEX domain_events_unconfirmed_audit_idx ON public.domain_events
  (scope_type,scope_id, timestamp) WHERE event_type = 'auditFactRecorded' AND status <> 'dispatched';

-- Operators can requeue an unchanged failed fact without reusing a finished DBOS delivery.
ALTER TABLE public.domain_events ADD COLUMN redelivery integer NOT NULL DEFAULT 0;
CREATE TABLE public.audit_redeliveries (
  scope_type text NOT NULL CHECK (scope_type IN ('organization','instance')),
  scope_id text NOT NULL CHECK (btrim(scope_id) <> ''),
  event_id text NOT NULL,
  generation integer NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  requested_by text NOT NULL DEFAULT current_user,
  requested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_type,scope_id,event_id,generation)
);
