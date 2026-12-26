ALTER TABLE billing.accounts
  ADD COLUMN overdue_since timestamptz,
  ADD COLUMN plan_change jsonb,
  ADD COLUMN lease text,
  ADD COLUMN lease_until timestamptz;

-- The quantity is fixed by the first claim. The request lets the owner continue an open attempt.
ALTER TABLE billing.checkouts
  ADD COLUMN request_id text,
  ADD COLUMN quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
