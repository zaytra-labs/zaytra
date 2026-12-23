-- Up Migration
-- IAM purge is irreversible. A transient publication error may change while this fence stays set.
ALTER TABLE operations.assignment
  ADD COLUMN purging boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT assignment_purge_inactive CHECK (NOT (purging AND active));

-- Indexed independently of retained workflow history. The caller key is hashed.
CREATE TABLE operations.assignment_command (
  scoped_key text PRIMARY KEY,
  target text NOT NULL,
  command_id text UNIQUE NOT NULL,
  input_digest text NOT NULL
);
CREATE INDEX assignment_command_target ON operations.assignment_command(target);

-- Down Migration
DROP TABLE operations.assignment_command;
ALTER TABLE operations.assignment DROP COLUMN purging;
