-- Project databases: the services' business DB and the DBOS system DB.
CREATE DATABASE portal;
CREATE DATABASE zaytra_dbos;

\c portal

CREATE SCHEMA dbos;

CREATE TABLE dbos.transaction_completion (
  workflow_id TEXT NOT NULL,
  function_num INT NOT NULL,
  output TEXT,
  error TEXT,
  created_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM now()) * 1000)::bigint,
  PRIMARY KEY (workflow_id, function_num)
);
