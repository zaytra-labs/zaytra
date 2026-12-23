import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeGlobalIdByType, registerGlobalIdTypes } from "@zaytra/graphql-global-id";
import {
  encodeAuditEntryId,
  decodeAuditEntryId,
} from "../../repositories/global-id-where-mappers.js";
import { mapAuditEntry } from "./AuditEntryMapper.js";

test("federation preserves the entry scope independently of the selected project", () => {
  for (const scope of ["PROJECT", "ORGANIZATION"] as const) {
    const eventId = "event:1";
    assert.deepEqual(decodeAuditEntryId(encodeAuditEntryId(eventId, scope)), { eventId, scope });
  }
});

registerGlobalIdTypes({ Monitor: 1100 });

function entry(type: string) {
  return {
    eventId: "event-1",
    eventSequence: 1,
    eventType: "monitorUpdated",
    occurredAt: "2026-12-11T00:00:00Z",
    recordedAt: "2026-12-11T00:00:00Z",
    action: "UPDATE",
    command: "updateMonitor",
    aggregateType: type,
    aggregateId: "monitor-1",
    actorType: "SYSTEM",
    actorId: null,
    sourceService: "monitoring",
    parentWorkflowId: null,
    correlationId: "correlation-1",
    scope: "PROJECT",
    groupId: "group-1",
    commandId: "cmd",
    applications: [
      {
        groupId: "group-1",
        positions: [0],
        subject: { type, id: "monitor-1" },
        appliedAt: "2026-12-11T00:00:00Z",
        applicationSequence: "1",
      },
    ],
  } as never;
}

const operations = (type: string) =>
  [
    {
      position: 0,
      operationType: "updateMonitor",
      action: "UPDATE",
      targetType: type,
      targetId: "monitor-1",
      changes: [],
    },
  ] as never;

test("a registered identity type is returned as a Global ID", async () => {
  const mapped = await mapAuditEntry(entry("Monitor"), {} as never, operations("Monitor"));
  assert.equal(decodeGlobalIdByType(mapped.aggregate.id, "Monitor" as never), "monitor-1");
  assert.equal(
    decodeGlobalIdByType(mapped.applications[0]!.subject.id, "Monitor" as never),
    "monitor-1",
  );
});

test("SC-a7p2: an entry whose identity type is no longer registered stays readable", async () => {
  const mapped = await mapAuditEntry(entry("Retired"), {} as never, operations("Retired"));
  assert.deepEqual(mapped.aggregate, { type: "Retired", id: "monitor-1" });
  assert.deepEqual(mapped.applications[0]!.subject, { type: "Retired", id: "monitor-1" });
  assert.deepEqual(mapped.operations[0]!.target, { type: "Retired", id: "monitor-1" });
});
