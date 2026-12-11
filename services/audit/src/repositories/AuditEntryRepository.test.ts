import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ZodError } from "zod";
import { getTableName, type Table } from "drizzle-orm";
import { registerGlobalIdTypes } from "@zaytra/graphql-global-id";
import { AuditEntryRepository } from "./AuditEntryRepository.js";
import { parseAuditEvent } from "../domain/index.js";

registerGlobalIdTypes({ Monitor: 1100 });

/** Records inserts and fails on an empty `values()`, as Drizzle does. */
function fakeDatabase() {
  const inserts: { table: string; rows: unknown[] }[] = [];
  const db = {
    insert(table: Table) {
      return {
        values(rows: unknown[] | unknown) {
          const list = Array.isArray(rows) ? rows : [rows];
          if (list.length === 0) {
            throw new Error("values() must be called with at least one value");
          }
          inserts.push({ table: getTableName(table), rows: list });
          const result = Promise.resolve([]);
          return Object.assign(result, {
            onConflictDoNothing: () => ({
              returning: async () => [{ eventId: "event-1", recordedAt: "2026-12-11T00:00:00Z" }],
            }),
          });
        },
      };
    },
  };
  const txManager = { getConnection: () => db, run: <T>(work: () => Promise<T>) => work() };
  return { db, txManager, inserts };
}

function monitorEvent(type: string) {
  return {
    eventId: "event-1",
    eventType: "monitorCreated",
    emitKey: "emit-1",
    eventSequence: 1,
    timestamp: "2026-12-11T00:00:00Z",
    source: "monitoring",
    payload: {
      projectId: "project-1",
      audit: {
        kind: "aggregate-mutation",
        schemaVersion: 1,
        projectId: "project-1",
        action: "CREATE",
        command: "createMonitor",
        aggregate: { type, id: "monitor-1" },
        operations: [],
      },
    },
    context: { organizationId: "organization-1", correlationId: "correlation-1" },
    subject: { type, id: "monitor-1" },
  } as never;
}

test("SC-a7n8: an unregistered aggregate type is rejected before storing", () => {
  assert.throws(() => parseAuditEvent(monitorEvent("Monitro")), ZodError);
});

test("SC-a7n6: an envelope without operations stores the entry and the aggregate target", async () => {
  const { db, txManager, inserts } = fakeDatabase();
  const repository = new AuditEntryRepository(db as never, txManager as never);
  const input = parseAuditEvent(monitorEvent("Monitor"));

  assert.deepEqual(await repository.append(input), { recordedAt: "2026-12-11T00:00:00Z" });
  assert.deepEqual(
    inserts.map(({ table }) => table),
    ["audit_entries", "audit_targets"],
  );
  assert.deepEqual(inserts[1]!.rows, [
    {
      eventId: "event-1",
      organizationId: "organization-1",
      targetType: "Monitor",
      targetId: "monitor-1",
    },
  ]);
});
