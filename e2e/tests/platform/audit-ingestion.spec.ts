import { randomUUID } from "node:crypto";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { ProjectCreateDocument, ProjectDeleteDocument } from "../../codegen/graphql.js";
import {
  auditScope,
  cdnRule,
  deliver,
  globalId,
  historyReader,
  mediaFact,
  record,
  storedFact,
  targetOperation,
  type Fact,
  type FactOperation,
  type FactOptions,
} from "../../fixtures/audit.js";
import { query } from "../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../fixtures/graphql.js";
import { reachDeadline } from "../../fixtures/project.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

const nothing = { entries: [], operations: [], targets: [] };

/** The terminal answer for one rejected fact: Events must not retry it. */
const rejected = ({ eventId }: Fact) => ({
  success: false,
  outcomes: [expect.objectContaining({ eventId, success: false, retryable: false })],
  failedEventIds: [eventId],
  error: expect.objectContaining({ code: "AUDIT_EVENT_REJECTED", retryable: false }),
});

/** A fact with visible values: the contract of `fileCreated` declares these paths as visible. */
function fileFact(
  owner: Parameters<typeof mediaFact>[0],
  changes: FactOperation["changes"],
  options: FactOptions = {},
) {
  const aggregate = { type: GlobalIdEntity.File, id: randomUUID() };
  return mediaFact(owner, {
    eventType: "fileCreated",
    command: "fileCreateExternal",
    action: "CREATE",
    aggregate,
    operations: [
      { position: 0, type: "fileCreateExternal", action: "CREATE", target: aggregate, changes },
    ],
    ...options,
  });
}

zaytraTest(
  {
    sc: ["SC-a9w5", "SC-g9v2", "SC-r2w8"],
    aspects: ["happy-path", "idempotency"],
    title: "a delivered fact becomes one entry with all its operations, changes and targets",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const history = historyReader(request, endpoints.gateway, owner.headers);
    const [first, second] = [cdnRule(), cdnRule()];
    const changes = [
      { path: "rules.priority", kind: "SET" },
      { path: "rules.match", kind: "ADD", after: { state: "OMITTED" as const } },
      { path: "rules.priority", kind: "REMOVE", before: { state: "MASKED" as const } },
    ];
    const fact = mediaFact(owner, {
      operations: [
        { position: 0, type: "ruleCreate", action: "CREATE", target: first, changes: [] },
        { position: 1, type: "ruleUpdate", action: "UPDATE", target: second, changes },
      ],
    });
    await record(request, endpoints, fact);
    const { edges, totalCount } = await history({
      first: 10,
      where: { aggregateId: globalId(fact.subject) },
    });
    expect(totalCount).toBe(1);
    expect(edges[0]!.node.eventId).toBe(fact.eventId);
    const value = (state: string) => ({ state, value: null });
    expect(edges[0]!.node.operations).toEqual([
      {
        position: 0,
        type: "ruleCreate",
        action: "CREATE",
        target: { type: first.type, id: globalId(first) },
        changes: [],
      },
      {
        position: 1,
        type: "ruleUpdate",
        action: "UPDATE",
        target: { type: second.type, id: globalId(second) },
        changes: [
          { path: "rules.priority", kind: "SET", before: null, after: null },
          { path: "rules.match", kind: "ADD", before: null, after: value("OMITTED") },
          { path: "rules.priority", kind: "REMOVE", before: value("MASKED"), after: null },
        ],
      },
    ]);
    for (const target of [first, second]) {
      const timeline = await history({ first: 10, where: { targetId: globalId(target) } });
      expect(timeline.edges.map(({ node }) => node.eventId)).toEqual([fact.eventId]);
    }
    const stored = await storedFact(endpoints.databases.business, fact.eventId);
    await record(request, endpoints, fact);
    expect(await storedFact(endpoints.databases.business, fact.eventId)).toEqual(stored);
  },
);

zaytraTest(
  {
    sc: "SC-t6m3",
    aspects: ["auth-forbidden", "validation"],
    title: "a direct action caller and a delivery without an idempotency key store nothing",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const direct = mediaFact(owner);
    const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
      data: {
        action: "audit.auditFactRecorded:batch",
        callerService: "media",
        params: {
          events: [direct],
          deliveries: [{ jobId: randomUUID(), attempt: 1, maxAttempts: 1, idempotencyKey: "key" }],
        },
      },
    });
    expect(await response.text()).toContain("AUDIT_EVENT_REJECTED");
    const keyless = mediaFact(owner);
    expect(await deliver(request, endpoints, [keyless], "")).toEqual(rejected(keyless));
    for (const { eventId } of [direct, keyless]) {
      expect(await storedFact(endpoints.databases.business, eventId)).toEqual(nothing);
    }
    // The same fact with a key is valid, so only the missing key caused the rejection.
    await record(request, endpoints, keyless);
  },
);

zaytraTest(
  {
    sc: ["SC-q7h2", "SC-j4v8"],
    aspects: ["happy-path", "validation"],
    title: "visible values are stored unchanged and a value that contradicts its state is rejected",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const database = endpoints.databases.business;
    const changes = [
      { path: "mimeType", kind: "SET", after: { state: "VISIBLE" as const, value: "image/png" } },
      { path: "sizeBytes", kind: "SET", after: { state: "VISIBLE" as const, value: null } },
      { path: "originalName", kind: "SET", after: { state: "MASKED" as const } },
      { path: "sourceUrl", kind: "SET", after: { state: "OMITTED" as const } },
    ];
    const valid = fileFact(owner, changes);
    await record(request, endpoints, valid);
    expect((await storedFact(database, valid.eventId)).operations[0].changes).toEqual(changes);

    const secret = `secret-${randomUUID()}`;
    for (const after of [
      { state: "VISIBLE" as const },
      { state: "MASKED" as const, value: secret },
      { state: "OMITTED" as const, value: secret },
    ]) {
      const invalid = fileFact(owner, [{ path: "mimeType", kind: "SET", after }]);
      expect(await deliver(request, endpoints, [invalid]), after.state).toEqual(rejected(invalid));
      expect(await storedFact(database, invalid.eventId), after.state).toEqual(nothing);
    }
  },
);

zaytraTest(
  {
    sc: "SC-q8c6",
    aspect: "happy-path",
    title: "integration fields of a public event reach neither the audit storage nor the history",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const database = endpoints.databases.business;
    const displayName = `Integration only ${randomUUID()}`;
    const { projectCreate } = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      {
        input: { organizationId: owner.organizationId, name: `p-${owner.suffix}`, displayName },
      },
      owner.headers,
    );
    expect(projectCreate.userErrors).toEqual([]);
    const project = projectCreate.project!;
    const { projectId } = auditScope({ organizationId: owner.organizationId, project });
    const published = () =>
      query(
        database,
        `SELECT payload FROM public.domain_events
         WHERE subject_id=$1 AND event_type='projectCreated'`,
        [projectId],
      );
    await expect.poll(async () => (await published()).length, { timeout: 20_000 }).toBe(1);
    expect((await published())[0].payload).toMatchObject({ displayName });
    const history = historyReader(request, endpoints.gateway, {
      ...owner.headers,
      "x-project-name": project.name,
    });
    await expect
      .poll(async () => (await history({ first: 10 })).totalCount, { timeout: 20_000 })
      .toBe(1);
    const page = await history({ first: 10 });
    expect(page.edges[0]!.node.eventType).toBe("projectCreated");
    expect(JSON.stringify(page)).not.toContain(displayName);
    const stored = await storedFact(database, page.edges[0]!.node.eventId);
    expect(stored.entries).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(displayName);
  },
);

zaytraTest(
  {
    sc: ["SC-v7n1", "SC-y8n3"],
    aspects: ["idempotency", "validation"],
    title: "a changed repeat and a reused subject sequence are rejected and keep the first record",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const database = endpoints.databases.business;
    const change = (value: string) => [
      { path: "mimeType", kind: "SET", after: { state: "VISIBLE" as const, value } },
    ];
    const aggregate = { type: GlobalIdEntity.File, id: randomUUID() };
    const identity = {
      aggregate,
      commandId: randomUUID(),
      groupId: randomUUID(),
      appliedAt: new Date().toISOString(),
    };
    const original = fileFact(owner, change("image/png"), identity);
    await record(request, endpoints, original);
    const stored = await storedFact(database, original.eventId);
    expect(stored.entries).toHaveLength(1);

    const changed = fileFact(owner, change("image/gif"), { ...identity, sequence: 2 });
    const sameSequence = fileFact(owner, change("image/png"), { aggregate });
    for (const conflict of [changed, sameSequence]) {
      expect(await deliver(request, endpoints, [conflict])).toEqual(rejected(conflict));
      expect(await storedFact(database, conflict.eventId)).toEqual(nothing);
    }
    expect(await storedFact(database, original.eventId)).toEqual(stored);
  },
);

zaytraTest(
  {
    sc: ["SC-n4d8", "SC-ap01"],
    aspects: ["happy-path", "recovery"],
    title: "late facts keep their own sequence, application order, application time and author",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const history = historyReader(request, endpoints.gateway, owner.headers);
    const target = cdnRule();
    const aggregate = mediaFact(owner).subject;
    const [authorA, authorB] = [randomUUID(), randomUUID()];
    const operations = [targetOperation(0, target)];
    const a = mediaFact(owner, {
      aggregate,
      operations,
      actor: { type: "user", id: authorA },
      sequence: 9,
      appliedAt: "2026-01-01T10:00:00.000Z",
      occurredAt: "2026-01-01T12:00:00.000Z",
      applicationSequence: "1",
    });
    const b = mediaFact(owner, {
      aggregate,
      operations,
      actor: { type: "user", id: authorB },
      sequence: 5,
      appliedAt: "2026-01-01T11:00:00.000Z",
      occurredAt: "2026-01-01T11:00:01.000Z",
      applicationSequence: "2",
    });
    const early = mediaFact(owner, { aggregate, sequence: 2 });
    await record(request, endpoints, b);
    const before = await history({ first: 10, where: { targetId: globalId(target) } });
    await record(request, endpoints, a);
    await record(request, endpoints, early);

    const { edges, totalCount } = await history({
      first: 10,
      where: { aggregateId: globalId(aggregate) },
    });
    expect(totalCount).toBe(3);
    expect(edges.map(({ node }) => node.sequence).sort((x, y) => x - y)).toEqual([2, 5, 9]);
    const timeline = await history({ first: 10, where: { targetId: globalId(target) } });
    expect(timeline.edges.map(({ node }) => node.eventId)).toEqual([b.eventId, a.eventId]);
    expect(timeline.edges[0]).toEqual(before.edges[0]);
    const late = timeline.edges[1]!.node;
    expect(late).toMatchObject({
      sequence: 9,
      actor: { id: globalId({ type: GlobalIdEntity.User, id: authorA }) },
      groupId: a.payload.groupId,
      applications: [
        {
          groupId: a.payload.groupId,
          positions: [0],
          subject: { type: aggregate.type, id: globalId(aggregate) },
          applicationSequence: "1",
        },
      ],
    });
    expect(Date.parse(late.applications[0]!.appliedAt)).toBe(Date.parse("2026-01-01T10:00:00Z"));
    expect(Date.parse(late.occurredAt)).toBe(Date.parse("2026-01-01T12:00:00Z"));
    expect(Date.parse(late.recordedAt)).toBeGreaterThan(Date.parse(late.occurredAt));
  },
);

zaytraTest(
  {
    sc: "SC-m8z4",
    aspect: "auth-forbidden",
    title: "the storage refuses to change, delete or truncate entries, operations and targets",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const database = endpoints.databases.business;
    const target = cdnRule();
    const [fact] = await record(
      request,
      endpoints,
      mediaFact(owner, { operations: [targetOperation(0, target)] }),
    );
    const { eventId } = fact!;
    const stored = await storedFact(database, eventId);
    expect([stored.entries.length, stored.operations.length]).toEqual([1, 1]);
    expect(stored.targets.length).toBeGreaterThan(0);
    for (const table of ["audit_entries", "audit_operations", "audit_targets"]) {
      for (const [sql, params] of [
        [`UPDATE audit.${table} SET event_id=event_id WHERE event_id=$1`, [eventId]],
        [`DELETE FROM audit.${table} WHERE event_id=$1`, [eventId]],
        [`TRUNCATE audit.${table} CASCADE`, []],
      ] as const) {
        const failure = await query(database, sql, [...params]).then(
          () => null,
          (error: { code?: string }) => error.code,
        );
        expect(failure, sql).toBe("55000");
      }
    }
    expect(await storedFact(database, eventId)).toEqual(stored);
  },
);

zaytraTest(
  {
    sc: "SC-z3m6",
    aspect: "happy-path",
    title: "old history outlives its project and the API does not expose a retention date",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const database = endpoints.databases.business;
    const [fact] = await record(
      request,
      endpoints,
      mediaFact(owner, {
        occurredAt: "2015-01-01T00:00:00.000Z",
        operations: [targetOperation(0, cdnRule())],
      }),
    );
    const { eventId } = fact!;
    const stored = await storedFact(database, eventId);
    expect(stored.entries).toMatchObject([{ retention_until: null }]);
    const { body } = await graphqlResponse(
      request,
      endpoints.gateway,
      "{ auditEntries(first: 1) { edges { node { id retentionUntil } } } }",
      {},
      owner.headers,
    );
    expect(body?.data ?? null).toBeNull();
    expect(body?.errors?.[0]?.message).toContain("retentionUntil");

    const { projectDelete } = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      { projectId: owner.project.id, commandKey: randomUUID() },
      owner.headers,
    );
    expect(projectDelete.userErrors).toEqual([]);
    await reachDeadline(database, "project", auditScope(owner).projectId);
    expect(await storedFact(database, eventId)).toEqual(stored);
  },
);
