CREATE SCHEMA IF NOT EXISTS billing;

-- Scope identifies the deployment, provider, merchant account and sandbox/live mode.
CREATE TABLE billing.accounts (
  scope text NOT NULL,
  org text NOT NULL,
  binding text NOT NULL UNIQUE,
  customer text,
  billing_email text,
  audited_at timestamptz,
  ledger_context text,
  purchase_reviews jsonb NOT NULL DEFAULT '{}',
  subscriptions jsonb NOT NULL DEFAULT '[]',
  review jsonb NOT NULL DEFAULT '[]',
  desired_profile text,
  history jsonb,
  managed jsonb NOT NULL DEFAULT '[]',
  rejection jsonb,
  synchronized boolean NOT NULL DEFAULT false,
  overdue boolean NOT NULL DEFAULT false,
  revision bigint NOT NULL DEFAULT 0,
  pending jsonb CHECK (jsonb_typeof(pending) = 'object'),
  synced_at timestamptz,
  PRIMARY KEY (scope, org),
  UNIQUE (scope, customer)
);

-- The account's customer is immutable. A checkout is linked before the client sees its ID.
CREATE TABLE billing.checkouts (
  scope text NOT NULL,
  transaction_id text,
  price text NOT NULL,
  checkout_key text NOT NULL,
  customer text NOT NULL,
  closed boolean NOT NULL DEFAULT false,
  mismatch boolean NOT NULL DEFAULT false,
  PRIMARY KEY (scope, checkout_key),
  UNIQUE (scope, transaction_id),
  FOREIGN KEY (scope, customer) REFERENCES billing.accounts (scope, customer)
);
CREATE INDEX checkouts_by_customer ON billing.checkouts (scope, customer);

CREATE TABLE billing.receipts (
  scope text NOT NULL,
  event_id text NOT NULL,
  customer text NOT NULL,
  reported_customer text NOT NULL,
  transaction_id text,
  kind text NOT NULL,
  target jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  reconciled_at timestamptz,
  PRIMARY KEY (scope, event_id)
);
CREATE INDEX receipts_unresolved ON billing.receipts (scope, customer)
  WHERE reconciled_at IS NULL;

CREATE TABLE billing.purchases (
  scope text NOT NULL,
  org text NOT NULL,
  purchase text NOT NULL,
  currency text NOT NULL,
  amount numeric(24,0) NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL,
  paid_at timestamptz,
  lines jsonb NOT NULL,
  PRIMARY KEY (scope, purchase),
  UNIQUE (scope, org, purchase),
  FOREIGN KEY (scope, org) REFERENCES billing.accounts
);

CREATE TABLE billing.refunds (
  scope text NOT NULL,
  org text NOT NULL,
  purchase text NOT NULL,
  refund text NOT NULL,
  amount numeric(24,0) NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (scope, refund),
  FOREIGN KEY (scope, org, purchase) REFERENCES billing.purchases (scope, org, purchase)
);

CREATE TABLE billing.credit_entries (
  scope text NOT NULL,
  org text NOT NULL,
  purchase text NOT NULL,
  line text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('grant', 'reversal')),
  delta numeric(30,0) NOT NULL,
  CHECK ((kind = 'grant' AND delta > 0) OR (kind = 'reversal' AND delta < 0)),
  PRIMARY KEY (scope, purchase, line, kind),
  FOREIGN KEY (scope, org, purchase) REFERENCES billing.purchases (scope, org, purchase)
);
CREATE INDEX credits_by_account ON billing.credit_entries (scope, org);

CREATE TABLE billing.notices (
  scope text NOT NULL,
  event_id text NOT NULL,
  org text NOT NULL,
  digest text NOT NULL,
  PRIMARY KEY (scope, event_id)
);
CREATE TABLE billing.scan (
  scope text PRIMARY KEY,
  cursor text
);

CREATE TABLE billing.recovery (
  token_hash text PRIMARY KEY,
  scope text NOT NULL,
  org text NOT NULL,
  owner_id text NOT NULL,
  debt_hash text NOT NULL,
  expires_at timestamptz NOT NULL
);
