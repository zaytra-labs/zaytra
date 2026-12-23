import "reflect-metadata";
import { aggregateMutationAudit, registerAuditContract } from "@zaytra/event-contracts";
import type { AggregateMutationAuditChange } from "@zaytra/event-contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ZodError } from "zod";
import { getTableName, type Table } from "drizzle-orm";
import { registerGlobalIdTypes } from "@zaytra/graphql-global-id";
import { drizzle } from "drizzle-orm/node-postgres";
import { TransactionManager } from "@zaytra/service-runtime";
import { isolatedPostgres, postgresTestUrl } from "../../../../scripts/testing/postgres.js";
import * as schema from "./models/index.js";
import { encodeAuditIdentity } from "./global-id-where-mappers.js";
import { AuditEntryRepository } from "./AuditEntryRepository.js";
import { AuditIngestion } from "../domain/AuditIngestion.js";
import { Loader } from "../loaders/Loader.js";
import { auditRecordDigest, parseAuditEvent } from "../domain/index.js";

registerGlobalIdTypes({ Monitor: 1100, Probe: 1101 });
registerAuditContract("monitorCreated", {
  service: "monitoring",
  scope: "PROJECT",
  commands: ["createMonitor"],
  targets: ["Monitor"],
  visiblePaths: [],
});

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
    eventType: "auditFactRecorded",
    emitKey: "emit-1",
    eventSequence: 1,
    timestamp: "2026-12-11T00:00:00Z",
    source: "monitoring",
    payload: {
      commandId: "command",
      groupId: "aggregate",
      eventType: "monitorCreated",
      audit: {
        scope: "PROJECT",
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
  };
}

test("SC-a7n8: an unregistered aggregate type is rejected before storing", () => {
  assert.throws(() => parseAuditEvent(monitorEvent("Monitro")), ZodError);
});

test("SC-a7n6: an envelope without operations stores the entry and the aggregate target", async () => {
  const { db, txManager, inserts } = fakeDatabase();
  const repository = new AuditEntryRepository(db as never, txManager as never, "primary");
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

test(
  "application day and publication day are independent for entries and targets",
  { skip: !postgresTestUrl },
  async () => {
    const db = await isolatedPostgres("audit");
    try {
      const connection = drizzle(db.pool, { schema });
      const repository = new AuditEntryRepository(
        connection,
        new TransactionManager(connection),
        "primary",
      );
      const entry = parseAuditEvent(monitorEvent("Monitor"));
      const midnight = entry.occurredAt;
      await repository.append({
        ...entry,
        applications: [
          {
            groupId: "aggregate",
            subject: { type: entry.aggregateType, id: entry.aggregateId },
            positions: [],
            applicationSequence: "1",
            appliedAt: "2026-12-10T23:59:59.999999Z",
          },
        ],
      });
      const input = { organizationId: entry.organizationId, projectId: entry.projectId!, first: 5 };
      for (const targetId of [undefined, encodeAuditIdentity("Monitor", "monitor-1")]) {
        const page = await repository.getConnection({
          ...input,
          where: {
            targetId,
            historyFrom: "2026-12-10T00:00:00Z",
            historyBefore: midnight,
            occurredFrom: midnight,
          },
        });
        assert.deepEqual(
          page.edges.map((edge) => edge.nodeId),
          [entry.eventId],
        );
        assert.equal(page.totalCount, 1);
        assert.equal(
          (await repository.getConnection({ ...input, where: { targetId, historyFrom: midnight } }))
            .totalCount,
          0,
        );
      }
    } finally {
      await db.close();
    }
  },
);

test("SC-h2d7 SC-p7n4: invalid audit ranges and cursors fail before any database read", async () => {
  const repository = new AuditEntryRepository(
    {} as never,
    {
      run() {
        throw new Error("Unexpected database read");
      },
    } as never,
    "primary",
  );
  const scope = { projectId: "p", organizationId: "o", first: 1 };
  for (const where of [
    { occurredFrom: "2026-02-29T00:00:00Z" },
    { occurredTo: "" },
    { historyBefore: "invalid" },
    { historyFrom: "2026-01-02T00:00:00Z", historyBefore: "2026-01-02T01:00:00+01:00" },
    { occurredFrom: "2026-01-02T00:00:00Z", occurredTo: "2026-01-02T00:30:00+01:00" },
    { occurredFrom: "2026-01-01T00:00:00.000002Z", occurredTo: "2026-01-01T00:00:00.000001Z" },
    { targetId: "not-an-id" },
  ]) {
    await assert.rejects(repository.getConnection({ ...scope, where }), /Invalid filter/);
  }
  for (const args of [{ first: 0 }, { first: 101 }, { last: 1 }, { after: "invalid" }]) {
    await assert.rejects(
      repository.getConnection({ ...scope, ...args }),
      (error: Error) => error.name === "InvalidCursorError",
    );
  }
});

test("SC-v5m2 SC-c7q4 verifies distinct pairs together and replays without IAM", async () => {
  const organizationId = "01939040-aaaa-7001-8000-000000000001";
  const owned = "01939040-aaaa-7001-8000-000000000002";
  const other = "01939040-aaaa-7001-8000-000000000003";
  const event = (eventId: string, projectId: string) => {
    const raw = monitorEvent("Monitor");
    return {
      ...raw,
      eventId,
      context: { ...raw.context, organizationId },
      payload: { ...raw.payload, commandId: eventId, audit: { ...raw.payload.audit, projectId } },
    };
  };
  const stored = new Map<string, string>();
  let calls = 0;
  const ingestion = new AuditIngestion(
    {
      recordedDigests: async () => new Map(stored),
      append: async (row) => stored.set(row.eventId, auditRecordDigest(row)),
    },
    async (org, ids) => {
      calls++;
      assert.equal(org, organizationId);
      assert.deepEqual(ids, [owned, other]);
      return [owned];
    },
  );
  const facts = [event("a", owned), event("b", owned), event("c", other)];
  const results = await ingestion.ingest(facts, [true, true, true]);
  assert.deepEqual(
    results.map((r) => r.success),
    [true, true, false],
  );
  assert.equal(stored.size, 2);
  assert.deepEqual(await ingestion.ingest([facts[0]!], [true]), [{ success: true, eventId: "a" }]);
  assert.equal(calls, 1);
});

test("SC-c2u7 database diagnostics never appear in mixed delivery outcomes", async () => {
  const marker = "private-database-message";
  const projectId = "01939040-aaaa-7001-8000-000000000002";
  const events = ["conflict", "retry", "ok"].map((eventId) => {
    const raw = monitorEvent("Monitor");
    return {
      ...raw,
      eventId,
      context: { ...raw.context, organizationId: "01939040-aaaa-7001-8000-000000000001" },
      payload: { ...raw.payload, commandId: eventId, audit: { ...raw.payload.audit, projectId } },
    };
  });
  const worker = new AuditIngestion(
    {
      recordedDigests: async () => new Map(),
      append: async (row) => {
        if (row.eventId === "conflict") {
          throw new Error(marker, {
            cause: { code: "23505", constraint: "audit_entries_subject_sequence_unique" },
          });
        }
        if (row.eventId === "retry") {
          throw new Error(marker);
        }
      },
    },
    async () => [projectId],
  );
  const results = await worker.ingest(events, [true, true, true]);
  assert.deepEqual(
    results.map((r) => (r.success ? "ok" : r.retryable)),
    [false, true, "ok"],
  );
  assert.equal(JSON.stringify(results).includes(marker), false);
});

test(
  "SC-pa64 SC-pa65 SC-pa66 platform replay preserves one redacted projection",
  { skip: !postgresTestUrl },
  async () => {
    const db = await isolatedPostgres("audit");
    try {
      const connection = drizzle(db.pool, { schema });
      const repo = new AuditEntryRepository(
        connection,
        new TransactionManager(connection),
        "primary",
      );
      // Only this isolated replay fixture starts past the retention period.
      await db.pool.query(
        "ALTER TABLE audit.platform_audit_entries ALTER COLUMN retain_until SET DEFAULT now() - interval '1 second'",
      );
      const base = monitorEvent("Monitor");
      registerAuditContract("monitorLinked", {
        service: "monitoring",
        scope: "INSTANCE",
        commands: ["linkMonitor"],
        targets: ["Organization"],
        visiblePaths: [],
      });
      const subject = { type: "Organization", id: "00000000-0000-4000-8000-000000000001" };
      const event = {
        ...base,
        subject,
        context: { instanceId: "primary", correlationId: "internal" },
        actor: { type: "user" as const, id: "private-actor" },
        payload: {
          ...base.payload,
          eventType: "monitorLinked",
          audit: {
            ...base.payload.audit,
            scope: "INSTANCE",
            aggregate: subject,
            projectId: null,
            command: "linkMonitor",
            platform: {
              source: "OPERATOR",
              role: "Owner",
              roleEpoch: 4,
              organizationId: "00000000-0000-4000-8000-000000000001",
              tenantVisible: true,
            },
            operations: [{ type: "link", position: 0, action: "LINK", changes: [] }],
            applications: [
              {
                groupId: "aggregate",
                subject,
                positions: [0],
                appliedAt: base.timestamp,
                applicationSequence: "7",
              },
            ],
          },
        },
      };
      const input = parseAuditEvent(event);
      await Promise.all([repo.append(input), repo.append(input)]);
      await assert.rejects(repo.append({ ...input, actorId: "different" }));
      assert.equal((await db.pool.query("SELECT * FROM audit.platform_audit_entries")).rowCount, 1);
      const rows = (await db.pool.query("SELECT * FROM audit.audit_entries")).rows;
      assert.equal(rows.length, 1);
      assert.equal(rows[0].actor_id, null);
      assert.equal(rows[0].subject_id, input.organizationId);
      assert.equal(await repo.findByEventId(input.eventId, "unrelated", null), null);
      assert.equal(
        await repo.findByEventId(input.eventId, input.organizationId, "other-project"),
        null,
      );
      assert.deepEqual(await repo.findOperations(input.eventId), []);
      await db.pool.query("DELETE FROM audit.platform_audit_entries WHERE instance_id = 'primary'");
      const ingestion = new AuditIngestion(repo, async () => []);
      assert.deepEqual(await ingestion.ingest([event], [true]), [
        { eventId: input.eventId, success: true },
      ]);
      await repo.append(input);
      await assert.rejects(repo.append({ ...input, actorId: "changed-after-retention" }));
      assert.equal((await db.pool.query("SELECT * FROM audit.platform_audit_entries")).rowCount, 0);
      assert.equal((await db.pool.query("SELECT * FROM audit.audit_entries")).rowCount, 1);
    } finally {
      await db.close();
    }
  },
);

test(
  "SC-w9k2 SC-a3r8 SC-ah72: a page and its count share one snapshot, and an omitted count is not read",
  { skip: !postgresTestUrl },
  async () => {
    const db = await isolatedPostgres("audit");
    try {
      // Run a concurrent delivery after the page was read and before the count is read.
      let beforeCount: (() => Promise<unknown>) | undefined;
      let counts = 0;
      const intercepting = new WeakSet<object>();
      db.pool.on("acquire", (client) => {
        if (intercepting.has(client)) {
          return;
        }
        intercepting.add(client);
        const send = client.query.bind(client) as (...args: unknown[]) => unknown;
        const intercepted = async (...args: unknown[]) => {
          const [query] = args as [string | { text: string }];
          if (/\bcount\s*\(/i.test(typeof query === "string" ? query : query.text)) {
            counts += 1;
            const deliver = beforeCount;
            beforeCount = undefined;
            await deliver?.();
          }
          return send(...args);
        };
        client.query = intercepted as unknown as typeof client.query;
      });
      const connection = drizzle(db.pool, { schema });
      const repo = new AuditEntryRepository(
        connection,
        new TransactionManager(connection),
        "primary",
      );
      const base = monitorEvent("Monitor");
      for (const sequence of [1, 2]) {
        await repo.append(
          parseAuditEvent({
            ...base,
            eventId: `event-${sequence}`,
            eventSequence: sequence,
            payload: { ...base.payload, commandId: `command-${sequence}` },
          }),
        );
      }
      const add = async (eventId: string, sequence: number) => {
        const values = JSON.stringify({
          event_id: eventId,
          command_id: eventId,
          event_sequence: sequence,
        });
        for (const table of ["audit_entries", "audit_targets"]) {
          await db.pool.query(
            `INSERT INTO audit.${table}
             SELECT (jsonb_populate_record(source, $1::jsonb)).*
             FROM audit.${table} source WHERE event_id='event-1'`,
            [values],
          );
        }
      };
      const targetId = encodeAuditIdentity("Monitor", "monitor-1");
      let expected = 2;
      for (const where of [undefined, { targetId }]) {
        const read = (includeCount?: boolean) =>
          repo.getConnection({
            first: 10,
            where,
            organizationId: "organization-1",
            projectId: "project-1",
            includeCount,
          });
        const added = `late-${expected}`;
        beforeCount = () => add(added, expected + 1);
        const page = await read();
        assert.equal(beforeCount, undefined);
        assert.equal(page.edges.length, expected);
        assert.equal(page.totalCount, expected);
        assert.equal(
          page.edges.some(({ nodeId }) => nodeId === added),
          false,
        );
        expected += 1;
        const next = await read();
        assert.equal(next.totalCount, expected);
        assert.equal(
          next.edges.some(({ nodeId }) => nodeId === added),
          true,
        );
        const before = counts;
        assert.deepEqual((await read(false)).edges, next.edges);
        assert.equal(counts, before);
      }
    } finally {
      await db.close();
    }
  },
);

registerAuditContract("monitorUpdated", {
  service: "monitoring",
  scope: "PROJECT",
  commands: ["updateMonitor"],
  targets: ["Monitor", "Probe", "Project"],
  visiblePaths: ["name"],
});

const organizationId = "01939040-aaaa-7001-8000-000000000001";
const projectId = "01939040-aaaa-7001-8000-000000000002";
const monitor = { type: "Monitor", id: "monitor-1" };
const probe = { type: "Probe", id: "probe-1" };

/** One operation of an update; the target defaults to the monitor itself. */
function operation(
  position: number,
  target = monitor,
  changes: readonly Record<string, unknown>[] = [],
) {
  return { type: `step-${position}`, position, action: "UPDATE", target, changes };
}

/** A valid applied update of one monitor, as Events delivers it. */
function monitorUpdate(
  eventId: string,
  input: {
    operations?: ReturnType<typeof operation>[];
    sequence?: number;
    appliedAt?: string;
    timestamp?: string;
  } = {},
) {
  const operations = input.operations ?? [operation(0)];
  return {
    eventId,
    eventType: "auditFactRecorded",
    emitKey: `emit-${eventId}`,
    eventSequence: input.sequence ?? 1,
    timestamp: input.timestamp ?? "2026-12-11T10:05:00Z",
    source: "monitoring",
    payload: {
      commandId: `command-${eventId}`,
      groupId: "aggregate",
      eventType: "monitorUpdated",
      audit: {
        kind: "aggregate-mutation",
        schemaVersion: 1,
        scope: "PROJECT",
        projectId,
        action: "UPDATE",
        command: "updateMonitor",
        aggregate: monitor,
        operations,
        ...(operations.length
          ? {
              applications: [
                {
                  groupId: "aggregate",
                  subject: monitor,
                  positions: operations.map(({ position }) => position),
                  applicationSequence: "1",
                  appliedAt: input.appliedAt ?? "2026-12-11T10:00:00Z",
                },
              ],
            }
          : {}),
      },
    },
    context: { organizationId, correlationId: "correlation-1" },
    subject: monitor,
    actor: { type: "user" as "user" | "service" | "system", id: "user-1" as string | undefined },
  };
}

/** The real ingestion over the real store; IAM confirms the project of the tests. */
async function withHistory(
  work: (history: {
    pool: Awaited<ReturnType<typeof isolatedPostgres>>["pool"];
    repo: AuditEntryRepository;
    ingest: (event: unknown) => Promise<unknown>;
    rows: () => Promise<Record<string, unknown[]>>;
  }) => Promise<void>,
) {
  const db = await isolatedPostgres("audit");
  try {
    const connection = drizzle(db.pool, { schema });
    const repo = new AuditEntryRepository(
      connection,
      new TransactionManager(connection),
      "primary",
    );
    const ingestion = new AuditIngestion(repo, async () => [projectId]);
    await work({
      pool: db.pool,
      repo,
      ingest: async (event) => (await ingestion.ingest([event as never], [true]))[0],
      rows: async () => {
        const stored: Record<string, unknown[]> = {};
        for (const table of ["audit_entries", "audit_operations", "audit_targets"]) {
          stored[table] = (await db.pool.query(`SELECT * FROM audit.${table} t ORDER BY t`)).rows;
        }
        return stored;
      },
    });
  } finally {
    await db.close();
  }
}

const rejected = (eventId: string) => ({
  eventId,
  success: false,
  retryable: false,
  code: "AUDIT_EVENT_REJECTED",
  message: "Invalid or conflicting audit fact",
});
const nothing = { audit_entries: [], audit_operations: [], audit_targets: [] };

test(
  "SC-b3k6 SC-f2y7 SC-n8r4 SC-u4p6: an inconsistent envelope is rejected and leaves no audit state",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, rows }) => {
      const event = monitorUpdate("inconsistent");
      const audit = (change: Record<string, unknown>) => ({
        ...event,
        payload: { ...event.payload, audit: { ...event.payload.audit, ...change } },
      });
      const otherProject = { type: "Project", id: "01939040-aaaa-7001-8000-000000000003" };
      const [application] = event.payload.audit.applications!;
      const cases: [string, unknown][] = [
        ["repeated operation position", audit({ operations: [operation(0), operation(0, probe)] })],
        ["aggregate ID", { ...event, subject: { ...monitor, id: "monitor-2" } }],
        ["aggregate type", { ...event, subject: { ...monitor, type: "Probe" } }],
        [
          "aggregate project",
          {
            ...audit({
              aggregate: otherProject,
              applications: [{ ...application, subject: otherProject }],
            }),
            subject: otherProject,
          },
        ],
        ["user without an ID", { ...event, actor: { type: "user" } }],
        ["envelope kind", audit({ kind: "aggregate-snapshot" })],
        ["schema version", audit({ schemaVersion: 2 })],
      ];
      for (const [name, input] of cases) {
        assert.deepEqual(await ingest(input), rejected("inconsistent"), name);
        assert.deepEqual(await rows(), nothing, name);
      }
      // The same event without a defect is accepted, so each case fails for its own reason.
      assert.deepEqual(await ingest(event), { eventId: "inconsistent", success: true });
    }),
);

test(
  "SC-b7v2: an event without an actor is stored as a change of the system without an ID",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, rows }) => {
      const { actor: _actor, ...event } = monitorUpdate("no-actor");
      assert.deepEqual(await ingest({ ...event, parentWorkflowId: "workflow-1" }), {
        eventId: "no-actor",
        success: true,
      });
      const [entry] = (await rows()).audit_entries as Record<string, unknown>[];
      assert.equal(entry!.actor_type, "SYSTEM");
      assert.equal(entry!.actor_id, null);
    }),
);

test(
  "SC-x5d9 SC-f3k9: operations are read by position, and a repeated target is stored and listed once",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, repo, rows }) => {
      const operations = [operation(2, probe), operation(0, monitor), operation(1, probe)];
      assert.deepEqual(await ingest(monitorUpdate("unordered", { operations })), {
        eventId: "unordered",
        success: true,
      });
      const steps = [
        [0, "step-0", "monitor-1"],
        [1, "step-1", "probe-1"],
        [2, "step-2", "probe-1"],
      ];
      const read = [
        await repo.findOperations("unordered"),
        (await repo.findOperationsByEventIds(["unordered"])).get("unordered")!,
      ];
      for (const found of read) {
        assert.deepEqual(
          found.map((row) => [row.position, row.operationType, row.targetId]),
          steps,
        );
      }
      const targets = (await rows()).audit_targets as Record<string, unknown>[];
      assert.deepEqual(targets.map((row) => [row.target_type, row.target_id]).sort(), [
        ["Monitor", "monitor-1"],
        ["Probe", "probe-1"],
      ]);
      for (const target of [monitor, probe]) {
        const page = await repo.getConnection({
          first: 10,
          organizationId,
          projectId,
          where: { targetId: encodeAuditIdentity(target.type as never, target.id) },
        });
        assert.deepEqual(
          page.edges.map(({ nodeId }) => nodeId),
          ["unordered"],
        );
        assert.equal(page.totalCount, 1);
      }
    }),
);

test(
  "SC-w6g3: a redelivery with other content is rejected and the stored record stays as it was",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, rows }) => {
      const event = monitorUpdate("repeated", { operations: [operation(0), operation(1, probe)] });
      assert.deepEqual(await ingest(event), { eventId: "repeated", success: true });
      const before = await rows();
      assert.equal(before.audit_operations!.length, 2);
      for (const changed of [
        { ...event, actor: { type: "user", id: "user-2" } },
        monitorUpdate("repeated", { operations: [operation(0)] }),
        monitorUpdate("repeated", {
          operations: [operation(0), operation(1, { ...probe, id: "probe-2" })],
        }),
      ]) {
        assert.deepEqual(await ingest(changed), rejected("repeated"));
        assert.deepEqual(await rows(), before);
      }
    }),
);

test(
  "SC-m5c1: a visible value outside JSON is rejected before writing and null is stored as null",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, repo, rows }) => {
      const change = (value: unknown) => ({
        path: "name",
        kind: "SET",
        after: { state: "VISIBLE", value },
      });
      const event = (value: unknown) =>
        monitorUpdate("visible", { operations: [operation(0, monitor, [change(value)])] });
      for (const value of [undefined, Number.NaN, Infinity, 1n, new Date(0), () => "name"]) {
        assert.deepEqual(await ingest(event(value)), rejected("visible"), String(value));
        assert.deepEqual(await rows(), nothing, String(value));
      }
      const { kind: _kind, schemaVersion: _version, ...audit } = event(undefined).payload.audit;
      assert.throws(
        () => aggregateMutationAudit("monitorUpdated", audit as never),
        /Invalid audit envelope for monitorUpdated: .*Visible audit values must carry data/,
      );
      assert.deepEqual(await ingest(event(null)), { eventId: "visible", success: true });
      const [stored] = await repo.findOperations("visible");
      assert.deepEqual(stored!.changes as readonly AggregateMutationAuditChange[], [change(null)]);
    }),
);

test(
  "SC-p3d8: history orders stamped groups by application and unstamped events by publication",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, repo }) => {
      const created = monitorUpdate("created", {
        operations: [],
        sequence: 3,
        timestamp: "2026-12-11T09:30:00Z",
      });
      const deliveries = [
        // The later change arrives first, and the earlier one is published after it.
        monitorUpdate("applied-later", {
          sequence: 2,
          appliedAt: "2026-12-11T10:00:00Z",
          timestamp: "2026-12-11T10:05:00Z",
        }),
        monitorUpdate("applied-earlier", {
          sequence: 1,
          appliedAt: "2026-12-11T09:00:00Z",
          timestamp: "2026-12-11T10:10:00Z",
        }),
        {
          ...created,
          payload: {
            ...created.payload,
            eventType: "monitorCreated",
            audit: { ...created.payload.audit, action: "CREATE", command: "createMonitor" },
          },
        },
      ];
      for (const event of deliveries) {
        assert.deepEqual(await ingest(event), { eventId: event.eventId, success: true });
      }
      const page = await repo.getConnection({ first: 10, organizationId, projectId });
      assert.deepEqual(
        page.edges.map(({ nodeId }) => nodeId),
        ["applied-later", "created", "applied-earlier"],
      );
    }),
);

test(
  "SC-v6t1: time bounds are compared as instants whatever their offset is",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, repo }) => {
      await ingest(monitorUpdate("boundary", { timestamp: "2026-12-11T00:00:00Z" }));
      const count = async (occurredFrom: string, occurredTo: string) =>
        (
          await repo.getConnection({
            first: 10,
            organizationId,
            projectId,
            where: { occurredFrom, occurredTo },
          })
        ).totalCount;
      const same = [
        "2026-12-11T00:00:00Z",
        "2026-12-11T05:30:00+05:30",
        "2026-12-10T19:00:00-05:00",
      ];
      for (const from of same) {
        for (const to of same) {
          assert.equal(await count(from, to), 1, `${from} ${to}`);
        }
      }
      // The local date and time look later or earlier than the record, the instant decides.
      assert.equal(await count("2026-12-10T19:00:01-05:00", "2026-12-12T00:00:00Z"), 0);
      assert.equal(await count("2026-12-10T00:00:00Z", "2026-12-11T05:29:59+05:30"), 0);
    }),
);

test(
  "SC-k8a5: repeated reads of one entry in a request are merged with the same result and order",
  { skip: !postgresTestUrl },
  () =>
    withHistory(async ({ ingest, pool, repo }) => {
      const operations = [operation(2), operation(0), operation(1, probe)];
      await ingest(monitorUpdate("shared", { operations }));
      const queries: string[] = [];
      const send = pool.query.bind(pool) as (...args: unknown[]) => unknown;
      pool.query = ((...args: unknown[]) => {
        const [query] = args as [string | { text: string }];
        queries.push(typeof query === "string" ? query : query.text);
        return send(...args);
      }) as typeof pool.query;
      const { auditEntry, auditEntryOperations } = new Loader(
        { entries: repo } as never,
        organizationId,
        projectId,
      );
      const [first, second, order, repeated] = await Promise.all([
        auditEntry.load("shared"),
        auditEntry.load("shared"),
        auditEntryOperations.load("shared"),
        auditEntryOperations.load("shared"),
      ]);
      assert.equal(first?.eventId, "shared");
      assert.deepEqual(second, first);
      assert.deepEqual(await auditEntry.load("shared"), first);
      assert.deepEqual(
        order.map(({ position }) => position),
        [0, 1, 2],
      );
      assert.deepEqual(repeated, order);
      assert.equal(queries.filter((query) => query.includes('"audit_entries"')).length, 1);
      assert.equal(queries.filter((query) => query.includes('"audit_operations"')).length, 1);
    }),
);
