import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_HISTORY_RETENTION_SECONDS,
  MIN_COMPLETED_HISTORY_MS,
  historyRetentionCutoff,
} from "./historyRetention.js";

test("SC-wfr9: completed history is kept for an hour by default", () => {
  assert.equal(DEFAULT_HISTORY_RETENTION_SECONDS, 3_600);
  assert.equal(historyRetentionCutoff(10_000_000, DEFAULT_HISTORY_RETENTION_SECONDS), 6_400_000);
});

test("SC-wm1a: a short policy does not delete history earlier than one minute", () => {
  const now = 10_000_000;
  assert.equal(historyRetentionCutoff(now, 1), now - MIN_COMPLETED_HISTORY_MS);
  assert.equal(historyRetentionCutoff(now, 120), now - 120_000);
});
