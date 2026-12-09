/**
 * Cache tag version schema (ADR-022): `cache.tag_versions`, `cache.epoch`, `cache.tag_changes`.
 *
 * A platform schema without an owning service: `zaytra db migrate` runs these statements in each
 * business database before unit migrations, so each statement is idempotent. PostgreSQL tests
 * create the schema with the same text.
 *
 * - A missing row in `cache.tag_versions` means version `"0"`. Rows are not deleted one by one: a
 *   tag that returned to `0` would make an old L1 or L2 entry valid again. The table is cleared
 *   only as a whole, by an epoch change.
 * - `cache.epoch` is the database epoch: it is part of the L2 namespace. Versions are monotonic
 *   only within one life of the database.
 * - `cache.tag_changes.created_at` is the time of the bump (the last statement of the change
 *   transaction), not of the transaction start.
 */
export const CACHE_SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS cache;
CREATE SEQUENCE IF NOT EXISTS cache.tag_version_seq;
CREATE TABLE IF NOT EXISTS cache.tag_versions (
  tag     text   PRIMARY KEY,
  version bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS cache.epoch (
  id    boolean PRIMARY KEY DEFAULT true CHECK (id),
  value uuid    NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO cache.epoch DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS cache.tag_changes (
  id         bigserial   PRIMARY KEY,
  xid        xid8        NOT NULL DEFAULT pg_current_xact_id(),
  tags       text[]      NOT NULL,
  versions   bigint[]    NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS tag_changes_xid ON cache.tag_changes (xid);
CREATE INDEX IF NOT EXISTS tag_changes_created ON cache.tag_changes (created_at);
`;
