import assert from "node:assert/strict";
import { test } from "node:test";
import type { Metrics } from "@zaytra/observability";
import { createSecuritySignalAdapter } from "../../src/securitySignals.js";

type Sample = { name: string; labels: object; value: number };

/** Records every write, so a test sees names, labels and values without a registry. */
function recorder() {
  const samples: Sample[] = [];
  const metrics = new Proxy({} as Metrics, {
    get(_target, name: string) {
      const write = (labels: object | number = {}, value?: number) =>
        typeof labels === "number"
          ? samples.push({ name, labels: {}, value: labels })
          : samples.push({ name, labels, value: value ?? 1 });
      return { inc: write, set: write };
    },
  });
  return { samples, metrics };
}

test("SC-s7sg counters exist before the first failure only where IAM runs", () => {
  const iam = recorder();
  createSecuritySignalAdapter(iam.metrics, ["iam"]);
  assert.ok(iam.samples.every(({ value }) => value === 0));
  assert.ok(iam.samples.some(({ name }) => name === "iamUnrecordedRevocations"));
  const events = recorder();
  createSecuritySignalAdapter(events.metrics, ["events"]);
  assert.deepEqual(events.samples, []);
});

test("SC-s7sg an unknown phase does not create a new label", () => {
  const { samples, metrics } = recorder();
  const report = createSecuritySignalAdapter(metrics, []);
  report({ kind: "iam_audit_append", phase: "user-42", outcome: "system_error" });
  report({ kind: "iam_unrecorded_revocation" });
  assert.deepEqual(samples, [
    { name: "iamAuditAppends", labels: { phase: "result", outcome: "system_error" }, value: 1 },
    { name: "iamUnrecordedRevocations", labels: {}, value: 1 },
  ]);
});

test("SC-ze9h publishes the delay with the time of the measurement", () => {
  const { samples, metrics } = recorder();
  createSecuritySignalAdapter(metrics, ["events"])({
    kind: "event_delivery_health",
    health: {
      oldestUnfinishedSeconds: 1200,
      auditOldestPendingSeconds: 900,
      auditFailed: 2,
      staleClaimed: 0,
      staleDispatching: 1,
      scopesWithFullWindow: 0,
      outcomeUnknownDeadLetters: 3,
    },
  });
  const ages = samples.filter(({ name }) => name === "eventsOldestUnfinished");
  assert.deepEqual(
    ages.map(({ labels, value }) => [labels, value]),
    [
      [{ kind: "all" }, 1200],
      [{ kind: "audit" }, 900],
    ],
  );
  const measured = samples.find(({ name }) => name === "eventsHealthTimestamp")!.value;
  assert.ok(Math.abs(measured - Date.now() / 1000) < 5);
});
