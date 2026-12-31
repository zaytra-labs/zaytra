import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  aggregateMutationAudit,
  canonicalJson,
  publicationIdentity,
  registerAuditContract,
  type DomainEvent,
} from "@zaytra/event-contracts";
import { buildIdempotencyKey, DBOS, TransactionManager } from "@zaytra/service-runtime";
import {
  contend,
  isolatedPostgres,
  postgresTestUrl,
} from "../../../../scripts/testing/postgres.js";
import { DispatchScheduler } from "../DispatchScheduler.js";
import * as schema from "../repositories/models/index.js";
import { Repository } from "../repositories/Repository.js";
import { planDispatchPage } from "../workflows/EventDispatchPageWorkflow.js";
import { DISPATCH_WINDOW } from "../workflows/EventDispatchPolicy.js";
import {
  resolveEventSnapshots,
  toDomainEvent,
  toEventReference,
} from "../workflows/EventSnapshot.js";
import { AcceptDispatchPageScript } from "../scripts/DispatchScripts.js";
import { startHttpRuntimes } from "../../__tests__/support/httpRuntimes.js";
import {
  gate,
  startEventsRuntime,
  stopped,
  until,
  type EventsRuntime,
} from "../../__tests__/support/eventsRuntime.js";

const integration = postgresTestUrl ? describe : describe.skip;
integration("Events PostgreSQL 18", () => {
  let db: Awaited<ReturnType<typeof isolatedPostgres>>;
  beforeAll(async () => {
    db = await isolatedPostgres("events");
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });

  it("SC-pa66 rolls back public events on a fact conflict and accepts identical recovery once", async () => {
    const connection: NodePgDatabase<typeof schema> = drizzle(db.pool, { schema });
    const instanceId = randomUUID();
    const repo = new Repository(
      connection,
      new TransactionManager(connection),
      {} as never,
      instanceId,
    );
    const event = {
      eventId: randomUUID(),
      eventType: "instanceUpdated",
      source: "example",
      parentWorkflowId: randomUUID(),
      emitKey: "mutation",
      subject: { type: "User", id: randomUUID() },
      timestamp: new Date().toISOString(),
      context: { instanceId, correlationId: randomUUID() },
      payload: {},
    };
    const fact = {
      ...event,
      eventId: randomUUID(),
      eventType: "auditFactRecorded",
      emitKey: randomUUID(),
      payload: {
        eventType: event.eventType,
        commandId: event.parentWorkflowId,
        groupId: "access",
        audit: {
          aggregate: event.subject,
          scope: "INSTANCE",
          platform: { source: "SYSTEM" },
          projectId: null,
          action: "UPDATE",
          command: "changeAccess",
          schemaVersion: 1,
          operations: [],
        },
      },
    };
    const publish = () => repo.persistPendingEvent(event, [fact]);
    const receipt = await publish();
    expect(receipt.timestamp).toMatch(/\.\d{6}Z$/);
    expect(await publish()).toEqual(receipt);
    expect(
      (
        await db.pool.query(
          "SELECT timestamp=$2::timestamptz AS exact FROM domain_events WHERE event_id=$1",
          [event.eventId, receipt.timestamp],
        )
      ).rows[0].exact,
    ).toBe(true);
    const inventory = await db.pool.query(
      "SELECT * FROM public.audit_publications WHERE instance_id=$1",
      [instanceId],
    );
    expect(inventory.rows).toHaveLength(1);
    expect(inventory.rows[0]).toMatchObject({
      event_id: fact.eventId,
      source: event.source,
      digest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    await expect(
      repo.persistPendingEvent({ ...event, eventId: randomUUID(), emitKey: "other" }, [
        { ...fact, payload: { groupId: "changed" } },
      ]),
    ).rejects.toThrow("Conflicting immutable publication");
    await expect(
      repo.persistPendingEvent({
        ...event,
        eventId: randomUUID(),
        context: { organizationId: instanceId, correlationId: randomUUID() },
      }),
    ).rejects.toThrow();
    expect(
      (
        await db.pool.query(
          "SELECT event_id FROM domain_events WHERE scope_id=$1 ORDER BY event_sequence",
          [instanceId],
        )
      ).rows,
    ).toEqual([{ event_id: event.eventId }, { event_id: fact.eventId }]);
  });

  const organizationLog = () => {
    const connection: NodePgDatabase<typeof schema> = drizzle(db.pool, { schema });
    const tx = new TransactionManager(connection);
    const organizationId = randomUUID();
    const event = (subjectId: string, payload: unknown = {}) => ({
      eventId: randomUUID(),
      eventType: "documentUpdated",
      source: "documents",
      emitKey: randomUUID(),
      subject: { type: "Document", id: subjectId },
      timestamp: new Date().toISOString(),
      context: { organizationId, correlationId: randomUUID() },
      payload,
    });
    const scope = { scopeType: "organization" as const, scopeId: organizationId };
    const repo = new Repository(connection, tx, {} as never, "test");
    const accept = (pageId: string) => tx.run(() => repo.acceptDispatchPage(scope, pageId));
    return { tx, repo, scope, event, accept };
  };

  it("SC-tm20 keeps snapshot bytes and the original timestamp after replay", async () => {
    const { repo, event } = organizationLog();
    const source = event(randomUUID(), { text: "2026-01-01 01:02:03.123456+00" });
    const first = await repo.persistPendingEvent(source);
    const read = async () =>
      (
        await drizzle(db.pool)
          .select()
          .from(schema.domainEvents)
          .where(eq(schema.domainEvents.eventId, first.eventId))
      )[0]!;
    const record = await read();
    const reference = toEventReference(record);
    expect(record.timestamp).toBe(first.timestamp);
    expect(reference.snapshotBytes).toBe(Buffer.byteLength(canonicalJson(toDomainEvent(record))));
    expect(await repo.persistPendingEvent(source)).toEqual(first);
    const retry = await read();
    expect(toEventReference(retry)).toEqual(reference);
    expect(resolveEventSnapshots([reference], [retry])).toEqual([toDomainEvent(record)]);
    const adjacent = { ...retry, timestamp: "2026-01-01T01:02:03.123457Z" };
    const exact = { ...retry, timestamp: "2026-01-01T01:02:03.123456Z" };
    const shifted = { ...retry, timestamp: "2026-01-01T03:02:03.123456+02:00" };
    expect(toEventReference(exact)).toEqual(toEventReference(shifted));
    expect(() => resolveEventSnapshots([toEventReference(exact)], [adjacent])).toThrow("integrity");
  });

  it("SC-r3b9: a payload without a stable fingerprint leaves no event and no number", async () => {
    const { repo, event, accept } = organizationLog();
    const subjectId = randomUUID();
    for (const payload of [() => 1, Symbol("payload"), 1n]) {
      await expect(repo.persistPendingEvent(event(subjectId, payload))).rejects.toThrow();
    }
    // A page of the organization is empty, so there is nothing to call a handler with.
    expect(await accept("page")).toEqual({ kind: "empty" });
    expect(await repo.persistPendingEvent(event(subjectId))).toMatchObject({ eventSequence: 1 });
  });

  it("SC-g4p4: a scope has claimable events only without claimed rows and with room in the window", async () => {
    const { tx, repo, scope, event, accept } = organizationLog();
    const claimable = () => repo.hasClaimableEvents(scope);
    expect(await claimable()).toBe(false);
    const first = event(randomUUID());
    await repo.persistPendingEvent(first);
    expect(await claimable()).toBe(true);
    expect(await repo.hasClaimableEvents({ scopeType: "instance", scopeId: scope.scopeId })).toBe(
      false,
    );

    expect(await accept("page")).toMatchObject({ kind: "claimed" });
    await repo.persistPendingEvent(event(randomUUID()));
    expect(await claimable()).toBe(false);
    await tx.run(() =>
      repo.markPageDispatching({
        scope,
        pageId: "page",
        delivered: [first.eventId],
        unsubscribed: [],
      }),
    );
    expect(await claimable()).toBe(true);

    // The first event takes one place of the window, the copies take the rest.
    await db.pool.query(
      `INSERT INTO domain_events (event_id, event_type, event_sequence, source, timestamp,
         scope_type, scope_id, correlation_id, emit_key, payload, payload_hash, status,
         dispatch_position, locked_by, dispatch_started_at, subject_type, subject_id,
         actor_type, actor_id)
       SELECT gen_random_uuid()::text, event_type, event_sequence + n, source, timestamp,
         scope_type, scope_id, correlation_id, emit_key, payload, payload_hash, status,
         nextval('domain_events_dispatch_position_seq'), locked_by, dispatch_started_at,
         subject_type, subject_id, actor_type, actor_id
       FROM domain_events, generate_series(1, $2::int) AS n WHERE event_id=$1`,
      [first.eventId, DISPATCH_WINDOW - 1],
    );
    expect(await claimable()).toBe(false);
  });

  it("SC-ai68: positions follow the subject sequence, not the start of the transactions", async () => {
    const { tx, repo, scope, event, accept } = organizationLog();
    // The page boundary falls between the two events of the subject.
    for (let index = 0; index < 499; index++) {
      await repo.persistPendingEvent(event(`filler-${index}`));
    }
    const subjectId = randomUUID();
    const [first, second] = [event(subjectId), event(subjectId)];
    let secondStarted!: () => void;
    let firstStored!: () => void;
    const started = new Promise<void>((resolve) => (secondStarted = resolve));
    const stored = new Promise<void>((resolve) => (firstStored = resolve));
    const later = tx.run(async () => {
      await repo.connection.execute(sql`SELECT pg_current_xact_id()`);
      secondStarted();
      await stored;
      return repo.persistPendingEvent(second);
    });
    await started;
    const earlier = await tx.run(async () => {
      const receipt = await repo.persistPendingEvent(first);
      firstStored();
      // Commits only when the older transaction already waits for the subject.
      for (let waiting = 0; !waiting;) {
        const locks = await db.pool.query(
          `SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND NOT granted
             AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`,
        );
        waiting = locks.rows[0].n;
      }
      return receipt;
    });
    expect([earlier.eventSequence, (await later).eventSequence]).toEqual([1, 2]);

    const pages = [];
    for (const pageId of ["page-1", "page-2"]) {
      const page = await accept(pageId);
      if (page.kind !== "claimed") {
        throw new Error(`Unexpected page: ${page.kind}`);
      }
      const eventIds = page.records.map(({ eventId }) => eventId);
      await tx.run(() =>
        repo.markPageDispatching({ scope, pageId, delivered: eventIds, unsubscribed: [] }),
      );
      pages.push(page.records);
    }
    expect(pages.map((page) => page.length)).toEqual([500, 1]);
    const handler = {
      serviceName: "search",
      action: "search.documentUpdated",
      retryPolicy: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 },
    };
    const deliveries = pages
      .flatMap((page) =>
        planDispatchPage(page.map(toEventReference), [
          { eventType: "documentUpdated", singles: [handler], batches: [] },
        ]),
      )
      .filter(({ eventRefs }) => eventRefs[0]!.subject.id === subjectId);
    expect(deliveries.map(({ eventRefs }) => eventRefs[0]!.eventId)).toEqual([
      first.eventId,
      second.eventId,
    ]);
    // One ordering key is one queue partition with a concurrency of one.
    expect(new Set(deliveries.map(({ orderingKey }) => orderingKey)).size).toBe(1);
  }, 30_000);

  it.each(["organization", "instance"] as const)(
    "only the current %s redelivery can resolve its audit dead letter",
    async (kind) => {
      const connection: NodePgDatabase<typeof schema> = drizzle(db.pool, { schema });
      const tx = new TransactionManager(connection);
      const organizationId = randomUUID(),
        eventId = randomUUID(),
        pageId = randomUUID(),
        retry = randomUUID();
      const repo = new Repository(connection, tx, {} as never, organizationId);
      const scope = { scopeType: kind, scopeId: organizationId };
      const eventType = "auditFactRecorded";
      await repo.persistPendingEvent({
        eventId,
        eventType,
        source: "media",
        emitKey: "purge",
        subject: { type: "File", id: randomUUID() },
        timestamp: new Date().toISOString(),
        context: {
          ...(kind === "organization" ? { organizationId } : { instanceId: organizationId }),
          correlationId: randomUUID(),
        },
        payload: {
          eventType: "projectFilePurged",
          commandId: eventId,
          groupId: "file",
          audit: {
            aggregate: { type: "File", id: eventId },
            scope: kind === "instance" ? "INSTANCE" : "ORGANIZATION",
            ...(kind === "instance" ? { platform: { source: "SYSTEM" } } : {}),
            projectId: null,
            action: "DELETE",
            command: "deleteFile",
            schemaVersion: 1,
            operations: [],
          },
        },
      });
      const status = async () =>
        (await db.pool.query("SELECT status FROM dead_letter_queue WHERE event_id=$1", [eventId]))
          .rows[0].status;
      const fail = () =>
        tx.run(() =>
          repo.settlePage({
            scope,
            pageId,
            deliveryWorkflowIds: [],
            dispatched: [],
            failed: [eventId],
            failures: [
              {
                eventId,
                eventType,
                scope,
                handler: { service: "audit", action: "record" },
                attempts: 1,
                error: "unknown",
                errorCode: "EVENT_DELIVERY_OUTCOME_UNKNOWN",
              },
            ],
          }),
        );
      await tx.run(() => repo.acceptDispatchPage(scope, pageId));
      await fail();
      expect(await status()).toBe("failed");
      expect(
        (
          await db.pool.query("SELECT public.redeliver_audit_fact($1,$2,$3,$4) AS generation", [
            kind === "organization" ? "instance" : "organization",
            organizationId,
            eventId,
            "wrong scope",
          ])
        ).rows[0].generation,
      ).toBeNull();
      const result = await db.pool.query(
        "SELECT public.redeliver_audit_fact($1,$2,$3,$4) AS generation",
        [kind, organizationId, eventId, "retry"],
      );
      expect(result.rows[0].generation).toBe(1);
      expect(await status()).toBe("retried");
      await tx.run(() => repo.acceptDispatchPage(scope, retry));
      await fail();
      expect(await status()).toBe("retried");
      await tx.run(() =>
        repo.settlePage({
          scope,
          pageId: retry,
          deliveryWorkflowIds: [],
          dispatched: [eventId],
          failed: [],
          failures: [],
        }),
      );
      expect(await status()).toBe("resolved");
      expect(await repo.readDispatchHealth()).toMatchObject({
        auditFailed: 0,
        outcomeUnknownDeadLetters: kind === "organization" ? 1 : 2,
      });
    },
  );

  it.each([false, true])(
    "SC-s9q1 SC-u8a4 serializes publication and admits one dispatch owner, rollback=%s",
    async (rollback) => {
      const connection: NodePgDatabase<typeof schema> = drizzle(db.pool, { schema });
      const tx = new TransactionManager(connection);
      const organizationId = randomUUID();
      const repo = new Repository(connection, tx, {} as never, organizationId);
      const scope = { scopeType: "organization" as const, scopeId: organizationId };
      const event = {
        eventId: randomUUID(),
        eventType: "fileUpdated",
        source: "media",
        emitKey: "file",
        subject: { type: "File", id: randomUUID() },
        timestamp: new Date().toISOString(),
        context: { organizationId, correlationId: randomUUID() },
        payload: { field: "name" },
      };
      const publish = () => repo.persistPendingEvent(event);
      const result = await contend(db.pool, tx, publish, publish, rollback);
      expect(result.eventSequence).toBe(1);
      expect(await publish()).toEqual(result);
      const instance = { scopeType: "instance" as const, scopeId: organizationId };
      const twin = {
        ...event,
        context: { instanceId: organizationId, correlationId: randomUUID() },
      };
      await expect(repo.persistPendingEvent(twin)).rejects.toThrow(
        "Conflicting immutable publication",
      );
      const other = await repo.persistPendingEvent({ ...twin, eventId: randomUUID() });
      expect(other.eventSequence).toBe(1);
      const workflowId = randomUUID();
      for (const [pair, id] of [
        [scope, result.eventId],
        [instance, other.eventId],
      ] as const) {
        await repo.recordDeliveryOutcome({
          scope: pair,
          workflowId,
          result: { succeededEventIds: [id], failedEventIds: [], attempts: 2 },
        });
      }
      expect(
        (await repo.readDeliveryOutcomes(instance, [workflowId])).get(workflowId)
          ?.succeededEventIds,
      ).toEqual([other.eventId]);
      expect(
        (await repo.readDeliveryOutcomes(scope, [workflowId])).get(workflowId)?.succeededEventIds,
      ).toEqual([event.eventId]);
      expect(await repo.listScopesForDispatch()).toEqual(expect.arrayContaining([instance, scope]));
      expect(await repo.readDeliveryStatuses(scope, [other.eventId])).toEqual(new Map());
      const next = await repo.persistPendingEvent({ ...event, eventId: randomUUID() });
      expect(next.eventSequence).toBe(2);
      const first = randomUUID(),
        second = randomUUID();
      const claim = await contend(
        db.pool,
        tx,
        () => repo.acceptDispatchPage(scope, first),
        () => repo.acceptDispatchPage(scope, second),
        rollback,
      );
      if (rollback) {
        expect(claim.kind).toBe("claimed");
        if (claim.kind === "claimed") {
          expect(claim.records.map((r) => r.eventSequence)).toEqual([1, 2]);
        }
      } else {
        expect(claim).toEqual({ kind: "blocked", ownerPageId: first });
      }
      const ids = [result.eventId, next.eventId];
      const settle = (pageId: string) =>
        tx.run(() =>
          repo.settlePage({
            scope,
            pageId,
            deliveryWorkflowIds: [],
            dispatched: ids,
            failed: [],
            failures: [],
          }),
        );
      await settle(rollback ? first : second);
      expect([...(await repo.readDeliveryStatuses(scope, ids)).values()]).toEqual([
        "claimed",
        "claimed",
      ]);
      await settle(rollback ? second : first);
      expect([...(await repo.readDeliveryStatuses(scope, ids)).values()]).toEqual([
        "dispatched",
        "dispatched",
      ]);
      await repo.cleanupOldDomainEvents(fromEpochMilliseconds(Date.now() + 60_000), 100);
      expect(await repo.readDeliveryStatuses(scope, ids)).toEqual(new Map());
      expect(await publish()).toEqual(result);
      await expect(
        repo.persistPendingEvent({ ...event, payload: { field: "status" } }),
      ).rejects.toThrow("Conflicting immutable publication");
      expect(
        (await repo.persistPendingEvent({ ...event, eventId: randomUUID() })).eventSequence,
      ).toBe(3);
    },
    15000,
  );
});

integration("Events dispatch on DBOS and PostgreSQL 18", () => {
  jest.setTimeout(30_000);
  let runtime: EventsRuntime;
  beforeAll(async () => {
    runtime = await startEventsRuntime();
  }, 60_000);
  afterEach(() => runtime?.reset());
  afterAll(() => runtime?.close(), 30_000);

  it("SC-q2b7: an event whose subscribers all succeed is dispatched with its completion time", async () => {
    const log = runtime.organization();
    const media = runtime.subscribe("media", "fileUpdated", () => ({ success: true }));
    const billing = runtime.subscribe("billing", "fileUpdated", () => ({ success: true }));
    const eventId = await log.publish("fileUpdated");
    await log.dispatch();
    expect(await log.settled()).toEqual(["dispatched"]);
    const [row] = await log.events();
    expect(row!.dispatch_completed_at).toMatch(/\.\d{6}Z$/);
    for (const { calls } of [media, billing]) {
      expect(calls.map(({ events }) => events[0]!.eventId)).toEqual([eventId]);
    }
    expect(await log.deadLetters()).toEqual([]);
  });

  it("SC-r597 SC-c3k8: events without subscribers are finished by the page and only subscribers are called", async () => {
    const log = runtime.organization();
    const hold = gate();
    const settle = jest.spyOn(runtime.repository, "settlePage");
    const media = runtime.subscribe("media", "fileCreated", () => hold.pass());
    const billing = runtime.subscribe("billing", "invoiceCreated", () => undefined);
    const created = await log.publish("fileCreated");
    const ignored = await log.publish("fileIgnored");
    await log.dispatch();
    await until(
      () => hold.waiting,
      (waiting) => waiting === 1,
    );
    // The page is over while the delivery still runs.
    await until(log.statuses, (found) => found.join() === "dispatching,dispatched");
    hold.open();
    expect(await log.settled()).toEqual(["dispatched", "dispatched"]);
    expect(settle.mock.calls.map(([input]) => [...input.dispatched, ...input.failed])).toEqual([
      [created],
    ]);
    expect(settle.mock.calls.flatMap(([input]) => input.dispatched)).not.toContain(ignored);
    expect(media.calls).toHaveLength(1);
    expect(billing.calls).toHaveLength(0);
  });

  it("SC-v3g8: an event fails only after its last subscriber has finished", async () => {
    const log = runtime.organization();
    const hold = gate();
    const failing = runtime.subscribe("media", "fileUpdated", () => ({
      success: false,
      error: { code: "REJECTED", message: "Not acceptable", retryable: false },
    }));
    runtime.subscribe("billing", "fileUpdated", () => hold.pass());
    const eventId = await log.publish("fileUpdated");
    await log.dispatch();
    await until(
      () => hold.waiting,
      (waiting) => waiting === 1,
    );
    // The failure is final and recorded, the other subscriber still works.
    await until(
      async () =>
        (
          await runtime.db.pool.query(
            "SELECT failed_event_ids FROM event_delivery_outcomes WHERE scope_id=$1",
            [log.organizationId],
          )
        ).rows,
      (rows) => rows.length === 1 && rows[0].failed_event_ids[0] === eventId,
    );
    expect(await log.statuses()).toEqual(["dispatching"]);
    expect(await log.deadLetters()).toEqual([]);
    hold.open();
    expect(await log.settled()).toEqual(["failed"]);
    expect(failing.calls).toHaveLength(1);
    expect(await log.deadLetters()).toEqual([
      expect.objectContaining({
        event_id: eventId,
        handler_action: failing.action,
        error_code: "REJECTED",
        attempts: 1,
      }),
    ]);
  });

  it("SC-z8d2 SC-d4j9: a batch handler gets aligned arrays of one type and one source", async () => {
    const log = runtime.organization();
    const options = { batch: true };
    const updated = runtime.subscribe("billing", "fileUpdated", () => undefined, options);
    const deleted = runtime.subscribe("billing", "fileDeleted", () => undefined, options);
    const single = runtime.subscribe("billing", "fileDeleted", () => undefined);
    const ids = {
      first: await log.publish("fileUpdated"),
      deleted: await log.publish("fileDeleted"),
      second: await log.publish("fileUpdated"),
      foreign: await log.publish("fileUpdated", { source: "apps" }),
    };
    await log.dispatch();
    expect(await log.settled()).toEqual(Array(4).fill("dispatched"));
    expect(updated.calls.map(({ events }) => events.map((event) => event.eventId))).toEqual([
      [ids.first, ids.second],
      [ids.foreign],
    ]);
    expect(deleted.calls.map(({ events }) => events.map((event) => event.eventId))).toEqual([
      [ids.deleted],
    ]);
    expect(single.calls).toHaveLength(0);
    for (const { events, deliveries, context } of [...updated.calls, ...deleted.calls]) {
      expect(new Set(events.map((event) => `${event.eventType} ${event.source}`)).size).toBe(1);
      expect(context.caller).toEqual({ kind: "event", service: events[0]!.source });
      expect(deliveries.map(({ idempotencyKey }) => idempotencyKey)).toEqual(
        events.map((event) => `${event.eventId}:billing.${event.eventType}:batch`),
      );
    }
  });

  it("SC-b5x8: a coordinator takes the events of its own scope only", async () => {
    const subject = { type: "File", id: randomUUID() };
    const [first, second] = [runtime.organization(), runtime.organization()];
    const media = runtime.subscribe("media", "fileUpdated", () => undefined);
    const firstId = await first.publish("fileUpdated", { subject });
    const secondId = await second.publish("fileUpdated", { subject });
    const [untouched] = await second.events();
    await first.dispatch();
    expect(await first.settled()).toEqual(["dispatched"]);
    expect(await second.events()).toEqual([untouched]);
    expect(untouched!.status).toBe("pending");
    expect(media.calls.map(({ events }) => events[0]!.eventId)).toEqual([firstId]);

    await second.dispatch();
    expect(await second.settled()).toEqual(["dispatched"]);
    const own = media.calls.at(-1)!.events[0]!;
    expect([own.eventId, own.context.organizationId]).toEqual([secondId, second.organizationId]);

    // References of another scope never get as far as a delivery.
    const foreign = runtime.organization();
    await foreign.publish("fileUpdated", { subject });
    const accepted = await runtime.repository.txManager.run(() =>
      runtime.repository.acceptDispatchPage(foreign.scope, "foreign-page"),
    );
    await expect(
      AcceptDispatchPageScript({ scope: second.scope, pageId: "page" }, {
        repository: { acceptDispatchPage: async () => accepted },
      } as never),
    ).rejects.toThrow("do not belong to the dispatched scope");
  });

  it("SC-e5e0: an external wait returns the final statuses or the current ones at the limit", async () => {
    const log = runtime.organization();
    const hold = gate();
    runtime.subscribe("media", "fileUpdated", () => hold.pass());
    runtime.subscribe("media", "fileDeleted", () => ({
      success: false,
      error: { code: "REJECTED", message: "Not acceptable", retryable: false },
    }));
    const eventIds = [await log.publish("fileUpdated"), await log.publish("fileDeleted")];
    const wait = (timeoutMs: number) =>
      runtime.services.billing.call("events.awaitDelivery", {
        scope: log.scope,
        eventIds,
        timeoutMs,
      });
    expect(await wait(50)).toEqual({
      completed: false,
      events: eventIds.map((eventId) => ({ eventId, status: "pending" })),
    });
    await log.dispatch();
    await until(log.statuses, (found) => found.join() === "dispatching,dispatching");
    expect(await wait(50)).toMatchObject({ completed: false });
    const waiting = wait(20_000);
    hold.open();
    expect(await waiting).toEqual({
      completed: true,
      events: [
        { eventId: eventIds[0], status: "dispatched" },
        { eventId: eventIds[1], status: "failed" },
      ],
    });
    await log.settled();
  });

  it("SC-t9a4: only the reported events of a batch are retried and failed", async () => {
    const log = runtime.organization();
    const ids: string[] = [];
    const media = runtime.subscribe(
      "media",
      "fileUpdated",
      () => ({
        success: false,
        failedEventIds: [ids[1], ids[3]],
        error: { code: "BUSY", message: "Try later", retryable: true },
      }),
      { batch: true, retryPolicy: { maxAttempts: 3, intervalSeconds: 0.05, backoffRate: 1 } },
    );
    for (let index = 0; index < 5; index++) {
      ids.push(await log.publish("fileUpdated"));
    }
    await log.dispatch();
    expect(await log.settled()).toEqual([
      "dispatched",
      "failed",
      "dispatched",
      "failed",
      "dispatched",
    ]);
    const rejected = [ids[1], ids[3]];
    expect(media.calls.map(({ events }) => events.map((event) => event.eventId))).toEqual([
      ids,
      rejected,
      rejected,
    ]);
    expect(
      (await log.deadLetters()).map((row) => [row.event_id, row.error_code, row.attempts]),
    ).toEqual([...rejected].sort().map((eventId) => [eventId, "BUSY", 3]));
  });

  it("SC-o3xs SC-j4c7: types and subjects run in parallel, one subject of one type in order", async () => {
    const log = runtime.organization();
    const [file, other] = [randomUUID(), randomUUID()].map((id) => ({ type: "File", id }));
    const hold = gate();
    const updated = runtime.subscribe("media", "fileUpdated", () => hold.pass());
    const created = runtime.subscribe("media", "fileCreated", () => undefined);
    const first = await log.publish("fileUpdated", { subject: file });
    const second = await log.publish("fileUpdated", { subject: file });
    const parallel = await log.publish("fileUpdated", { subject: other });
    const createdId = await log.publish("fileCreated", { subject: file });
    await log.dispatch();
    // The first update of the file holds only the next update of the same file.
    await until(log.statuses, (found) => found[3] === "dispatched" || created.calls.length === 1);
    expect(created.calls[0]!.events[0]!.eventId).toBe(createdId);
    await until(
      () => hold.waiting,
      (waiting) => waiting === 2,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    const started = () => updated.calls.map(({ events }) => events[0]!.eventId);
    expect(started().sort()).toEqual([first, parallel].sort());
    hold.open();
    await log.settled();
    expect(started().at(-1)).toBe(second);
    expect(started()).toHaveLength(3);
  });

  it("SC-y9e5: a network error is retried and a final verdict is not called again", async () => {
    const log = runtime.organization();
    const starts: unknown[][] = [];
    const start = runtime.events.startWorkflow.bind(runtime.events);
    jest.spyOn(runtime.events, "startWorkflow").mockImplementation(((...args: never[]) => {
      starts.push(args);
      return (start as (...values: never[]) => unknown)(...args);
    }) as never);
    const media = runtime.subscribe(
      "media",
      "fileUpdated",
      ({ deliveries }) => {
        if (deliveries[0]!.attempt === 1) {
          throw Object.assign(new Error("Connection lost"), { code: "ECONNRESET" });
        }
        throw Object.assign(new Error("File is gone"), { code: "FILE_GONE", retryable: false });
      },
      { retryPolicy: { maxAttempts: 5, intervalSeconds: 0.05, backoffRate: 1 } },
    );
    const eventId = await log.publish("fileUpdated");
    await log.dispatch();
    expect(await log.settled()).toEqual(["failed"]);
    expect(media.calls.map(({ deliveries }) => deliveries[0]!.attempt)).toEqual([1, 2]);
    const delivery = starts.find(([name]) => name === "events.deliver")!;
    const repeated = await (runtime.events.runWorkflow as (...args: unknown[]) => unknown)(
      ...delivery,
    );
    expect(repeated).toMatchObject({
      failedEventIds: [eventId],
      attempts: 2,
      error: { code: "FILE_GONE", retryable: false },
    });
    expect(media.calls).toHaveLength(2);
  });

  it("SC-p7u3: a handler slower than the waits of the page is neither repeated nor finished", async () => {
    const log = runtime.organization();
    const hold = gate();
    const waits = runtime.shortenWaits(0.2);
    const media = runtime.subscribe("media", "fileUpdated", () => hold.pass());
    await log.publish("fileUpdated");
    await log.dispatch();
    // Several bounded waits for the result ran out, each one longer than the previous one.
    await until(
      () => waits.requested.filter((wait) => wait !== 60 && wait !== 5),
      (own) => own.length >= 4,
    );
    expect(media.calls).toHaveLength(1);
    expect(await log.statuses()).toEqual(["dispatching"]);
    expect(await log.deadLetters()).toEqual([]);
    hold.open();
    expect(await log.settled()).toEqual(["dispatched"]);
    expect(media.calls).toHaveLength(1);
  });

  it("SC-a6f8: a handler may await its own workflow but not a delivery", async () => {
    const log = runtime.organization();
    const media = runtime.subscribe("media", "fileUpdated", async ({ events }) => {
      const fileId = events[0]!.subject.id;
      const indexed = await runtime.services.media.runWorkflow(
        "media.index",
        { fileId },
        {
          source: "content",
          operation: "index",
          resourceId: fileId,
          organizationId: log.organizationId,
        },
        {
          workflowContext: { scope: { kind: "organization", organizationId: log.organizationId } },
        },
      );
      const refused = await runtime.services.media
        .call("events.awaitDelivery", { scope: log.scope, eventIds: ["any"], timeoutMs: 0 })
        .catch((error: { code?: string }) => error.code);
      return indexed === `indexed ${fileId}` && refused === "EVENT_DELIVERY_WAIT_FORBIDDEN"
        ? { success: true }
        : { success: false, error: { message: `${indexed} ${refused}`, retryable: false } };
    });
    await log.publish("fileUpdated");
    await log.dispatch();
    await log.settled();
    expect(await log.deadLetters()).toEqual([]);
    expect(await log.statuses()).toEqual(["dispatched"]);
    expect(media.calls.map(({ deliveries }) => deliveries[0]!.attempt)).toEqual([1]);
    const { rows } = await runtime.db.pool.query(
      "SELECT status, queue_name FROM dbos.workflow_status WHERE attributes->>'zaytraOperation'='media.index' AND attributes->>'zaytraOrganizationId'=$1",
      [log.organizationId],
    );
    expect(rows).toEqual([{ status: "SUCCESS", queue_name: "_dbos_internal_queue" }]);
  });

  it("SC-a2f6: a restarted page keeps its composition, groups and identities", async () => {
    const log = runtime.organization();
    const media = runtime.subscribe("media", "fileUpdated", () => undefined);
    const subscriptions = runtime
      .step("page", "snapshotSubscriptions")
      .mockImplementationOnce(stopped);
    const eventIds = [await log.publish("fileUpdated"), await log.publish("fileUpdated")];
    await log.dispatch();
    await until(
      () => subscriptions.mock.calls.length,
      (calls) => calls === 1,
    );
    const claimed = await log.events();
    expect(claimed.map(({ status }) => status)).toEqual(["claimed", "claimed"]);
    const [page] = await log.workflows("dispatchPage");
    expect(new Set(claimed.map(({ locked_by }) => locked_by))).toEqual(new Set([page!.id]));

    // Stored after the claim, so it is not a part of the restarted page.
    const later = await log.publish("fileUpdated");
    await runtime.restart();
    expect(await log.settled()).toEqual(Array(3).fill("dispatched"));
    const owners = Object.fromEntries(
      (await log.events()).map(({ event_id, locked_by }) => [event_id, locked_by]),
    );
    expect(eventIds.map((eventId) => owners[eventId])).toEqual([page!.id, page!.id]);
    expect(owners[later]).not.toBe(page!.id);
    expect(media.calls.map(({ events }) => events[0]!.eventId).sort()).toEqual(
      [...eventIds, later].sort(),
    );
  });

  it("SC-j078: a crash in any gap of a page repeats nothing and loses nothing", async () => {
    const media = runtime.subscribe("media", "fileUpdated", () => undefined);
    const settle = jest.spyOn(runtime.repository, "settlePage");
    const gaps = {
      afterClaim: () => {
        const step = runtime.step("page", "planPage").mockImplementationOnce(stopped);
        return { reached: () => step.mock.calls.length > 0, delivered: 0 };
      },
      afterSomeDeliveries: () => {
        let starts = 0;
        runtime.interceptStart("deliver", (start) => (++starts === 2 ? stopped() : start()));
        return { reached: () => starts >= 3, delivered: 2 };
      },
      afterOutcomeStart: () => {
        const mark = runtime.step("page", "markDispatching").mockImplementationOnce(stopped);
        return { reached: () => mark.mock.calls.length > 0, delivered: 3 };
      },
    };
    for (const crash of Object.values(gaps)) {
      const log = runtime.organization();
      media.calls.length = 0;
      settle.mockClear();
      const eventIds = [];
      for (let index = 0; index < 3; index++) {
        eventIds.push(await log.publish("fileUpdated"));
      }
      const { reached, delivered } = crash();
      await log.dispatch();
      await until(reached, Boolean);
      // The crash is in the page. A handler that it interrupts is rightly called again.
      await until(
        () => log.workflows("deliver"),
        (rows) => rows.filter(({ status }) => status === "SUCCESS").length === delivered,
      );
      await runtime.restart();
      expect(await log.settled()).toEqual(Array(3).fill("dispatched"));
      expect(media.calls.map(({ events }) => events[0]!.eventId).sort()).toEqual(
        [...eventIds].sort(),
      );
      expect(await log.workflows("deliver")).toHaveLength(3);
      expect(await log.workflows("settlePage")).toHaveLength(1);
      const outcomes = settle.mock.calls.map(([input]) => input);
      expect(outcomes).toHaveLength(1);
      expect([...outcomes[0]!.dispatched].sort()).toEqual([...eventIds].sort());
      expect(outcomes[0]!.failed).toEqual([]);
    }
  }, 60_000);

  it("SC-ssr1: a page repeats the start of its outcome with the same identity", async () => {
    const log = runtime.organization();
    const hold = gate();
    const media = runtime.subscribe("media", "fileUpdated", () => hold.pass());
    const starts: string[] = [];
    runtime.interceptStart("settlePage", async (start, workflowId) => {
      starts.push(workflowId);
      if (starts.length === 1) {
        throw new Error("The start was not accepted");
      }
      const accepted = await start();
      if (starts.length === 2) {
        throw new Error("The acknowledgement was lost");
      }
      return starts.length === 3 ? stopped() : accepted;
    });
    await log.publish("fileUpdated");
    await log.dispatch();
    await until(
      () => starts.length,
      (count) => count === 3,
    );
    expect(await log.statuses()).toEqual(["claimed"]);
    const [page] = await log.workflows("dispatchPage");
    const { rows: attempts } = await runtime.db.pool.query(
      `SELECT output FROM dbos.operation_outputs WHERE workflow_uuid=$1
         AND function_name LIKE '%startSettlePage%' ORDER BY function_id`,
      [page!.id],
    );
    expect(attempts.map(({ output }) => output)).toEqual([
      expect.stringContaining("The start was not accepted"),
      expect.stringContaining("The acknowledgement was lost"),
    ]);

    // The accepted outcome is recorded while the page still has no acknowledgement.
    hold.open();
    await until(log.statuses, (found) => found.join() === "dispatched");
    const [settled] = await log.events();
    await runtime.restart();
    await log.settled();
    expect(new Set(starts)).toEqual(new Set([`${page!.id}:settle`]));
    expect(starts).toHaveLength(4);
    expect(await log.workflows("settlePage")).toEqual([
      expect.objectContaining({ id: `${page!.id}:settle`, status: "SUCCESS" }),
    ]);
    expect(await log.events()).toEqual([settled]);
    expect(media.calls).toHaveLength(1);
  });

  it("SC-w1jt: the page transition keeps the outcome that was recorded before it", async () => {
    const log = runtime.organization();
    const hold = gate();
    runtime.subscribe("media", "fileUpdated", () => undefined);
    runtime.subscribe("media", "fileDeleted", () => ({
      success: false,
      error: { code: "REJECTED", message: "Not acceptable", retryable: false },
    }));
    const mark = runtime.repository.markPageDispatching.bind(runtime.repository);
    const marked = jest
      .spyOn(runtime.repository, "markPageDispatching")
      .mockImplementation(async (input) => {
        await hold.pass();
        return mark(input);
      });
    await log.publish("fileUpdated");
    await log.publish("fileDeleted");
    await log.dispatch();
    await until(
      () => hold.waiting,
      (waiting) => waiting === 1,
    );
    await until(log.statuses, (found) => found.join() === "dispatched,failed");
    const recorded = await log.events();
    hold.open();
    await log.settled();
    expect(marked.mock.calls[0]![0].delivered).toHaveLength(2);
    expect(await log.events()).toEqual(recorded);
  });

  it("SC-r3y1 SC-a5d7: a restart recovers the coordinator, the page, the outcome and the delivery", async () => {
    const log = runtime.organization();
    let running = 0;
    const media = runtime.subscribe("media", "fileUpdated", () =>
      ++running === 1 ? stopped() : undefined,
    );
    runtime.step("page", "markDispatching").mockImplementationOnce(stopped);
    const record = runtime.step("delivery", "recordOutcome").mockImplementationOnce(stopped);
    await log.publish("fileUpdated");
    await log.dispatch();
    await until(
      () => media.calls.length,
      (calls) => calls === 1,
    );
    const names = ["events.deliver", "events.dispatch", "events.dispatchPage", "events.settlePage"];
    const before = await until(log.workflows, (found) => found.length === 4);
    expect(before.map(({ name }) => name).sort()).toEqual(names);
    expect(before.every(({ status }) => ["PENDING", "ENQUEUED"].includes(status))).toBe(true);

    // The first attempt had no stored result, so the same attempt is called again.
    await runtime.restart();
    await until(
      () => record.mock.calls.length,
      (calls) => calls === 1,
    );
    expect(media.calls).toHaveLength(2);
    expect(media.calls[1]!.deliveries).toEqual(media.calls[0]!.deliveries);
    expect(media.calls[1]!.deliveries[0]).toMatchObject({
      attempt: 1,
      jobId: expect.any(String),
      idempotencyKey: expect.any(String),
    });

    // Now its result is stored, and only the outcome was not recorded.
    await runtime.restart();
    expect(await log.settled()).toEqual(["dispatched"]);
    expect(media.calls).toHaveLength(2);
    const after = await log.workflows();
    for (const { id, name } of before) {
      expect(after.filter((workflow) => workflow.id === id)).toEqual([
        { id, name, status: "SUCCESS" },
      ]);
    }
    expect(after.filter(({ name }) => name === "events.deliver")).toHaveLength(1);
  });

  it("SC-uu5j: a resumed page delivers by the subscriptions it recorded", async () => {
    const log = runtime.organization();
    const removed = runtime.subscribe("media", "fileUpdated", () => undefined);
    const kept = runtime.subscribe("billing", "fileUpdated", () => undefined);
    const plan = runtime.step("page", "planPage").mockImplementationOnce(stopped);
    const eventId = await log.publish("fileUpdated");
    await log.dispatch();
    await until(
      () => plan.mock.calls.length,
      (calls) => calls === 1,
    );
    const added = runtime.subscribe("notifications", "fileUpdated", () => undefined);
    removed.remove();
    await runtime.restart();
    expect(await log.settled()).toEqual(["failed"]);
    expect(kept.calls).toHaveLength(1);
    expect(added.calls).toHaveLength(0);
    expect(await log.workflows("deliver")).toHaveLength(2);
    expect(await log.deadLetters()).toEqual([
      expect.objectContaining({ event_id: eventId, handler_action: removed.action, attempts: 2 }),
    ]);

    // The next page sees the current subscriptions.
    await log.publish("fileUpdated");
    await log.dispatch();
    await log.settled();
    expect(added.calls).toHaveLength(1);
  });

  it("SC-h7k4: an unknown exception of a remote handler uses every attempt", async () => {
    const log = runtime.organization();
    const attempts: number[] = [];
    const deadLetters: unknown[][] = [];
    const http = await startHttpRuntimes("media", (media) =>
      media.register("fileUpdated", async (params) => {
        attempts.push((params as { delivery: { attempt: number } }).delivery.attempt);
        deadLetters.push(await log.deadLetters());
        throw new TypeError("Cannot read properties of undefined");
      }),
    );
    try {
      // The subscription is known here, and its handler runs in the other runtime.
      runtime.subscribe("media", "fileUpdated", () => undefined, {
        retryPolicy: { maxAttempts: 3, intervalSeconds: 0.05, backoffRate: 1 },
      });
      jest
        .spyOn(runtime.events, "callEvent")
        .mockImplementation(((...args: Parameters<typeof http.core.broker.callEvent>) =>
          http.core.broker.callEvent(...args)) as never);
      const eventId = await log.publish("fileUpdated");
      await log.dispatch();
      expect(await log.settled()).toEqual(["failed"]);
      expect(attempts).toEqual([1, 2, 3]);
      expect(deadLetters).toEqual([[], [], []]);
      expect(await log.deadLetters()).toEqual([
        expect.objectContaining({
          event_id: eventId,
          error_code: "BROKER_INTERNAL_ERROR",
          attempts: 3,
        }),
      ]);
    } finally {
      await http.close();
    }
  });

  it("SC-l2n7: an accepted delivery keeps the policy of its action after a restart", async () => {
    const log = runtime.organization();
    const times: number[] = [];
    const reject = () => {
      times.push(Date.now());
      return { success: false, error: { code: "BUSY", message: "Try later", retryable: true } };
    };
    const first = runtime.subscribe("media", "fileUpdated", reject, {
      retryPolicy: { maxAttempts: 4, intervalSeconds: 0.4, backoffRate: 2 },
    });
    await log.publish("fileUpdated");
    await log.dispatch();
    await until(
      () => first.calls.length,
      (calls) => calls === 2,
    );
    first.remove();
    const second = runtime.subscribe("media", "fileUpdated", reject, {
      retryPolicy: { maxAttempts: 1, intervalSeconds: 0, backoffRate: 1 },
    });
    await runtime.restart();
    expect(await log.settled()).toEqual(["failed"]);
    const deliveries = [...first.calls, ...second.calls].map((call) => call.deliveries[0]!);
    expect([...new Set(deliveries.map(({ attempt }) => attempt))]).toEqual([1, 2, 3, 4]);
    expect(new Set(deliveries.map(({ maxAttempts }) => maxAttempts))).toEqual(new Set([4]));
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(400);
    expect(times.at(-1)! - times.at(-2)!).toBeGreaterThanOrEqual(1600);
    expect(await log.deadLetters()).toEqual([expect.objectContaining({ attempts: 4 })]);
  });

  it("SC-r8b2: a coordinator leaves a slow page, and the page finishes alone", async () => {
    const log = runtime.organization();
    const hold = gate();
    const waits = runtime.shortenWaits(0.3);
    runtime.subscribe("media", "fileUpdated", () => undefined);
    runtime.interceptStart("deliver", async (start) => {
      await hold.pass();
      return start();
    });
    await log.publish("fileUpdated");
    const coordinatorId = await log.dispatch();
    expect(await runtime.result(coordinatorId)).toEqual({
      pages: 1,
      claimed: 0,
      stop: "pageTimeout",
    });
    expect(waits.requested).toContain(60);
    await until(
      () => hold.waiting,
      (waiting) => waiting === 1,
    );
    expect(await log.statuses()).toEqual(["claimed"]);
    const [page] = await log.workflows("dispatchPage");
    expect(page).toMatchObject({ id: `${coordinatorId}:page:1`, status: "PENDING" });
    hold.open();
    expect(await log.settled()).toEqual(["dispatched"]);
  });

  it("SC-i7ph: a defect in a page step stalls the scope until it is fixed", async () => {
    const log = runtime.organization();
    const waits = runtime.shortenWaits(0.3);
    const media = runtime.subscribe("media", "fileUpdated", () => undefined);
    const plan = runtime.step("page", "planPage").mockImplementation(async () => {
      throw new Error("Defect");
    });
    const eventId = await log.publish("fileUpdated");
    expect(await runtime.result(await log.dispatch())).toMatchObject({ stop: "pageTimeout" });
    waits.restore();
    await until(
      () => plan.mock.calls.length,
      (calls) => calls > 0,
    );
    await log.idle();
    expect(await runtime.result(await log.dispatch())).toMatchObject({ stop: "blocked" });
    await until(
      () => plan.mock.calls.length,
      (calls) => calls > 2,
    );
    expect(await log.statuses()).toEqual(["claimed"]);
    const [page] = await log.workflows("dispatchPage");
    expect(page!.status).toBe("PENDING");
    const stale = async () => (await runtime.repository.readDispatchHealth()).staleClaimed;
    const healthy = await stale();
    await runtime.db.pool.query(
      "UPDATE domain_events SET dispatch_started_at=now() - interval '6 minutes' WHERE event_id=$1",
      [eventId],
    );
    expect(await stale()).toBe(healthy + 1);

    plan.mockRestore();
    expect(await log.settled()).toEqual(["dispatched"]);
    expect(await stale()).toBe(healthy);
    expect((await log.workflows("dispatchPage"))[0]).toEqual({ ...page, status: "SUCCESS" });
    expect(await log.deadLetters()).toEqual([]);
    await log.publish("fileUpdated");
    await log.dispatch();
    expect(await log.settled()).toEqual(["dispatched", "dispatched"]);
    expect(media.calls).toHaveLength(2);
  });

  it("SC-nq7p: the scheduler revives a page that exhausted its recovery", async () => {
    const log = runtime.organization();
    const waits = runtime.shortenWaits(0.3);
    const media = runtime.subscribe("media", "fileUpdated", () => undefined);
    let starts = 0;
    runtime.interceptStart("deliver", (start) => (++starts === 2 ? stopped() : start()));
    const eventIds = [await log.publish("fileUpdated"), await log.publish("fileUpdated")];
    expect(await runtime.result(await log.dispatch())).toMatchObject({ stop: "pageTimeout" });
    waits.restore();
    await until(
      () => media.calls.length,
      (calls) => calls === 1,
    );
    const [page] = await log.workflows("dispatchPage");
    await runtime.restart(() =>
      runtime.db.pool.query(
        "UPDATE dbos.workflow_status SET recovery_attempts=1000000 WHERE workflow_uuid=$1",
        [page!.id],
      ),
    );
    await until(
      () => log.workflows("dispatchPage"),
      ([owner]) => owner!.status === "MAX_RECOVERY_ATTEMPTS_EXCEEDED",
    );
    expect(await log.statuses()).toEqual(["claimed", "claimed"]);
    await runtime.scheduler.enqueueCoordinators();
    expect(await log.settled()).toEqual(["dispatched", "dispatched"]);
    expect((await log.events()).map(({ locked_by }) => locked_by)).toEqual([page!.id, page!.id]);
    expect(media.calls.map(({ events }) => events[0]!.eventId).sort()).toEqual(eventIds.sort());
    expect(await log.workflows("deliver")).toHaveLength(2);
  });

  it("SC-hg03: the log decides whether an owner without a history finished its page", async () => {
    const claim = async () => {
      const log = runtime.organization();
      const eventId = await log.publish("fileUpdated");
      const pageId = `gone:${eventId}`;
      await runtime.repository.txManager.run(() =>
        runtime.repository.acceptDispatchPage(log.scope, pageId),
      );
      return { log, eventId, pageId };
    };
    runtime.subscribe("media", "fileUpdated", () => undefined);

    // The owner leaves `claimed` between the failed claim and the read of its status.
    const finished = await claim();
    const next = await finished.log.publish("fileUpdated");
    const getWorkflowStatus = DBOS.getWorkflowStatus.bind(DBOS);
    const status = jest.spyOn(DBOS, "getWorkflowStatus").mockImplementation(async (workflowId) => {
      if (workflowId === finished.pageId) {
        await runtime.repository.markPageDispatching({
          scope: finished.log.scope,
          pageId: finished.pageId,
          delivered: [finished.eventId],
          unsubscribed: [],
        });
      }
      return getWorkflowStatus(workflowId);
    });
    expect(await runtime.result(await finished.log.dispatch())).toMatchObject({
      claimed: 1,
      stop: "empty",
    });
    expect(status).toHaveBeenCalledWith(finished.pageId);
    await until(finished.log.statuses, (found) => found.join() === "dispatching,dispatched");
    expect((await finished.log.events())[1]!.event_id).toBe(next);

    const lost = await claim();
    const stale = async () => (await runtime.repository.readDispatchHealth()).staleClaimed;
    const healthy = await stale();
    await expect(runtime.result(await lost.log.dispatch())).rejects.toMatchObject({
      code: "EVENT_DISPATCH_PAGE_FAILED",
    });
    expect(await lost.log.statuses()).toEqual(["claimed"]);
    await runtime.db.pool.query(
      "UPDATE domain_events SET dispatch_started_at=now() - interval '6 minutes' WHERE event_id=$1",
      [lost.eventId],
    );
    expect(await stale()).toBe(healthy + 1);
  });

  it("SC-hg05: cleanup keeps the outcome of a delivery until its page is settled", async () => {
    const log = runtime.organization();
    const hold = gate();
    runtime.subscribe("media", "fileUpdated", () => undefined);
    runtime.interceptStart("settlePage", async (start) => {
      await hold.pass();
      return start();
    });
    const eventId = await log.publish("fileUpdated");
    await log.dispatch();
    const outcomes = async () =>
      (
        await runtime.db.pool.query(
          "SELECT workflow_id, succeeded_event_ids FROM event_delivery_outcomes WHERE scope_id=$1",
          [log.organizationId],
        )
      ).rows;
    const [recorded] = await until(outcomes, (rows) => rows.length === 1);
    expect(recorded.succeeded_event_ids).toEqual([eventId]);
    // A cutoff in the future makes every row older than the retention period.
    const cleanup = () => runtime.events.call("events.cleanupDomainEvents", { retentionDays: -1 });
    await cleanup();
    expect(await outcomes()).toEqual([recorded]);
    expect(await log.statuses()).toEqual(["claimed"]);
    hold.open();
    expect(await log.settled()).toEqual(["dispatched"]);
    expect(await log.deadLetters()).toEqual([]);

    // The same outcome without an unfinished event is only a leftover.
    await runtime.repository.recordDeliveryOutcome({
      scope: log.scope,
      workflowId: recorded.workflow_id,
      result: { succeededEventIds: [eventId], failedEventIds: [], attempts: 1 },
    });
    await runtime.events.call("events.cleanupDomainEvents", { retentionDays: 1 });
    expect(await outcomes()).toHaveLength(1);
    await cleanup();
    expect(await outcomes()).toEqual([]);
  });

  it("SC-esr3: cleanup keeps an event that waits for its next attempt", async () => {
    const log = runtime.organization();
    const starts: unknown[][] = [];
    const start = runtime.events.startWorkflow.bind(runtime.events);
    jest.spyOn(runtime.events, "startWorkflow").mockImplementation(((...args: never[]) => {
      starts.push(args);
      return (start as (...values: never[]) => unknown)(...args);
    }) as never);
    const media = runtime.subscribe(
      "media",
      "fileUpdated",
      ({ deliveries }) =>
        deliveries[0]!.attempt === 1
          ? { success: false, error: { code: "BUSY", message: "Try later", retryable: true } }
          : { success: true },
      { retryPolicy: { maxAttempts: 2, intervalSeconds: 1, backoffRate: 1 } },
    );
    const eventId = await log.publish("fileUpdated", { payload: { name: "original" } });
    await log.dispatch();
    await until(
      () => media.calls.length,
      (calls) => calls === 1,
    );
    await until(log.statuses, (found) => found[0] === "dispatching");
    const cleanup = () => runtime.events.call("events.cleanupDomainEvents", { retentionDays: -1 });
    await cleanup();
    expect(await log.statuses()).toEqual(["dispatching"]);
    expect(await log.settled()).toEqual(["dispatched"]);
    expect(media.calls.map(({ events }) => events[0]!.payload)).toEqual([
      { name: "original" },
      { name: "original" },
    ]);
    await cleanup();
    expect(await log.events()).toEqual([]);
    const delivery = starts.find(([name]) => name === "events.deliver")!;
    expect(
      await (runtime.events.runWorkflow as (...args: unknown[]) => unknown)(...delivery),
    ).toEqual({ succeededEventIds: [eventId], failedEventIds: [], attempts: 2 });
    expect(media.calls).toHaveLength(2);
  });

  it("SC-esr1: a batch restores the original snapshots in the order of its references", async () => {
    const log = runtime.organization();
    const eventIds: string[] = [];
    const media = runtime.subscribe(
      "media",
      "fileUpdated",
      ({ deliveries }) =>
        deliveries[0]!.attempt === 1
          ? {
              success: false,
              failedEventIds: [eventIds[2]],
              error: { code: "BUSY", message: "Try later", retryable: true },
            }
          : { success: true },
      { batch: true },
    );
    const subject = { type: "File", id: randomUUID() };
    const stored = (index: number) => ({
      source: "media",
      subject,
      emitKey: `file-${index}`,
      actor: { type: "user" as const, id: `actor-${index}` },
      payload: { index },
      context: {
        organizationId: log.organizationId,
        userId: `user-${index}`,
        correlationId: `correlation-${index}`,
        causationId: `causation-${index}`,
      },
    });
    for (let index = 0; index < 6; index++) {
      eventIds.push(await log.publish("fileUpdated", stored(index)));
    }
    const orders: string[][] = [];
    const read = runtime.repository.readDeliverySnapshots.bind(runtime.repository);
    const reads = jest
      .spyOn(runtime.repository, "readDeliverySnapshots")
      .mockImplementation(async (refs) => {
        // A rewritten row moves to another place of the table.
        await runtime.db.pool.query("UPDATE domain_events SET updated_at=now() WHERE event_id=$1", [
          refs[0]!.eventId,
        ]);
        const { rows } = await runtime.db.pool.query(
          `SELECT * FROM domain_events WHERE scope_type='organization' AND scope_id=$1
             AND event_id=ANY($2)`,
          [log.organizationId, refs.map(({ eventId }) => eventId)],
        );
        orders.push(rows.map(({ event_id }) => event_id));
        return read(refs);
      });
    await log.dispatch();
    expect(await log.settled()).toEqual(Array(6).fill("dispatched"));
    expect(orders[0]).not.toEqual(eventIds);
    expect(media.calls).toHaveLength(2);
    const expected = eventIds.map((eventId, index) => ({
      ...stored(index),
      eventId,
      eventSequence: index + 1,
    }));
    expect(media.calls[0]!.events).toEqual(
      expected.map((event) =>
        expect.objectContaining({
          ...event,
          context: expect.objectContaining(event.context),
        }),
      ),
    );
    expect(media.calls[1]!.events).toEqual([media.calls[0]!.events[2]]);
    expect(reads.mock.calls[1]![0].map(({ eventId }) => eventId)).toEqual([eventIds[2]]);
  });

  it("SC-edq1: statuses and diagnostics of a page are committed together", async () => {
    const log = runtime.organization();
    const reject = (code: string) => () => ({
      success: false,
      error: { code, message: code, retryable: false },
    });
    runtime.subscribe("media", "fileUpdated", reject("MEDIA"));
    runtime.subscribe("billing", "fileUpdated", reject("BILLING"), { batch: true });
    const eventIds = [await log.publish("fileUpdated"), await log.publish("fileUpdated")];
    const write = runtime.repository.addManyToDLQ.bind(runtime.repository);
    const entries: Parameters<typeof write>[0][] = [];
    let rolledBack: unknown;
    const diagnostics = jest
      .spyOn(runtime.repository, "addManyToDLQ")
      .mockImplementation(async (failures) => {
        entries.push(failures);
        if (entries.length === 1) {
          await write(failures);
          throw new Error("Diagnostics are unavailable");
        }
        rolledBack ??= [await log.statuses(), await log.deadLetters()];
        return write(failures);
      });
    await log.dispatch();
    expect(await log.settled()).toEqual(["failed", "failed"]);
    expect(rolledBack).toEqual([["dispatching", "dispatching"], []]);
    const recorded = await log.deadLetters();
    expect(recorded.map((row) => `${row.event_id} ${row.error_code}`).sort()).toEqual(
      eventIds.flatMap((eventId) => [`${eventId} BILLING`, `${eventId} MEDIA`]).sort(),
    );

    diagnostics.mockRestore();
    await write(entries[0]!.map((entry) => ({ ...entry, attempts: 7, error: "Again" })));
    expect(await log.deadLetters()).toEqual(
      recorded.map((row) => ({
        ...row,
        attempts: 7,
        error: "Again",
        failed_at: expect.stringMatching(/\.\d{6}Z$/),
      })),
    );
  });

  it("SC-epc1: a page enqueues up to 16 keys at a time and one key in order", async () => {
    const log = runtime.organization();
    const media = runtime.subscribe("media", "fileUpdated", () => undefined);
    const shared = { type: "File", id: randomUUID() };
    const ordered: string[] = [];
    for (let index = 0; index < 24; index++) {
      const eventId = await log.publish("fileUpdated", index % 8 === 0 ? { subject: shared } : {});
      if (index % 8 === 0) {
        ordered.push(eventId);
      }
    }
    let running = 0;
    let peak = 0;
    let failed = false;
    const attempts = new Map<string, number>();
    runtime.interceptStart("deliver", async (start, workflowId) => {
      attempts.set(workflowId, (attempts.get(workflowId) ?? 0) + 1);
      const refused = !failed && attempts.size === 20;
      failed ||= refused;
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setTimeout(resolve, 30));
      try {
        if (refused) {
          throw new Error("The queue is unavailable");
        }
        return await start();
      } finally {
        running--;
      }
    });
    await log.dispatch();
    expect(await log.settled()).toEqual(Array(24).fill("dispatched"));
    expect(failed).toBe(true);
    expect(peak).toBe(16);
    expect(attempts.size).toBe(24);
    expect([...attempts.values()].some((count) => count > 1)).toBe(true);
    expect((await log.workflows("deliver")).map(({ id }) => id).sort()).toEqual(
      [...attempts.keys()].sort(),
    );
    const called = media.calls.map(({ events }) => events[0]!.eventId);
    expect(new Set(called).size).toBe(24);
    expect(called).toHaveLength(24);
    expect(called.filter((eventId) => ordered.includes(eventId))).toEqual(ordered);
  });

  it("SC-ev02: handlers in every delivery slot publish events of their own keys", async () => {
    const log = runtime.organization();
    const hold = gate();
    const media = runtime.subscribe("media", "fileUpdated", async ({ events }) => {
      const { payload, subject } = events[0]!;
      if ((payload as { nested?: true }).nested) {
        return;
      }
      await hold.pass();
      const stored = await log.emit({
        eventType: "fileUpdated",
        emitKey: `nested:${events[0]!.eventId}`,
        subject,
        payload: { nested: true },
      });
      expect(stored.status).toBe("pending");
    });
    for (let index = 0; index < 32; index++) {
      await log.publish("fileUpdated");
    }
    await log.dispatch();
    await until(
      () => hold.waiting,
      (waiting) => waiting === 32,
    );
    hold.open();
    await until(log.events, (events) => events.length === 64);
    expect(await log.settled()).toEqual(Array(64).fill("dispatched"));
    expect(media.calls).toHaveLength(64);
    expect(media.calls.every(({ deliveries }) => deliveries[0]!.attempt === 1)).toBe(true);
  }, 60_000);

  it("SC-v2b9: the next coordinator continues after the page limit", async () => {
    const log = runtime.organization();
    // Every page finds one event, and the next one is stored before the page ends.
    let stored = 0;
    const store = async () => {
      if (stored < 102) {
        stored++;
        await log.publish("fileIgnored");
      }
    };
    const mark = runtime.repository.markPageDispatching.bind(runtime.repository);
    jest.spyOn(runtime.repository, "markPageDispatching").mockImplementation(async (input) => {
      await mark(input);
      if (input.scope.scopeId === log.organizationId) {
        await store();
      }
    });
    await store();
    const coordinatorId = await log.dispatch();
    expect(await runtime.result(coordinatorId)).toEqual({
      pages: 100,
      claimed: 100,
      stop: "pageLimit",
    });
    expect(await log.settled(30_000)).toEqual(Array(102).fill("dispatched"));
    expect(await log.workflows("dispatch")).toHaveLength(2);
  }, 90_000);

  it("SC-n3d1: an idle scheduler starts nothing, and a publication does not wait for it", async () => {
    await runtime.db.pool.query("DELETE FROM domain_events WHERE status IN ('pending','claimed')");
    const starts = jest.spyOn(runtime.events, "startWorkflow");
    await runtime.scheduler.enqueueCoordinators();
    expect(starts).not.toHaveBeenCalled();
    expect(
      Reflect.getMetadata(
        "SCHEDULE_INTERVAL_OPTIONS",
        DispatchScheduler.prototype.enqueueCoordinators,
      ),
    ).toEqual({ timeout: 30_000 });

    const log = runtime.organization();
    runtime.subscribe("media", "fileUpdated", () => undefined);
    await log.emit({
      eventType: "fileUpdated",
      emitKey: "change",
      subject: { type: "File", id: randomUUID() },
    });
    expect(await log.settled()).toEqual(["dispatched"]);
  });

  it("SC-k8p2 SC-v8k5: a publication is bound to its parent and promises no delivery", async () => {
    const log = runtime.organization();
    const event = {
      eventType: "fileUpdated",
      emitKey: "change",
      subject: { type: "File", id: randomUUID() },
      payload: { name: "report" },
    };
    const parentId = `publish:${randomUUID()}`;
    const result = await log.command(event, parentId);
    const [row] = await log.events();
    expect(result).toEqual({
      eventId: row!.event_id,
      eventType: "fileUpdated",
      eventSequence: 1,
      publishedAt: row!.timestamp,
      status: "pending",
    });
    const parentWorkflowId = buildIdempotencyKey("events.emit", {
      source: "workflow",
      workflowId: parentId,
      stepId: "publish",
      organizationId: log.organizationId,
    });
    expect(row!.parent_workflow_id).toBe(parentWorkflowId);
    expect(row!.event_id).toBe(
      publicationIdentity({
        parentWorkflowId,
        organizationId: log.organizationId,
        eventType: event.eventType,
        emitKey: event.emitKey,
      }).eventId,
    );
    await log.settled();
  });

  it("SC-m3r7: a repeated publication returns the stored event", async () => {
    const [log, other] = [runtime.organization(), runtime.organization()];
    const event = {
      eventType: "fileUpdated",
      emitKey: "change",
      subject: { type: "File", id: randomUUID() },
    };
    const parentId = `publish:${randomUUID()}`;
    const published = await log.command(event, parentId);
    await log.settled();
    // Without the workflow history only the publication itself can recognize the repeat.
    await runtime.db.pool.query(
      `DELETE FROM dbos.workflow_status WHERE attributes->>'zaytraOrganizationId'=$1
         AND attributes->>'zaytraOperation' IN ('events.emit','media.publish')`,
      [log.organizationId],
    );
    expect(await log.command(event, parentId)).toEqual(published);
    expect(await log.events()).toHaveLength(1);

    const [row] = await log.events();
    const foreign = {
      ...event,
      eventId: randomUUID(),
      source: "media",
      timestamp: "",
      payload: {},
      parentWorkflowId: row!.parent_workflow_id!,
      context: { organizationId: other.organizationId, correlationId: "other" },
    };
    await expect(runtime.repository.persistPendingEvent(foreign)).rejects.toThrow(
      "Conflicting immutable publication",
    );
    expect(
      await runtime.repository.persistPendingEvent({ ...foreign, emitKey: "another" }),
    ).toMatchObject({ eventSequence: 1 });
  });

  it("SC-j6a3 SC-ep01: an interrupted publication keeps its event and is still delivered", async () => {
    const log = runtime.organization();
    runtime.subscribe("media", "fileUpdated", () => undefined);
    let starts = 0;
    runtime.interceptStart("dispatch", (start) => (++starts === 1 ? stopped() : start()));
    const persist = jest.spyOn(runtime.repository, "persistPendingEvent");
    const event = {
      eventType: "fileUpdated",
      emitKey: "change",
      subject: { type: "File", id: randomUUID() },
    };
    log.emit(event).catch(() => undefined);
    await until(
      () => starts,
      (count) => count === 1,
    );
    const [stored] = await log.events();
    const [emission] = await log.workflows("emit");
    const { rows: checkpoints } = await runtime.db.pool.query(
      "SELECT output, error FROM dbos.transaction_completion WHERE workflow_id=$1",
      [emission!.id],
    );
    expect(checkpoints).toEqual([
      { output: expect.stringContaining(stored!.event_id), error: null },
    ]);

    await runtime.restart();
    expect(await log.emit(event)).toMatchObject({
      eventId: stored!.event_id,
      eventSequence: stored!.event_sequence,
      publishedAt: stored!.timestamp,
    });
    expect(await log.settled()).toEqual(["dispatched"]);
    expect(persist).toHaveBeenCalledTimes(1);

    // Nobody enqueues a coordinator for this event, so the scheduler does.
    await log.publish("fileUpdated");
    await runtime.scheduler.enqueueCoordinators();
    expect(await log.settled()).toEqual(["dispatched", "dispatched"]);
  });

  it("SC-ep02: a rolled back publication leaves no event, checkpoint or number", async () => {
    const log = runtime.organization();
    const subject = { type: "File", id: randomUUID() };
    const persist = runtime.repository.persistPendingEvent.bind(runtime.repository);
    let inserted: unknown;
    jest
      .spyOn(runtime.repository, "persistPendingEvent")
      .mockImplementationOnce(async (event, facts) => {
        inserted = await persist(event, facts);
        throw new Error("Interrupted before the commit");
      });
    await expect(log.emit({ eventType: "fileUpdated", emitKey: "first", subject })).rejects.toThrow(
      "Interrupted before the commit",
    );
    expect(inserted).toMatchObject({ eventSequence: 1 });
    expect(await log.events()).toEqual([]);
    const [emission] = await log.workflows("emit");
    const { rows } = await runtime.db.pool.query(
      "SELECT output FROM dbos.transaction_completion WHERE workflow_id=$1 AND output IS NOT NULL",
      [emission!.id],
    );
    expect(rows).toEqual([]);
    expect(await log.emit({ eventType: "fileUpdated", emitKey: "second", subject })).toMatchObject({
      eventSequence: 1,
    });
    await log.settled();
  });

  it("SC-p4k8: a resumed publication creates the same correlation", async () => {
    const log = runtime.organization();
    const persist = runtime.step("emit", "stepPersistEvent").mockImplementationOnce(stopped);
    const event = {
      eventType: "fileUpdated",
      emitKey: "change",
      subject: { type: "File", id: randomUUID() },
    };
    log.emit(event).catch(() => undefined);
    await until(
      () => persist.mock.calls.length,
      (calls) => calls === 1,
    );
    await runtime.restart();
    await log.emit(event);
    const correlations = (persist.mock.calls as unknown as [DomainEvent][]).map(
      ([stored]) => stored.context.correlationId,
    );
    expect(correlations).toHaveLength(2);
    expect(correlations[0]).toEqual(expect.stringMatching(/\S/));
    expect(new Set(correlations).size).toBe(1);
    expect((await log.events())[0]!.correlation_id).toBe(correlations[0]);
    await log.settled();
  });

  it("SC-u8a6 SC-h7n2 SC-p4c8: an audited publication gives Audit one private fact", async () => {
    const log = runtime.organization();
    const eventType = "fileAudited";
    registerAuditContract(eventType, {
      service: "media",
      scope: "ORGANIZATION",
      targets: ["File"],
      commands: ["fileAudit"],
      visiblePaths: [],
    });
    const audit = runtime.subscribe("audit", "auditFactRecorded", () => undefined, { batch: true });
    const audited = runtime.subscribe("billing", eventType, () => undefined);
    const plain = runtime.subscribe("notifications", "fileUpdated", () => undefined);
    const subject = { type: "File", id: randomUUID() };
    const event = {
      eventType,
      emitKey: "audited",
      subject,
      payload: { fileId: subject.id },
    };
    await expect(log.emit({ ...event, emitKey: "missing" })).rejects.toThrow(
      "Missing required audit fact",
    );
    expect(await log.events()).toEqual([]);

    const publication = {
      ...event,
      audit: aggregateMutationAudit(eventType, {
        aggregate: subject,
        scope: "ORGANIZATION",
        projectId: null,
        command: "fileAudit",
        action: "UPDATE",
        operations: [],
      }),
    };
    const published = await log.emit(publication);
    const [emission] = (await log.workflows("emit")).filter(({ status }) => status === "SUCCESS");
    await log.emit({ eventType: "fileUpdated", emitKey: "plain", subject });
    expect(await log.settled()).toEqual(Array(3).fill("dispatched"));
    const facts = audit.calls.flatMap(({ events }) => events);
    expect(facts.map(({ payload }) => payload)).toEqual([
      expect.objectContaining({ eventType, commandId: emission!.id }),
    ]);
    expect(audited.calls.map(({ events }) => events.map((item) => item.eventType))).toEqual([
      [eventType],
    ]);
    expect(plain.calls.map(({ events }) => events.map((item) => item.eventType))).toEqual([
      ["fileUpdated"],
    ]);

    // The retry has no workflow history to join.
    await runtime.db.pool.query("DELETE FROM dbos.workflow_status WHERE workflow_uuid=$1", [
      emission!.id,
    ]);
    expect(await log.emit(publication)).toEqual(published);
    const { rows } = await runtime.db.pool.query(
      "SELECT event_id FROM domain_events WHERE scope_id=$1 AND event_type='auditFactRecorded'",
      [log.organizationId],
    );
    expect(rows).toEqual([{ event_id: facts[0]!.eventId }]);
  });

  it("SC-p2h6: full windows of 33 scopes do not hold the next one", async () => {
    const full = Array.from({ length: 33 }, () => runtime.organization());
    const scopeIds = full.map(({ organizationId }) => organizationId);
    const last = runtime.organization();
    const media = runtime.subscribe("media", "fileUpdated", () => undefined);
    const sample = await last.publish("fileUpdated");
    await last.dispatch();
    await last.settled();
    await runtime.db.pool.query(
      `INSERT INTO domain_events (event_id, event_type, event_sequence, source, timestamp,
         scope_type, scope_id, correlation_id, emit_key, payload, payload_hash, status,
         dispatch_position, locked_by, dispatch_started_at, subject_type, subject_id, actor_type)
       SELECT gen_random_uuid()::text, event_type, n, source, timestamp, scope_type, id,
         correlation_id, emit_key, payload, payload_hash, 'dispatching',
         nextval('domain_events_dispatch_position_seq'), 'slow-page', now(), subject_type,
         subject_id, actor_type
       FROM domain_events, unnest($2::text[]) AS id, generate_series(1, $3::int) AS n
       WHERE event_id=$1`,
      [sample, scopeIds, DISPATCH_WINDOW],
    );
    try {
      for (const log of full) {
        await log.publish("fileUpdated");
      }
      const coordinators = await Promise.all(full.map((log) => log.dispatch()));
      await last.publish("fileUpdated");
      await last.dispatch();
      expect(await last.settled()).toEqual(["dispatched", "dispatched"]);
      expect(media.calls).toHaveLength(2);
      for (const coordinatorId of coordinators) {
        expect(await runtime.result(coordinatorId)).toMatchObject({
          claimed: 0,
          stop: "windowFull",
        });
      }
    } finally {
      await runtime.db.pool.query("DELETE FROM domain_events WHERE scope_id=ANY($1)", [scopeIds]);
    }
  }, 120_000);
});
