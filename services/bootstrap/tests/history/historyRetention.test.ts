import { test } from "node:test";
import { retentionConfig } from "./retentionConfig.js";
import assert from "node:assert/strict";
import {
  DEFAULT_HISTORY_RETENTION_SECONDS,
  MIN_COMPLETED_HISTORY_MS,
  historyRetentionCutoff,
  prepareHistoryRetention,
} from "../../src/history/historyRetention.js";

test("SC-wfr9: completed history is kept for an hour by default", () => {
  assert.equal(DEFAULT_HISTORY_RETENTION_SECONDS, 3_600);
  assert.equal(historyRetentionCutoff(10_000_000, DEFAULT_HISTORY_RETENTION_SECONDS), 6_400_000);
});

test("SC-wm1a: a short policy does not delete history earlier than one minute", () => {
  const now = 10_000_000;
  assert.equal(historyRetentionCutoff(now, 1), now - MIN_COMPLETED_HISTORY_MS);
  assert.equal(historyRetentionCutoff(now, 120), now - 120_000);
});

const db = { host: "localhost", port: 5432, database: "business", user: "test", password: "" };

test("SC-gcp8: retained executors cannot start history cleanup", () => {
  const config = retentionConfig(db);
  config.runtimes.scheduler.roles.push("worker");
  const previous = process.env.ZAYTRA_RETAINED_EXECUTOR;
  try {
    process.env.ZAYTRA_RETAINED_EXECUTOR = "true";
    assert.equal(prepareHistoryRetention(config, db), undefined);
    delete process.env.ZAYTRA_RETAINED_EXECUTOR;
    assert.equal(typeof prepareHistoryRetention(config, db), "function");
    for (const runtime of ["api", "worker"]) {
      config.global.runtime = runtime;
      assert.equal(prepareHistoryRetention(config, db), undefined);
    }
  } finally {
    if (previous === undefined) {
      delete process.env.ZAYTRA_RETAINED_EXECUTOR;
    } else {
      process.env.ZAYTRA_RETAINED_EXECUTOR = previous;
    }
  }
});

test("SC-gcp9: cleanup rejects a different checkpoint database on API or worker runtimes", () => {
  for (const role of ["api", "worker"]) {
    for (const change of [{ host: "other" }, { port: 5433 }, { database: "other" }]) {
      const config = retentionConfig(db);
      config.runtimes[role].services = ["jobs"];
      config.runtimes[role === "api" ? "worker" : "api"].services = ["maintenance"];
      config.services.jobs.db = { ...db, ...change };
      assert.throws(
        () => prepareHistoryRetention(config, db),
        new RegExp(`Runtime "${role}".*service "jobs"`),
      );
    }
  }
});
