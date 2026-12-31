import assert from "node:assert/strict";
import test from "node:test";
import { assess, confirmed, hasConfirmedReport, history, telemetry } from "./history.js";
import {
  closedHour,
  entry,
  fingerprint,
  type Entry,
  type Period,
  type Snapshot,
  type Version,
} from "./model.js";
import { blocking, reconcile } from "./reconcile.js";
import { confirmVersion, type Archive } from "./s3.js";

const window = closedHour(
  "primary",
  "2024-01-02T03:00:00.000000Z",
  Date.parse("2024-01-02T04:00:00Z"),
);
const row: Entry = {
  source: "iam",
  kind: "events",
  eventId: "a".repeat(32),
  digest: "b".repeat(64),
  recordedAt: "2024-01-02T03:04:06.000000Z",
  occurredAt: "2024-01-02T03:04:05.000000Z",
  retainUntil: "2025-03-01T00:00:00.000000Z",
  details: {
    schemaVersion: 1,
    action: "changeOperatorRole",
    scope: "INSTANCE",
    actorType: "OPERATOR",
    result: "ALLOWED",
    targetRef: "3".repeat(64),
    sequence: 12,
  },
};
const { source, kind, eventId, occurredAt, digest } = row;
const action = { source, kind, eventId, occurredAt };
const publication = { ...action, digest, publishedAt: occurredAt, sequence: 12 };
const input: Snapshot = {
  actions: [action],
  publications: [publication],
  accepted: [row],
  unknown: [],
  unavailable: [],
};
const deliver = { deliver: true, externalInventory: false };

class MemoryArchive implements Archive {
  versions: { value: unknown; receipt: Version }[] = [];
  down = false;
  loseResponse = false;
  async *list() {
    if (this.down) {
      throw Error("offline");
    }
    yield* this.versions;
  }
  async append(_window: Period, value: unknown) {
    const receipt = {
      versionId: String(this.versions.length + 1),
      hash: fingerprint(value),
      archivedAt: "2024-01-02T04:05:00.000000Z",
      retainUntil: "2030-01-01T00:00:00.000000Z",
    };
    this.versions.push({ value, receipt });
    if (this.loseResponse) {
      throw Error("connection lost after put");
    }
    return receipt;
  }
}

test("SC-h8gp distinguishes missing source, delivery, archive, collisions and unknown outcomes", () => {
  const cases: [Partial<Snapshot>, string, string][] = [
    [{ publications: [], accepted: [] }, "source", "missing"],
    [
      { actions: [{ ...action, application: { sequence: "1", positions: [3] } }] },
      "audit",
      "mismatch",
    ],
    [{ accepted: [] }, "audit", "missing"],
    [{}, "archive", "missing"],
    [{ publications: [publication, publication] }, "source", "duplicate"],
    [{ publications: [{ ...publication, digest: "a".repeat(64) }] }, "audit", "mismatch"],
    [{ unknown: [eventId] }, "audit", "unknown"],
  ];
  for (const [change, stage, code] of cases) {
    const issues = reconcile(window, { ...input, ...change }, []);
    assert.ok(issues.some((i) => i.stage === stage && i.code === code));
    assert.ok(blocking(issues));
  }
  const offline = reconcile(
    window,
    {
      ...input,
      publications: [],
      accepted: [],
      unavailable: [{ stage: "source", code: "unavailable" }],
    },
    [],
  );
  assert.deepEqual(offline, [{ stage: "source", code: "unavailable" }]);
});

test("SC-h8rt a lost acknowledgement and a late denial never replay or replace a stored event", async () => {
  const archive = new MemoryArchive();
  const reports = new MemoryArchive();
  archive.loseResponse = true;
  const failed = await assess(window, input, archive, deliver);
  assert.equal(telemetry(failed.assessment).level, "critical");
  assert.ok(failed.assessment.oldestMissingSeconds);
  await reports.append(window, failed.assessment);
  archive.loseResponse = false;
  const retried = await assess(window, input, archive, deliver);
  assert.equal(retried.assessment.delivered.length, 0);
  assert.equal(await hasConfirmedReport(reports, retried.assessment), false);
  await reports.append(window, retried.assessment);
  assert.equal(await hasConfirmedReport(reports, retried.assessment), true);
  const denial: Entry = {
    ...row,
    kind: "disclosure",
    eventId: "ddcbda82-e47b-47bd-8ff5-f2831a6369cb",
    recordedAt: window.to,
    details: { ...row.details, action: "operators.accessDenied", result: "DENIED" },
  };
  const later = { ...input, accepted: [row, denial] };
  const readOnly = await assess(window, later, archive, { ...deliver, deliver: false });
  assert.equal(archive.versions.length, 1);
  assert.ok(blocking(readOnly.assessment.issues));
  const repaired = await assess(window, later, archive, deliver);
  assert.equal(archive.versions.length, 2);
  assert.deepEqual(repaired.assessment.delivered, ["disclosure/iam/" + denial.eventId]);
  assert.equal(telemetry(repaired.assessment).level, "warning");
  assert.equal(await hasConfirmedReport(reports, repaired.assessment), false);
  await reports.append(window, repaired.assessment);
  const timeline = [];
  for await (const event of history(reports, window)) {
    timeline.push(telemetry(event.assessment).level);
  }
  assert.deepEqual(timeline, ["critical", "info", "warning"]);
  await reports.append(window, {
    ...repaired.assessment,
    observedAt: "2099-01-01T00:00:00.000000Z",
    issues: [{ stage: "source", code: "unavailable" }],
  });
  assert.equal(await hasConfirmedReport(reports, repaired.assessment), false);
  assert.deepEqual(
    repaired.stored.map((s) => s.row.eventId),
    [eventId, denial.eventId],
  );
});

test("SC-h8rt an unreachable archive leaves local receipts intact and reports storage risk", async () => {
  const archive = new MemoryArchive();
  archive.down = true;
  const result = await assess(window, input, archive, deliver);
  assert.deepEqual(result.assessment.issues, [{ stage: "archive", code: "unavailable" }]);
  assert.notEqual(result.assessment.retentionHeadroomSeconds, null);
  assert.deepEqual(input.accepted, [row]);
  assert.equal(archive.versions.length, 0);
});

test("SC-h8id archive duplicates, extra IDs, changed fields and cross-instance reads are rejected", async () => {
  const archive = new MemoryArchive();
  const { stored } = await assess(window, input, archive, deliver);
  const copy = { ...row, details: { ...row.details, result: "DENIED" as const } };
  const collision = await assess(window, { ...input, accepted: [copy] }, archive, deliver);
  assert.ok(
    collision.assessment.issues.some((i) => i.code === "mismatch" && i.stage === "archive"),
  );
  assert.equal(archive.versions.length, 1);
  assert.ok(reconcile(window, input, [...stored, ...stored]).some((i) => i.code === "duplicate"));
  assert.ok(
    reconcile(window, { ...input, accepted: [] }, stored).some((i) => i.code === "unexpected"),
  );
  await assert.rejects(confirmed(archive, { ...window, instance: "different" }), /SCOPE/);
  assert.throws(() => entry.parse({ ...row, details: { ...row.details, reason: "free text" } }));
  assert.throws(() => closedHour("primary", window.from, Date.parse(window.to) - 1));
  assert.throws(() => closedHour("primary", row.occurredAt));
});

test("SC-h8lk only a checksum-matched, protected, unexpired object version is a receipt", () => {
  const metadata = {
    VersionId: "v1",
    ObjectLockMode: "COMPLIANCE",
    LastModified: window.to,
    ObjectLockRetainUntilDate: "2025-02-01T00:00:00Z",
    ChecksumSHA256: Buffer.from(digest, "hex").toString("base64"),
  };
  const verify = (fields: Record<string, unknown>) =>
    confirmVersion({ ...metadata, ...fields }, digest, "v1", 365, Date.parse(window.to));
  assert.equal(verify({}).versionId, "v1");
  for (const invalid of [
    { ObjectLockMode: "GOVERNANCE" },
    { VersionId: "v2" },
    { VersionId: "null" },
    { ObjectLockRetainUntilDate: window.to },
    { ChecksumSHA256: "wrong" },
  ]) {
    assert.throws(() => verify(invalid));
  }
});
