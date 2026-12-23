-- Up Migration
CREATE SCHEMA IF NOT EXISTS billing;
CREATE TABLE billing.scan (
  instance text PRIMARY KEY, cursor uuid, completed_at timestamptz
);
CREATE TABLE billing.notice (
  instance text NOT NULL, source text NOT NULL, event_id text NOT NULL,
  org uuid NOT NULL, body jsonb NOT NULL, received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  processed_at timestamptz, PRIMARY KEY (instance, source, event_id)
);
CREATE INDEX notice_by_organization ON billing.notice(instance,org) WHERE processed_at IS NULL;
CREATE TABLE billing.account (
  instance text NOT NULL, org uuid NOT NULL, creation_key text NOT NULL UNIQUE,
  customer_id uuid UNIQUE, owner_id text, history jsonb NOT NULL DEFAULT '{}',
  summary jsonb, updated_at timestamptz, PRIMARY KEY (instance, org)
);
CREATE TABLE billing.command (
  instance text NOT NULL, org uuid NOT NULL, command_key text PRIMARY KEY,
  payload jsonb NOT NULL, receipt jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at timestamptz, FOREIGN KEY (instance, org) REFERENCES billing.account
);
CREATE UNIQUE INDEX one_unresolved_per_customer ON billing.command(instance, org)
  WHERE receipt IS NULL;

-- This block stands in for a provider API. It has its own transactions and independent receipts.
CREATE TABLE billing.mock_customer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), instance text NOT NULL, org uuid NOT NULL,
  creation_key text NOT NULL UNIQUE, owner_id text, email text, state text NOT NULL DEFAULT 'active',
  UNIQUE (instance,org)
);
CREATE TABLE billing.mock_subscription (
  customer_id uuid NOT NULL REFERENCES billing.mock_customer, id text NOT NULL,
  price text NOT NULL, monthly_minor integer NOT NULL CHECK(monthly_minor >= 0),
  active boolean NOT NULL DEFAULT true, PRIMARY KEY(customer_id,id)
);
CREATE TABLE billing.mock_charge (
  id text NOT NULL, customer_id uuid NOT NULL, subscription_id text NOT NULL, price text NOT NULL,
  PRIMARY KEY (customer_id,id),
  charged_at timestamptz NOT NULL, through_at timestamptz NOT NULL CHECK(through_at > charged_at),
  amount_minor integer NOT NULL CHECK(amount_minor >= 0),
  status text NOT NULL CHECK(status IN ('due','paid','credited','refunded')),
  FOREIGN KEY (customer_id,subscription_id) REFERENCES billing.mock_subscription
);
CREATE TABLE billing.mock_adjustment (
  customer_id uuid NOT NULL, charge_id text NOT NULL, outcome text NOT NULL,
  PRIMARY KEY (customer_id,charge_id),
  FOREIGN KEY (customer_id,charge_id) REFERENCES billing.mock_charge,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE billing.mock_receipt (
  command_key text PRIMARY KEY, payload jsonb NOT NULL, result jsonb NOT NULL
);
CREATE TABLE billing.mock_session (
  token uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES billing.mock_customer,
  owner_id text NOT NULL, purpose text NOT NULL CHECK (purpose IN ('payment','portal','checkout')),
  command_key text NOT NULL, charge_ids jsonb NOT NULL, expires_at timestamptz NOT NULL,
  completed_at timestamptz, UNIQUE(customer_id,owner_id,purpose,command_key)
);
CREATE TABLE billing.mock_webhook (
  instance text NOT NULL, org uuid NOT NULL, event_id text NOT NULL, payload jsonb NOT NULL,
  PRIMARY KEY (instance,org,event_id)
);

-- Down Migration
DROP TABLE billing.mock_webhook, billing.mock_session, billing.mock_receipt, billing.mock_adjustment,
  billing.mock_charge, billing.mock_subscription, billing.mock_customer;
DROP TABLE billing.command, billing.account, billing.notice, billing.scan;
