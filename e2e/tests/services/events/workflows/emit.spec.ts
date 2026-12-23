import { randomUUID } from "node:crypto";
import { test } from "../../../../fixtures/api.js";
import { mediaSettings } from "../../../../fixtures/cdn.js";
import {
  eventStream,
  HANDLER,
  UNHANDLED,
  type Publication,
  type Receipt,
} from "../../../../fixtures/events.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";

// One test waits for several deliveries, see DELIVERY.
test.describe.configure({ timeout: 120_000 });

const workflow = "events.emit";

zaytraTest(
  {
    sc: ["SC-y2f6", "SC-n2v6"],
    workflow,
    aspect: "idempotency",
    title: "a repeated publication returns the stored event with its time and sequence",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const publication = stream.publication({ eventType: UNHANDLED });
    const first = await stream.broker.run<Receipt>(publication);
    recordWorkflowExecution({ workflow, ok: true });
    const stored = async () =>
      stream.db(
        `SELECT event_id, event_sequence, timestamp FROM public.domain_events
         WHERE scope_id=$1 AND event_type=$2`,
        [stream.organizationId, UNHANDLED],
      );
    const before = await stored();
    expect(before).toEqual([
      {
        event_id: first.result.eventId,
        event_sequence: first.result.eventSequence,
        timestamp: new Date(first.result.publishedAt),
      },
    ]);
    // A lost response: the caller joins the finished publication.
    expect(await stream.broker.run<Receipt>(publication)).toEqual(first);
    // Without the history of the first run the publication is really executed again.
    await stream.quiet();
    await stream.forget(first.workflowId);
    expect(await stream.broker.run<Receipt>(publication)).toEqual(first);
    expect(await stored()).toEqual(before);
  },
);

zaytraTest(
  {
    sc: "SC-a9r4",
    workflow,
    aspect: "idempotency",
    title: "another parent, type or key is another event",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const original = {
      eventType: UNHANDLED,
      parent: randomUUID(),
      emitKey: "first",
      subject: { type: "Probe", id: randomUUID() },
      payload: { value: 1 },
    };
    const receipts = [];
    for (const change of [
      {},
      { parent: randomUUID() },
      { eventType: `${UNHANDLED}Again` },
      { emitKey: "second" },
    ]) {
      receipts.push(await stream.emit({ ...original, ...change }));
    }
    const ids = receipts.map(({ eventId }) => eventId);
    expect(new Set(ids).size).toBe(4);
    expect(await stream.events(ids)).toHaveLength(4);
    expect(receipts.map(({ eventSequence }) => eventSequence)).toEqual([1, 2, 3, 4]);
  },
);

zaytraTest(
  {
    sc: ["SC-f9t2", "SC-c7q1"],
    workflow,
    aspects: ["happy-path", "tenant-isolation"],
    title: "concurrent events of one subject are numbered without gaps, apart from other subjects",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const neighbour = await eventStream(request, endpoints);
    const subject = { type: "Probe", id: randomUUID() };
    const event = (change: Publication = {}) => ({ eventType: UNHANDLED, subject, ...change });
    const receipts = await Promise.all(Array.from({ length: 8 }, () => stream.emit(event())));
    expect(receipts.map(({ eventSequence }) => eventSequence).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    const others = [
      await neighbour.emit(event()),
      await stream.emit(event({ subject: { ...subject, type: "OtherProbe" } })),
      await stream.emit(event({ subject: { ...subject, id: randomUUID() } })),
    ];
    expect(others.map(({ eventSequence }) => eventSequence)).toEqual([1, 1, 1]);
    expect((await stream.emit(event())).eventSequence).toBe(9);
  },
);

zaytraTest(
  {
    sc: ["SC-h6w9", "SC-d3x7"],
    workflow,
    aspect: "happy-path",
    title: "the handler receives the context, the actor and the payload of the publication",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    // One event for each value: a call counts only when the handler has received this value.
    for (const path of [
      "context.userId",
      "context.correlationId",
      "context.causationId",
      "actor.id",
      "payload.marker",
    ]) {
      const values = {
        payload: { fileId: randomUUID(), marker: randomUUID() },
        context: {
          userId: randomUUID(),
          correlationId: randomUUID(),
          causationId: randomUUID(),
        },
        actor: { type: "system" as const, id: randomUUID() },
      };
      const expected = path
        .split(".")
        .reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], values) as string;
      await stream.intercept(`event.${path}`, expected, { mode: "PASS" }, async (calls) => {
        const { eventId } = await stream.emit(values);
        await stream.untilStatuses([eventId], ["dispatched"]);
        expect(await calls(), path).toBe(1);
        const [stored] = await stream.events([eventId]);
        expect(stored).toMatchObject({
          payload: values.payload,
          user_id: values.context.userId,
          correlation_id: values.context.correlationId,
          causation_id: values.context.causationId,
          actor_type: "system",
          actor_id: values.actor.id,
        });
      });
    }
  },
);

zaytraTest(
  {
    sc: "SC-b1s5",
    workflow,
    aspect: "happy-path",
    title: "an event without an actor is attributed to the service that published it",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    for (const source of ["media", "billing"]) {
      const { eventId } = await stream.emit({ eventType: UNHANDLED, source });
      const [stored] = await stream.events([eventId]);
      expect(stored).toMatchObject({ source, actor_type: "service", actor_id: source });
    }
  },
);

zaytraTest(
  {
    sc: "SC-e8m4",
    workflow,
    aspect: "error",
    title: "a publication returns before the handler is called and survives its failure",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    await stream.quiet();
    const fileId = randomUUID();
    const publication = stream.publication({ payload: { fileId } });
    const result = {
      success: false,
      error: { message: "rejected by the test", code: "E2E_REJECTED", retryable: false },
    };
    await stream.intercept(
      "event.payload.fileId",
      fileId,
      { mode: "RETURN", result },
      async (calls) => {
        const published = await stream.whilePending(async () => {
          const accepted = await stream.broker.run<Receipt>(publication);
          expect(accepted.result.status).toBe("pending");
          expect(await calls()).toBe(0);
          expect(await stream.statuses([accepted.result.eventId])).toEqual(["pending"]);
          return accepted;
        });
        // Nobody but the publication asked for a delivery.
        await stream.untilStatuses([published.result.eventId], ["failed"]);
        expect(await calls()).toBe(1);
        expect(await stream.broker.run<Receipt>(publication)).toEqual(published);
      },
    );
  },
);

zaytraTest(
  {
    sc: "SC-h8pu",
    workflow,
    aspect: "idempotency",
    title: "the audit receipt outlives the transport snapshot and rejects another fact",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const file = { type: "File", id: randomUUID() };
    const parent = randomUUID();
    const publication = (type = "fileDelete") =>
      stream.publication({
        ...stream.fileDeletion(file.id, [
          { position: 0, type, action: "DELETE", target: file, changes: [] },
        ]),
        parent,
        emitKey: "deleted",
      });
    const first = await stream.broker.run<Receipt>(publication());
    const snapshots = () =>
      stream.db(
        "SELECT event_id, event_type, status FROM public.domain_events WHERE subject_id=$1",
        [file.id],
      );
    const fact = (await snapshots()).find((row) => row.event_type === "auditFactRecorded")!;
    const receipt = () =>
      stream.db("SELECT * FROM public.audit_publications WHERE event_id=$1", [fact.event_id]);
    const inventory = await receipt();
    expect(inventory).toEqual([
      expect.objectContaining({
        instance_id: "e2e",
        source: "media",
        digest: expect.stringMatching(/^[a-f0-9]{64}$/),
        event_sequence: 2,
      }),
    ]);
    expect(Object.keys(inventory[0]!)).not.toContain("payload");
    await stream.untilStatuses([first.result.eventId, fact.event_id], ["dispatched", "dispatched"]);
    await stream.quiet();

    // Only the snapshots of this file are older than the retention period.
    await stream.db(
      "UPDATE public.domain_events SET timestamp=now() - interval '400 days' WHERE subject_id=$1",
      [file.id],
    );
    const cleaned = await stream.broker.call(
      "events.cleanupDomainEvents",
      { retentionDays: 365, batchSize: 1000 },
      "events",
    );
    expect(cleaned.status, JSON.stringify(cleaned.error)).toBe(200);
    expect(await snapshots()).toEqual([]);
    expect(await receipt()).toEqual(inventory);

    await stream.forget(first.workflowId);
    expect(await stream.broker.run<Receipt>(publication())).toEqual(first);
    expect(await snapshots()).toEqual([]);
    expect(await receipt()).toEqual(inventory);

    await stream.forget(first.workflowId);
    const changed = publication("fileTrash");
    const accepted = await stream.broker.start(changed);
    expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
    const refused = await stream.broker.finish(first.workflowId, changed);
    expect(refused.result).toBeUndefined();
    const refusal = await stream.outcome(first.workflowId);
    expect(refusal.status).toBe("ERROR");
    expect(refusal.error).toContain("Conflicting immutable publication");
    expect(await receipt()).toEqual(inventory);
  },
);

zaytraTest(
  {
    sc: "SC-ecp2",
    workflows: [workflow, "media.cdnConfigurationCreate"],
    aspects: ["happy-path", "auth-unauthenticated", "auth-forbidden", "tenant-isolation"],
    title: "a background publication is delivered but does not carry administrative rights",
  },
  async ({ request, endpoints }) => {
    const stream = await eventStream(request, endpoints);
    const outsider = await eventStream(request, endpoints);
    const fileId = randomUUID();
    const publication = stream.publication({ payload: { fileId } });
    const { workflowId, result } = await stream.intercept(
      "event.payload.fileId",
      fileId,
      { mode: "PASS", action: HANDLER },
      async (calls) => {
        const published = await stream.broker.run<Receipt>(publication);
        await stream.untilStatuses([published.result.eventId], ["dispatched"]);
        expect(await calls()).toBe(1);
        return published;
      },
    );
    expect(await stream.events([result.eventId])).toMatchObject([
      { scope_type: "organization", scope_id: stream.organizationId, user_id: null },
    ]);

    const readable = await stream.broker.read<Receipt>(workflowId, publication);
    expect(readable.data?.result).toEqual(result);
    for (const reader of [
      { ...publication, organizationId: outsider.organizationId },
      { ...publication, sourceService: "billing" },
    ]) {
      const refused = await stream.broker.read(workflowId, reader);
      expect(refused.status, JSON.stringify(refused)).toBe(403);
      expect(refused.data).toBeUndefined();
    }

    // The scope of a service neither starts a command of a person nor reads its result.
    const media = await mediaSettings(request, endpoints, stream.owner);
    const command = media.commands.create({
      name: "background",
      provider: "custom",
      baseUrl: "https://cdn.example",
    });
    const service = { ...command, admin: undefined, organizationId: stream.organizationId };
    const started = await stream.broker.start(service);
    expect(started.status, JSON.stringify(started)).toBe(401);
    expect(await media.configurations()).toEqual([]);
    const administrative = await media.run<{ configuration: { id: string }; userErrors: [] }>(
      command,
    );
    expect((await stream.broker.read(administrative.workflowId, service)).status).toBe(403);
  },
);
