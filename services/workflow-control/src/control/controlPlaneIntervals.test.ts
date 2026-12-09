import assert from "node:assert/strict";
import { test } from "node:test";
import { ConductorControlPlane } from "../api/websocket/conductorControlPlane.js";
import type { Repository } from "../repositories/Repository.js";

const options = {
  appNames: ["application"],
  conductorKey: "key",
  environment: "test",
  databaseRef: "workflows",
  systemSchema: "dbos",
};

test("SC-n4rb: a tick shorter than one second aborts startup", () => {
  assert.throws(
    () => new ConductorControlPlane({} as Repository, { ...options, tickIntervalMs: 500 }),
    /tickIntervalMs must be an integer of at least 1000/,
  );
});

test("SC-n4rb: an expiry pass shorter than the tick aborts startup", () => {
  assert.throws(
    () =>
      new ConductorControlPlane({} as Repository, {
        ...options,
        tickIntervalMs: 5_000,
        expireIntervalMs: 1_000,
      }),
    /expireIntervalMs must be an integer not less than tickIntervalMs/,
  );
});
