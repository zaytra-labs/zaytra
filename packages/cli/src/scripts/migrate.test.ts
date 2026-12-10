import assert from "node:assert/strict";
import { it } from "node:test";
import { postgresVersionError } from "./migrate.js";

it("accepts PostgreSQL 18 and newer", () => {
  assert.equal(postgresVersionError(180000), undefined);
  assert.equal(postgresVersionError(180003), undefined);
  assert.equal(postgresVersionError(190001), undefined);
});

it("rejects PostgreSQL older than 18 with the reason", () => {
  assert.equal(
    postgresVersionError(160015),
    "PostgreSQL 18 or newer is required (migrations use uuidv7()); the server runs PostgreSQL 16",
  );
});
