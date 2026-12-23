import { randomUUID } from "node:crypto";
import { test } from "../../fixtures/api.js";
import { blockedBy } from "../../fixtures/broker.js";
import { connectDatabase } from "../../fixtures/database.js";
import { eventStream, HANDLED, HANDLER, setupDelivered, UNHANDLED } from "../../fixtures/events.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../fixtures/testing.js";

type Stream = Awaited<ReturnType<typeof eventStream>>;

// One test waits for several deliveries, see DELIVERY.
test.describe.configure({ timeout: 120_000 });

const workflow = "events.dispatch";
const PAYLOAD_FILE = "event.payload.fileId";
const fast = { timeout: 15_000, intervals: [50] };

/** Copies a stored event. The copies continue the sequence of its subject after the offset. */
const copies = async (
  stream: Stream,
  eventId: string,
  count: number,
  { status = "pending", offset = 0, lockedBy = null as string | null } = {},
): Promise<string[]> =>
  (
    await stream.db(
      `INSERT INTO public.domain_events (event_id, event_type, event_sequence, source, timestamp,
         scope_type, scope_id, correlation_id, emit_key, payload, payload_hash, status,
         dispatch_position, locked_by, dispatch_started_at, subject_type, subject_id,
         actor_type, actor_id)
       SELECT replace(gen_random_uuid()::text, '-', ''), event_type, event_sequence + $3::int + n,
         source, now(), scope_type, scope_id, correlation_id, emit_key, payload, payload_hash, $4,
         nextval('public.domain_events_dispatch_position_seq'), $5,
         CASE WHEN $5::text IS NOT NULL THEN now() END, subject_type, subject_id,
         actor_type, actor_id
       FROM public.domain_events, generate_series(1, $2::int) AS n
       WHERE event_id=$1 ORDER BY n RETURNING event_id`,
      [eventId, count, offset, status, lockedBy],
    )
  ).map((row) => row.event_id);

/** The coordinator is the parent of the page that claimed the event. */
const coordinatorOf = async (stream: Stream, eventId: string) =>
  (await stream.events([eventId]))[0]!.locked_by.split(":page:")[0] as string;

zaytraTest(
  {
    sc: ["SC-q7m2", "SC-x5t8"],
    workflow,
    aspects: ["happy-path", "tenant-isolation", "idempotency"],
    title: "one coordinator delivers the events of its organization once and leaves the others",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const neighbour = await eventStream(request, endpoints);
    await Promise.all([stream.quiet(), neighbour.quiet()]);
    const [fileId, foreignFile] = [randomUUID(), randomUUID()];
    const pass = { mode: "PASS" as const };
    await stream.intercept(PAYLOAD_FILE, fileId, pass, (calls) =>
      stream.intercept(PAYLOAD_FILE, foreignFile, pass, async (foreignCalls) => {
        const eventId = await stream.whilePending(async () => {
          const held = await stream.emit({ payload: { fileId } });
          // Every other start joins the coordinator that the publication has enqueued.
          const [first, second] = await Promise.all([stream.dispatch(), stream.dispatch()]);
          expect(second).toBe(first);
          expect(await stream.activeCoordinators()).toEqual([{ workflow_uuid: first }]);

          // The coordinator of the neighbour does not wait for this one.
          const foreign = await neighbour.emit({ payload: { fileId: foreignFile } });
          await neighbour.untilStatuses([foreign.eventId], ["dispatched"]);
          expect(await foreignCalls()).toBe(1);
          expect(await stream.statuses([held.eventId])).toEqual(["pending"]);
          expect(await calls()).toBe(0);
          return held.eventId;
        });
        await stream.untilStatuses([eventId], ["dispatched"]);
        await stream.quiet();
        recordWorkflowExecution({ workflow, ok: true });
        expect([await calls(), await foreignCalls()]).toEqual([1, 1]);
      }),
    );
  },
);

zaytraTest(
  {
    sc: "SC-n7g4",
    workflow,
    aspect: "happy-path",
    title: "a coordinator without pending events finishes and changes nothing",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    await setupDelivered(endpoints.databases, stream.organizationId);
    const log = () =>
      stream.db("SELECT * FROM public.domain_events WHERE scope_id=$1 ORDER BY event_id", [
        stream.organizationId,
      ]);
    const deliveries = () =>
      stream.dbos(
        `SELECT count(*)::int AS n FROM dbos.workflow_status
         WHERE attributes->>'zaytraOperation'='events.deliver'
           AND attributes->>'zaytraOrganizationId'=$1`,
        [stream.organizationId],
      );
    const before = [await log(), await deliveries()];
    const { status, output } = await stream.outcome(await stream.dispatch());
    expect(status).toBe("SUCCESS");
    expect(output).toEqual({ pages: 1, claimed: 0, stop: "empty" });
    expect([await log(), await deliveries()]).toEqual(before);
  },
);

zaytraTest(
  {
    sc: ["SC-g4p1", "SC-m8b4"],
    workflow,
    aspect: "happy-path",
    title:
      "an event stored after the empty selection of a coordinator does not wait for the scheduler",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    await setupDelivered(endpoints.databases, stream.organizationId);
    await stream.quiet();
    const gate = await connectDatabase(endpoints.databases.zaytra_dbos);
    try {
      const coordinator = await stream.whilePending(async () => {
        const id = await stream.dispatch();
        await expect
          .poll(
            () =>
              stream.dbos("SELECT 1 FROM dbos.workflow_status WHERE workflow_uuid=$1", [
                `${id}:page:1`,
              ]),
            fast,
          )
          .toHaveLength(1);
        // The run cannot end while its row is locked; its steps are stored in other tables.
        await gate.query("BEGIN");
        await gate.query(
          "SELECT 1 FROM dbos.workflow_status WHERE workflow_uuid=$1 FOR NO KEY UPDATE",
          [id],
        );
        return id;
      });
      expect((await stream.outcome(`${coordinator}:page:1`)).output).toEqual({ kind: "empty" });
      await blockedBy(endpoints.databases.zaytra_dbos, gate);

      const { eventId } = await stream.emit({ eventType: UNHANDLED });
      expect(await stream.activeCoordinators()).toEqual([{ workflow_uuid: coordinator }]);
      expect(await stream.statuses([eventId])).toEqual(["pending"]);
      await gate.query("ROLLBACK");

      await stream.untilStatuses([eventId], ["dispatched"], 10_000);
      expect(await coordinatorOf(stream, eventId)).not.toBe(coordinator);
      expect((await stream.outcome(coordinator)).output).toEqual({
        pages: 1,
        claimed: 0,
        stop: "empty",
      });
      expect((await stream.outcome(`${coordinator}:follow-up`)).status).toBe("SUCCESS");
    } finally {
      await gate.end();
    }
  },
);

zaytraTest(
  {
    sc: "SC-m9w6",
    workflow,
    aspect: "happy-path",
    title: "an event that no service handles is dispatched without a delivery",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const { eventId } = await stream.emit({ eventType: UNHANDLED });
    const handled = await stream.emit();
    await stream.untilStatuses([eventId, handled.eventId], ["dispatched", "dispatched"]);
    expect(await stream.deliveries(eventId)).toEqual([]);
    expect(await stream.deliveries(handled.eventId)).toHaveLength(1);
    expect((await stream.events([eventId]))[0]!.dispatch_completed_at).not.toBeNull();
  },
);

zaytraTest(
  {
    sc: "SC-h4e7",
    workflow,
    aspect: "happy-path",
    title: "1201 accumulated events are claimed in three ordered pages by one coordinator",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(180_000);
    const stream = await eventStream(request, endpoints);
    await setupDelivered(endpoints.databases, stream.organizationId);
    const eventIds = await stream.whilePending(async () => {
      const { eventId } = await stream.emit({ eventType: UNHANDLED });
      return [eventId, ...(await copies(stream, eventId, 1200))];
    });
    await stream.quiet(90_000);
    const rows = await stream.events(eventIds);
    expect(rows).toHaveLength(1201);
    expect(new Set(rows.map(({ status }) => status))).toEqual(new Set(["dispatched"]));
    const coordinator = await coordinatorOf(stream, eventIds[0]!);
    // The rows are in dispatch order, so every page is one unbroken range of them.
    expect(rows.map((row) => row.locked_by)).toEqual([
      ...Array(500).fill(`${coordinator}:page:1`),
      ...Array(500).fill(`${coordinator}:page:2`),
      ...Array(201).fill(`${coordinator}:page:3`),
    ]);
    expect((await stream.outcome(coordinator)).output).toEqual({
      pages: 4,
      claimed: 1201,
      stop: "empty",
    });
  },
);

zaytraTest(
  {
    sc: "SC-g12m",
    workflow,
    aspect: "happy-path",
    title: "a full window stops the coordinators until a page outcome frees it",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(180_000);
    const stream = await eventStream(request, endpoints);
    // An event of the setup would take a place too.
    await setupDelivered(endpoints.databases, stream.organizationId);
    await stream.quiet();
    const window = `e2e:${randomUUID()}`;
    const counts = async () => {
      const rows = await stream.db(
        `SELECT status, count(*)::int AS n FROM public.domain_events
         WHERE scope_id=$1 AND status IN ('pending','claimed','dispatching') GROUP BY status`,
        [stream.organizationId],
      );
      return Object.fromEntries(rows.map(({ status, n }) => [status, n]));
    };
    const fileId = randomUUID();
    try {
      const eventIds = await stream.whileHandlerHangs(fileId, async (release) => {
        const mine = await stream.whilePending(async () => {
          const { eventId } = await stream.emit({ payload: { fileId } });
          const pending = await copies(stream, eventId, 19);
          await copies(stream, eventId, 7990, {
            status: "dispatching",
            offset: 19,
            lockedBy: window,
          });
          return [eventId, ...pending];
        });
        await expect
          .poll(async () => [await counts(), (await stream.activeCoordinators()).length], {
            timeout: 30_000,
          })
          .toEqual([{ dispatching: 8000, pending: 10 }, 0]);
        const first = await stream.outcome(await coordinatorOf(stream, mine[0]!));
        expect(first.output).toEqual({ pages: 2, claimed: 10, stop: "windowFull" });
        const nextId = await stream.dispatch();
        const next = await stream.outcome(nextId);
        expect(next.output).toEqual({ pages: 1, claimed: 0, stop: "windowFull" });
        // Its follow-up leaves the full window to the page outcome.
        const followUp = await stream.outcome(`${nextId}:follow-up`);
        expect(followUp.output).toEqual({ nextCoordinatorId: null });
        expect(await counts()).toEqual({ dispatching: 8000, pending: 10 });
        await release();
        return mine;
      });
      await stream.untilStatuses(eventIds, Array(20).fill("dispatched"), 90_000);
      const pages = (await stream.events(eventIds)).map((row) => row.locked_by);
      expect(new Set(pages.slice(0, 10)).size).toBe(1);
      // The outcome of the first page has enqueued the coordinator of the rest.
      expect(pages.slice(10)).toEqual(Array(10).fill(`${pages[0]}:settle:dispatch:page:1`));
    } finally {
      await stream.db("DELETE FROM public.domain_events WHERE locked_by=$1", [window]);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-s7k4", "SC-w9c1"],
    workflow,
    aspect: "error",
    title: "a rejected event goes to the dead letters, the next ones are delivered, none repeats",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    await setupDelivered(endpoints.databases, stream.organizationId);
    const subject = { type: "File", id: randomUUID() };
    const [rejected, accepted] = [randomUUID(), randomUUID()];
    const result = {
      success: false,
      error: { message: "rejected by the test", code: "E2E_REJECTED", retryable: false },
    };
    await stream.intercept(PAYLOAD_FILE, rejected, { mode: "RETURN", result }, (rejections) =>
      stream.intercept(PAYLOAD_FILE, accepted, { mode: "PASS" }, async (deliveries) => {
        const first = await stream.whilePending(async () => [
          (await stream.emit({ subject, payload: { fileId: rejected } })).eventId,
          (await stream.emit({ subject, payload: { fileId: accepted } })).eventId,
        ]);
        await stream.untilStatuses(first, ["failed", "dispatched"]);
        const later = await stream.emit({ subject, payload: { fileId: accepted } });
        await stream.untilStatuses([later.eventId], ["dispatched"]);
        expect(await stream.deadLetters(first[0]!)).toEqual([
          expect.objectContaining({
            scope_id: stream.organizationId,
            handler_service: "iam",
            handler_action: HANDLER,
            error: result.error.message,
            error_code: result.error.code,
            attempts: 1,
          }),
        ]);

        await stream.quiet();
        const eventIds = [...first, later.eventId];
        const settled = await stream.events(eventIds);
        const { output } = await stream.outcome(await stream.dispatch());
        expect(output).toEqual({ pages: 1, claimed: 0, stop: "empty" });
        expect(await stream.events(eventIds)).toEqual(settled);
        expect([await rejections(), await deliveries()]).toEqual([1, 2]);
      }),
    );
  },
);

zaytraTest(
  {
    sc: "SC-f6c2",
    workflow,
    aspect: "happy-path",
    title: "a slow handler holds only the next event of its subject",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    await stream.quiet();
    const subject = { type: "File", id: randomUUID() };
    const [slow, next, other] = [randomUUID(), randomUUID(), randomUUID()];
    const pass = { mode: "PASS" as const };
    await stream.intercept(PAYLOAD_FILE, slow, pass, (slowCalls) =>
      stream.intercept(PAYLOAD_FILE, next, pass, (nextCalls) =>
        stream.whileHandlerHangs(slow, async (release) => {
          const [slowId, nextId, otherId] = await stream.whilePending(async () => [
            (await stream.emit({ subject, payload: { fileId: slow } })).eventId,
            (await stream.emit({ subject, payload: { fileId: next } })).eventId,
            (await stream.emit(stream.fileDeletion(other))).eventId,
          ]);
          // The page is one: its outcome waits, so the result of the other handler is read directly.
          await expect
            .poll(
              () =>
                stream.db(
                  `SELECT succeeded_event_ids FROM public.event_delivery_outcomes
                   WHERE scope_id=$1 AND $2=ANY(succeeded_event_ids)`,
                  [stream.organizationId, otherId],
                ),
              { timeout: 20_000 },
            )
            .toEqual([{ succeeded_event_ids: [otherId] }]);
          await expect.poll(slowCalls, fast).toBe(1);
          expect(await nextCalls()).toBe(0);
          expect(await stream.statuses([slowId!, nextId!])).toEqual(["dispatching", "dispatching"]);
          await release();
          await stream.untilStatuses(
            [slowId!, nextId!, otherId!],
            ["dispatched", "dispatched", "dispatched"],
          );
          expect([await slowCalls(), await nextCalls()]).toEqual([1, 1]);
        }),
      ),
    );
  },
);

zaytraTest(
  {
    sc: "SC-esr2",
    workflow,
    aspect: "error",
    title: "an event that changed after the claim is not delivered and its outcome is unknown",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    await stream.quiet();
    const subject = { type: "File", id: randomUUID() };
    const [slow, changed] = [randomUUID(), randomUUID()];
    await stream.intercept("event.subject.id", subject.id, { mode: "PASS" }, (calls) =>
      stream.whileHandlerHangs(slow, async (release) => {
        const eventIds = await stream.whilePending(async () => [
          (await stream.emit({ subject, payload: { fileId: slow } })).eventId,
          (await stream.emit({ subject, payload: { fileId: changed } })).eventId,
        ]);
        // The second delivery is accepted but waits for the first one of the same subject.
        await stream.untilStatuses(eventIds, ["dispatching", "dispatching"]);
        await expect.poll(calls, fast).toBe(1);
        await stream.db("UPDATE public.domain_events SET payload=$2 WHERE event_id=$1", [
          eventIds[1],
          JSON.stringify({ fileId: randomUUID() }),
        ]);
        await release();
        await stream.untilStatuses(eventIds, ["dispatched", "failed"]);
        expect(await calls()).toBe(1);
        const [delivery] = await stream.deliveries(eventIds[1]!);
        expect((await stream.outcome(delivery!.workflowId)).status).toBe("ERROR");
        expect(await stream.deadLetters(eventIds[1]!)).toEqual([
          expect.objectContaining({
            handler_action: HANDLER,
            error_code: "EVENT_DELIVERY_OUTCOME_UNKNOWN",
          }),
        ]);
      }),
    );
  },
);

zaytraTest(
  {
    sc: "SC-esr4",
    workflow,
    aspect: "happy-path",
    title: "the data that a handler returns is not stored",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const fileId = randomUUID();
    const marker = randomUUID();
    const result = { success: true, data: { marker, filler: "x".repeat(200_000) } };
    await stream.intercept(PAYLOAD_FILE, fileId, { mode: "RETURN", result }, async (calls) => {
      const { eventId } = await stream.emit({ payload: { fileId } });
      await stream.untilStatuses([eventId], ["dispatched"]);
      expect(await calls()).toBe(1);
      const [delivery] = await stream.deliveries(eventId);
      expect((await stream.outcome(delivery!.workflowId)).output).toEqual({
        succeededEventIds: [eventId],
        failedEventIds: [],
        attempts: 1,
      });
    });
    for (const table of ["workflow_output", "operation_outputs"]) {
      expect(
        await stream.dbos(
          `SELECT workflow_uuid FROM dbos.${table} WHERE position($1 in coalesce(output, '')) > 0`,
          [marker],
        ),
        table,
      ).toEqual([]);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-u1r9", "SC-w2h5", "SC-ev03", "SC-ev01"],
    workflow,
    aspects: ["idempotency", "auth-forbidden"],
    title: "a repeated delivery returns its result, and another service cannot start one",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const fileId = randomUUID();
    await stream.intercept(PAYLOAD_FILE, fileId, { mode: "PASS" }, async (calls) => {
      const { eventId } = await stream.emit({ payload: { fileId } });
      await stream.untilStatuses([eventId], ["dispatched"]);
      const [event] = await stream.events([eventId]);
      const [{ workflowId, params }] = (await stream.deliveries(eventId)) as [
        Awaited<ReturnType<Stream["deliveries"]>>[number],
      ];
      const { callerService, ...delivery } = params;
      expect(callerService).toBe("events");
      const repeat = {
        operation: "events.deliver",
        sourceService: "events",
        organizationId: stream.organizationId,
        params: delivery,
        idempotency: {
          source: "workflow",
          workflowId: event!.locked_by,
          stepId: "deliver",
          callId: workflowId,
          organizationId: stream.organizationId,
        },
        options: { workflowId },
      };
      const { output } = await stream.outcome(workflowId);
      expect(output).toEqual({ succeededEventIds: [eventId], failedEventIds: [], attempts: 1 });
      expect(await stream.broker.run(repeat)).toEqual({ workflowId, result: output });
      expect(await stream.deliveries(eventId)).toHaveLength(1);

      const forgedId = `events:delivery:${randomUUID()}`;
      const forged = await stream.broker.start({
        ...repeat,
        sourceService: "media",
        params: { ...delivery, callerService: "events" },
        options: { workflowId: forgedId },
      });
      expect(forged.status, JSON.stringify(forged)).toBe(403);
      expect(
        await stream.dbos("SELECT 1 FROM dbos.workflow_status WHERE workflow_uuid=$1", [forgedId]),
      ).toEqual([]);
      expect(await calls()).toBe(1);
    });
  },
);

/** Emits after a page that ended early with this status and expects the coordinator to stop. */
async function stoppedPage(stream: Stream, status: string, stopped: Record<string, unknown>) {
  const claimed = await stream.emit({ eventType: UNHANDLED });
  await stream.untilStatuses([claimed.eventId], ["dispatched"]);
  await stream.quiet();
  const pageId = (await stream.events([claimed.eventId]))[0]!.locked_by;
  const page = async () =>
    (
      await stream.dbos("SELECT status FROM dbos.workflow_status WHERE workflow_uuid=$1", [pageId])
    )[0]!.status;
  // The page of a real event is returned to the state in which it has ended too early.
  const setPage = async (pageStatus: string, eventStatus: string) => {
    await stream.dbos("UPDATE dbos.workflow_status SET status=$2 WHERE workflow_uuid=$1", [
      pageId,
      pageStatus,
    ]);
    await stream.db("UPDATE public.domain_events SET status=$2 WHERE event_id=$1", [
      claimed.eventId,
      eventStatus,
    ]);
  };
  await setPage(status, "claimed");
  try {
    const { eventId } = await stream.emit({ eventType: UNHANDLED });
    // The second start is a new coordinator: the first one has already finished.
    for (let attempt = 1; attempt <= 2; attempt++) {
      expect(await stream.outcome(await stream.dispatch())).toMatchObject(stopped);
    }
    expect(await page()).toBe(status);
    expect(await stream.statuses([claimed.eventId, eventId])).toEqual(["claimed", "pending"]);

    // Only the page itself was in the way.
    await setPage("SUCCESS", "dispatched");
    await stream.dispatch();
    await stream.untilStatuses([eventId], ["dispatched"]);
  } finally {
    await setPage("SUCCESS", "dispatched");
  }
}

zaytraTest(
  {
    sc: "SC-k155",
    workflow,
    aspect: "recovery",
    title: "a page cancelled by an operator holds its organization and is not resumed",
  },
  async ({ request, endpoints }) => {
    await stoppedPage(await eventStream(request, endpoints), "CANCELLED", {
      status: "SUCCESS",
      output: { pages: 1, claimed: 0, stop: "blocked" },
    });
  },
);

zaytraTest(
  {
    sc: "SC-t2ed",
    workflow,
    aspect: "recovery",
    title: "a page that failed outside its steps stops the coordinator with an error",
  },
  async ({ request, endpoints }) => {
    await stoppedPage(await eventStream(request, endpoints), "ERROR", {
      status: "ERROR",
      error: expect.stringContaining("EVENT_DISPATCH_PAGE_FAILED"),
    });
  },
);

zaytraTest(
  {
    sc: "SC-k2m9",
    workflow,
    aspect: "recovery",
    title: "a call that did not reach the handler is repeated with the same event and key",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    await stream.quiet();
    // The key of a delivery contains the event ID, so only calls for this event are counted.
    let finished: Promise<void> | undefined;
    const eventId = await stream.whilePending(async () => {
      const published = await stream.emit();
      const key = `${published.eventId}:${HANDLER}`;
      let armed!: () => void;
      const ready = new Promise<void>((resolve) => (armed = resolve));
      finished = stream.intercept(
        "delivery.idempotencyKey",
        key,
        { mode: "RETRYABLE_THROW", times: 1 },
        async (calls) => {
          armed();
          await expect.poll(calls, fast).toBe(1);
          expect(["claimed", "dispatching"]).toContain(
            (await stream.statuses([published.eventId]))[0],
          );
          await stream.untilStatuses([published.eventId], ["dispatched"]);
          expect(await calls()).toBe(2);
        },
      );
      await Promise.race([ready, finished]);
      return published.eventId;
    });
    await finished;
    const deliveries = await stream.deliveries(eventId);
    expect(deliveries).toHaveLength(1);
    const [{ workflowId, params }] = deliveries as [(typeof deliveries)[number]];
    expect(params.handler).toMatchObject({
      action: HANDLER,
      retryPolicy: { maxAttempts: 10, intervalSeconds: 1, backoffRate: 2 },
    });
    expect((await stream.outcome(workflowId)).output).toEqual({
      succeededEventIds: [eventId],
      failedEventIds: [],
      attempts: 2,
    });
    expect((await stream.outcome(`${workflowId}:attempt:2`)).status).toBe("SUCCESS");
    expect(await stream.deadLetters(eventId)).toEqual([]);
  },
);

zaytraTest(
  {
    sc: "SC-p5h2",
    workflow,
    aspect: "auth-forbidden",
    title: "a service that calls a handler as an event producer is refused before the handler",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const fileId = randomUUID();
    const eventId = randomUUID();
    const params = {
      event: {
        eventId,
        eventType: HANDLED,
        eventSequence: 1,
        timestamp: new Date().toISOString(),
        source: "media",
        payload: { fileId },
        emitKey: eventId,
        context: { organizationId: stream.organizationId, correlationId: randomUUID() },
        subject: { type: "File", id: fileId },
      },
      delivery: {
        jobId: randomUUID(),
        idempotencyKey: `${eventId}:${HANDLER}`,
        attempt: 1,
        maxAttempts: 10,
      },
    };
    const producer = { kind: "event" as const, service: "media" };
    await stream.intercept(PAYLOAD_FILE, fileId, { mode: "PASS" }, async (calls) => {
      const forged = await stream.broker.call(HANDLER, params, "media", producer);
      expect(forged.status, JSON.stringify(forged)).toBe(403);
      expect(forged.result).toBeUndefined();
      expect(await calls()).toBe(0);
      // The same request is valid when Events sends it.
      const delivered = await stream.broker.call(HANDLER, params, "events", producer);
      expect(delivered.status, JSON.stringify(delivered.error)).toBe(200);
      expect(delivered.result).toEqual({ success: true });
      expect(await calls()).toBe(1);
    });
  },
);
