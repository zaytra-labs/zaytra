-- Up Migration
ALTER TABLE operations.assignment ADD COLUMN scheduled jsonb NOT NULL DEFAULT '[]';
ALTER TABLE operations.snapshot ADD COLUMN unavailable_keys jsonb NOT NULL DEFAULT '[]';

-- Down Migration
ALTER TABLE operations.snapshot DROP COLUMN unavailable_keys;
ALTER TABLE operations.assignment DROP COLUMN scheduled;
