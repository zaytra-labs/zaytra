import { randomUUID } from "node:crypto";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  ActivityDocument,
  ActorNameDocument,
  AuditPageDocument,
  CommentDocument,
  HistoryDocument,
  OrganizationHistoryDocument,
  OrganizationMemberOperationAction,
  ProjectDeleteDocument,
  ProjectUpdateDocument,
  type AuditPageQueryVariables,
  type HistoryQueryVariables,
} from "../../../../../codegen/graphql.js";
import { adminContextClaims, signAdminContext } from "../../../../../fixtures/admin-context.js";
import {
  auditScope,
  cdnRule,
  globalId,
  historyReader,
  mediaFact,
  record,
  siblingProject,
  storedFact,
  targetOperation,
  withoutReading,
} from "../../../../../fixtures/audit.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { session } from "../../../../../fixtures/session.js";
import { standPort } from "../../../../../fixtures/stand.js";
import { expect, recordGraphqlExecution, zaytraTest } from "../../../../../fixtures/testing.js";

const surface = "Query.auditEntries";
const auditSubgraph = `http://127.0.0.1:${standPort(11033)}/graphql`;
const historyTables = ["audit.audit_entries", "audit.audit_operations", "audit.audit_targets"];
const eventIds = (page: { edges: { node: { eventId: string } }[] }) =>
  page.edges.map(({ node }) => node.eventId);
const emptyPage = {
  edges: [],
  pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
  totalCount: 0,
};

zaytraTest(
  {
    sc: ["SC-w6e3", "SC-d4t8"],
    surfaces: ["Query.auditEntries", "Mutation.auditCommentCreate", "Query.auditActivityLog"],
    aspects: ["happy-path", "idempotency"],
    title:
      "target history keeps chronology, filters, counts and both cursor directions when comments are added",
  },
  async ({ request, endpoints }) => {
    const { headers, project } = await session(request, endpoints);
    const targetId = project.id;
    const page = async (input: Partial<AuditPageQueryVariables>) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          AuditPageDocument,
          { where: { targetId }, ...input },
          headers,
        )
      ).auditEntries;
    for (const displayName of ["First change", "Second change"]) {
      const { projectUpdate } = await graphql(
        request,
        endpoints.gateway,
        ProjectUpdateDocument,
        {
          projectId: targetId,
          operations: { identity: { name: project.name, displayName } },
        },
        headers,
      );
      expect(projectUpdate.userErrors).toEqual([]);
    }
    await expect
      .poll(async () => (await page({ first: 10 })).totalCount, { timeout: 20000 })
      .toBe(3);
    const complete = await page({ first: 10 });
    expect(complete.edges.map(({ node }) => node.action)).toEqual(["UPDATE", "UPDATE", "CREATE"]);
    const first = await page({ first: 1 });
    const after = first.pageInfo.endCursor!;
    const next = await page({ first: 2, after });
    expect(next.totalCount).toBe(3);
    expect([...first.edges, ...next.edges]).toEqual(complete.edges);
    expect((await page({ last: 1, before: next.pageInfo.startCursor })).edges).toEqual(first.edges);
    expect(await page({ first: 1, after: next.pageInfo.endCursor })).toMatchObject({
      edges: [],
      totalCount: 3,
      pageInfo: { startCursor: null, endCursor: null },
    });
    const commands = [complete.edges[0]!.node.command];
    const equivalent = await page({
      first: 1,
      where: { targetId, commands: [...commands, ...commands], actions: [] },
    });
    const resumed = await page({
      first: 1,
      after: equivalent.pageInfo.endCursor,
      where: { targetId, commands },
    });
    // A cursor belongs to its filter, so only the entry itself is the same in both histories.
    expect(resumed.edges.map(({ node }) => node)).toEqual([complete.edges[1]!.node]);
    expect(resumed.totalCount).toBe(2);
    expect((await page({ first: 10, where: { targetId, commands } })).totalCount).toBe(2);
    const wrongFilter = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        AuditPageDocument,
        { first: 1, after, where: { targetId, commands } },
        headers,
      )
    ).response;
    expect((await wrongFilter.json()).errors?.length).toBeGreaterThan(0);

    const input = {
      clientMutationId: crypto.randomUUID(),
      entityId: targetId,
      message: "Review complete",
    };
    const result = await graphql(request, endpoints.gateway, CommentDocument, { input }, headers);
    expect(result.auditCommentCreate.userErrors).toEqual([]);
    const retry = await graphql(request, endpoints.gateway, CommentDocument, { input }, headers);
    expect(retry.auditCommentCreate).toEqual(result.auditCommentCreate);
    const activity = await graphql(
      request,
      endpoints.gateway,
      ActivityDocument,
      { entityId: targetId },
      headers,
    );
    expect(activity.auditActivityLog.totalCount).toBe(complete.totalCount + 1);
    expect(activity.auditActivityLog.edges.map(({ node }) => node)).toContainEqual({
      __typename: "AuditComment",
      ...result.auditCommentCreate.comment,
    });
    expect(await page({ first: 10 })).toEqual(complete);
  },
);

zaytraTest(
  {
    sc: ["SC-b6m1", "SC-d9c5", "SC-c4m7", "SC-h9p5", "SC-tm19"],
    surface,
    aspects: ["happy-path", "tenant-isolation"],
    title: "combined filters intersect, include both time bounds and compare commands exactly",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const stranger = await session(request, endpoints);
    const history = historyReader(request, endpoints.gateway, owner.headers);
    const aggregate = mediaFact(owner).subject;
    const actor = { type: "user" as const, id: randomUUID() };
    const from = "2026-02-01T00:00:00.123456Z";
    const middle = "2026-02-01T00:00:00.123457Z";
    const to = "2026-02-01T00:00:00.123458Z";
    let sequence = 0;
    const fact = (occurredAt: string, options: Parameters<typeof mediaFact>[1] = {}) =>
      mediaFact(owner, { aggregate, actor, occurredAt, sequence: ++sequence, ...options });
    const matching = [fact(from!), fact(middle!), fact(to!)];
    await record(
      request,
      endpoints,
      ...matching,
      fact("2026-02-01T00:00:00.123455Z"),
      fact("2026-02-01T00:00:00.123459Z"),
      fact(middle!, { actor: { type: "user", id: randomUUID() } }),
      fact(middle!, {
        eventType: "cdnConfigurationDeleted",
        command: "cdnConfigurationDelete",
        action: "DELETE",
      }),
      fact(middle!, { aggregate: mediaFact(owner).subject }),
      mediaFact(stranger, { aggregate, actor, occurredAt: middle }),
    );
    const where = {
      aggregateId: globalId(aggregate),
      actorId: globalId({ type: GlobalIdEntity.User, id: actor.id }),
      actions: ["CREATE", "UPDATE"],
      commands: ["cdnConfigurationUpdate"],
      occurredFrom: from,
      occurredTo: to,
    } as NonNullable<HistoryQueryVariables["where"]>;
    const page = await history({ first: 10, where });
    expect(eventIds(page)).toEqual(matching.map(({ eventId }) => eventId).reverse());
    expect(page.edges.map(({ node }) => node.occurredAt)).toEqual(
      Array(3).fill("2026-02-01T00:00:00.123Z"),
    );
    expect(new Set(page.edges.map(({ cursor }) => cursor)).size).toBe(3);
    const shifted = { ...where, occurredFrom: "2026-02-01T02:00:00.123456+02:00" };
    expect(await history({ first: 10, where: shifted })).toEqual(page);
    const after = await history({ first: 1, after: page.edges[0]!.cursor, where: shifted });
    expect(after.edges).toEqual(page.edges.slice(1, 2));
    const before = await history({ last: 1, before: page.edges[2]!.cursor, where });
    expect(before.edges).toEqual(after.edges);
    await withoutReading(endpoints.databases.business, historyTables, async () => {
      const inverted = await graphqlResponse(
        request,
        endpoints.gateway,
        HistoryDocument,
        { first: 1, where: { occurredFrom: middle, occurredTo: from } },
        owner.headers,
      );
      expect(inverted.body?.errors).toMatchObject([{ extensions: { code: "BAD_USER_INPUT" } }]);
      for (const bad of [
        12,
        "2026-02-30T00:00:00Z",
        "2026-02-01",
        "2026-02-01T00:00:00",
        "2026-02-01T00:00:00.1234567Z",
      ]) {
        for (const [document, variables] of [
          [
            "query TestDate($at:DateTime!){ auditEntries(first:1, where:{occurredFrom:$at}) { totalCount } }",
            { at: bad },
          ],
          [
            `{ auditEntries(first:1, where:{occurredFrom:${JSON.stringify(bad)}}) { totalCount } }`,
            {},
          ],
        ] as const) {
          const result = await graphqlResponse(
            request,
            endpoints.gateway,
            document,
            variables,
            owner.headers,
          );
          expect(result.body?.data ?? null).toBeNull();
          expect(result.body?.errors?.length).toBeGreaterThan(0);
        }
      }
    });
    expect(page.totalCount).toBe(3);
    expect(
      await history({
        first: 10,
        where: {
          ...where,
          actions: [...where.actions!].reverse().concat(where.actions!),
          commands: ["cdnConfigurationUpdate", "cdnConfigurationUpdate"],
        } as typeof where,
      }),
    ).toEqual(page);
    expect(
      await history({ first: 10, where: { ...where, commands: ["CDNCONFIGURATIONUPDATE"] } }),
    ).toEqual(emptyPage);
  },
);

zaytraTest(
  {
    sc: ["SC-y2p8", "SC-r3d8", "SC-w8f1", "SC-v6x3", "SC-p4k7"],
    surface,
    aspect: "happy-path",
    title: "a target history has every event of the root and of its owned targets exactly once",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const history = historyReader(request, endpoints.gateway, owner.headers);
    const [target, other] = [cdnRule(), cdnRule()];
    const [first, second, unrelated] = [1, 2, 3].map(() => mediaFact(owner).subject);
    const at = (minute: number) => `2026-03-01T00:0${minute}:00.000Z`;
    const facts = await record(
      request,
      endpoints,
      mediaFact(owner, {
        aggregate: first,
        occurredAt: at(1),
        operations: [targetOperation(0, target), targetOperation(1, target)],
      }),
      mediaFact(owner, {
        aggregate: second,
        occurredAt: at(2),
        operations: [targetOperation(0, target), targetOperation(1, other)],
      }),
      mediaFact(owner, {
        aggregate: first,
        sequence: 2,
        occurredAt: at(3),
        operations: [targetOperation(0, first!)],
      }),
      mediaFact(owner, {
        aggregate: unrelated,
        occurredAt: at(4),
        operations: [targetOperation(0, other)],
      }),
    );
    const [repeated, shared, root] = facts.map(({ eventId }) => eventId);
    const timeline = async (identity: { type: string; id: string }) => {
      const page = await history({ first: 10, where: { targetId: globalId(identity) } });
      expect(page.totalCount).toBe(page.edges.length);
      return eventIds(page);
    };
    expect(await timeline(target)).toEqual([shared, repeated]);
    expect(await timeline(first!)).toEqual([root, repeated]);
    // The same internal ID with another type is another identity.
    expect(await timeline({ ...target, type: GlobalIdEntity.CdnConfiguration })).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-n8w7", "SC-u3f9", "SC-z6v2", "SC-j5h7", "SC-y3f6", "SC-x8b4"],
    surface,
    aspect: "tenant-isolation",
    title: "history, filters, counts and cursors never cross a project or an organization",
  },
  async ({ request, endpoints }) => {
    const { gateway } = endpoints;
    const owner = await session(request, endpoints);
    const sibling = await siblingProject(request, gateway, owner);
    const stranger = await session(request, endpoints);
    const shared = cdnRule();
    const foreign = cdnRule();
    const operations = [targetOperation(0, shared)];
    const [own] = await record(request, endpoints, mediaFact(owner, { operations }));
    const [siblings] = await record(request, endpoints, mediaFact(sibling, { operations }));
    await record(
      request,
      endpoints,
      mediaFact(stranger, { operations }),
      mediaFact(stranger, { operations: [targetOperation(0, foreign)] }),
    );
    const read = historyReader(request, gateway, owner.headers);
    for (const where of [
      { targetId: globalId(shared) },
      { sourceService: "media" },
      { commands: ["cdnConfigurationUpdate"] },
    ]) {
      const page = await read({ first: 10, where });
      expect(eventIds(page)).toEqual([own!.eventId]);
      expect(page.totalCount).toBe(1);
    }
    const siblingPage = await historyReader(
      request,
      gateway,
      sibling.headers,
    )({ first: 10, where: { targetId: globalId(shared) } });
    expect(eventIds(siblingPage)).toEqual([siblings!.eventId]);

    const hidden = await read({ first: 10, where: { targetId: globalId(foreign) } });
    expect(hidden).toEqual(emptyPage);
    expect(await read({ first: 10, where: { targetId: globalId(cdnRule()) } })).toEqual(hidden);
    for (const foreignId of [stranger.project.id, sibling.project.id]) {
      expect(await read({ first: 10, where: { aggregateId: foreignId } })).toEqual(emptyPage);
    }
    const { body } = await graphqlResponse(
      request,
      gateway,
      HistoryDocument,
      {
        first: 10,
        after: siblingPage.pageInfo.endCursor,
        where: { targetId: globalId(shared) },
      },
      owner.headers,
    );
    expect(body?.data ?? null).toBeNull();
    expect(body?.errors).toMatchObject([{ extensions: { code: "BAD_USER_INPUT" } }]);
  },
);

zaytraTest(
  {
    sc: ["SC-k1v7", "SC-q6h3", "SC-c9m2", "SC-g2b7"],
    surface,
    aspect: "validation",
    title: "an incompatible global ID in any identity filter fails instead of removing the filter",
  },
  async ({ request, endpoints }) => {
    const { headers, project } = await session(request, endpoints);
    const unknown = Buffer.from("gid://other/Product/1").toString("base64url");
    for (const [field, value] of [
      ["aggregateId", "not a global id"],
      ["aggregateId", unknown],
      ["targetId", "not a global id"],
      ["targetId", unknown],
      ["targetId", randomUUID()],
      ["actorId", "not a global id"],
      ["actorId", unknown],
      ["actorId", project.id],
      ["actorId", globalId({ type: GlobalIdEntity.File, id: randomUUID() })],
    ] as const) {
      const { body } = await graphqlResponse(
        request,
        endpoints.gateway,
        HistoryDocument,
        { first: 10, where: { [field]: value } },
        headers,
      );
      expect(body?.data ?? null, `${field}: ${value}`).toBeNull();
      expect(body?.errors, `${field}: ${value}`).toMatchObject([
        { extensions: { code: "BAD_USER_INPUT" }, path: ["auditEntries"] },
      ]);
    }
  },
);

zaytraTest(
  {
    sc: [
      "SC-t5r6",
      "SC-a4n8",
      "SC-v7j1",
      "SC-y1h6",
      "SC-r8q2",
      "SC-e2y9",
      "SC-m3c8",
      "SC-f9r4",
      "SC-n4a7",
      "SC-g6w9",
    ],
    surface,
    aspects: ["happy-path", "validation"],
    title:
      "the list and a target history page both ways in one stable order and refuse bad cursors",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const read = historyReader(request, endpoints.gateway, owner.headers);
    const target = cdnRule();
    const other = cdnRule();
    const total = 53;
    // Groups of five share one time, so only the event ID orders the entries inside a group.
    const facts = Array.from({ length: total }, (_, index) =>
      mediaFact(owner, {
        occurredAt: `2026-04-01T00:00:00.${123456 + Math.floor(index / 5)}Z`,
        operations: [targetOperation(0, target)],
      }),
    );
    await record(request, endpoints, ...facts);
    await record(
      request,
      endpoints,
      mediaFact(owner, {
        occurredAt: "2025-01-01T00:00:00.000Z",
        operations: [targetOperation(0, other)],
      }),
    );
    const commands = ["cdnConfigurationUpdate", "cdnConfigurationCreate"];
    const list = { sourceService: "media", commands, actions: ["CREATE", "UPDATE"] };
    const timeline = { targetId: globalId(target) };
    for (const [where, count] of [
      [list, total + 1],
      [timeline, total],
    ] as [NonNullable<HistoryQueryVariables["where"]>, number][]) {
      const complete = await read({ first: 100, where });
      expect(complete.edges).toHaveLength(count);
      expect(new Set(eventIds(complete)).size).toBe(count);
      const times = complete.edges.map(({ node }) => node.occurredAt);
      expect(times).toEqual([...times].sort().reverse());
      expect(await read({ first: 100, where })).toEqual(complete);

      const first = await read({ first: 50, where });
      expect(first).toMatchObject({
        totalCount: count,
        pageInfo: { hasNextPage: true, hasPreviousPage: false },
      });
      expect(first.edges).toEqual(complete.edges.slice(0, 50));
      const rest = await read({ first: 50, after: first.pageInfo.endCursor, where });
      expect(rest.edges).toEqual(complete.edges.slice(50));
      expect(rest).toMatchObject({
        totalCount: count,
        pageInfo: {
          hasNextPage: false,
          startCursor: complete.edges[50]!.cursor,
          endCursor: complete.edges.at(-1)!.cursor,
        },
      });
      const back = await read({ last: 7, before: rest.pageInfo.startCursor, where });
      expect(back.edges).toEqual(complete.edges.slice(43, 50));
      expect(back).toMatchObject({
        totalCount: count,
        pageInfo: {
          hasPreviousPage: true,
          startCursor: complete.edges[43]!.cursor,
          endCursor: complete.edges[49]!.cursor,
        },
      });

      const cursor = first.pageInfo.endCursor;
      const invalid: HistoryQueryVariables[] = [
        { where },
        { first: 1, last: 1, where },
        { first: 0, where },
        { first: -1, where },
        { first: 101, where },
        { last: 101, where },
        { first: 1, after: "corrupted", where },
        { before: cursor, where },
        { after: cursor, where },
        { first: 1, before: cursor, where },
        { last: 1, after: cursor, where },
        { first: 1, after: cursor, before: cursor, where },
        { first: 1, after: cursor, where: { ...where, eventType: "cdnConfigurationUpdated" } },
        { first: 1, after: cursor, where: { targetId: globalId(other) } },
      ];
      for (const variables of invalid) {
        const { body } = await graphqlResponse(
          request,
          endpoints.gateway,
          HistoryDocument,
          variables,
          owner.headers,
        );
        const input = JSON.stringify(variables);
        expect(body?.data ?? null, input).toBeNull();
        expect(body?.errors, input).toMatchObject([
          { extensions: { code: "BAD_USER_INPUT" }, path: ["auditEntries"] },
        ]);
      }
    }
    const start = await read({ first: 5, where: list as HistoryQueryVariables["where"] });
    const equivalent = {
      ...list,
      commands: [...commands].reverse().concat(commands),
      actions: ["UPDATE", "CREATE", "UPDATE"],
    } as HistoryQueryVariables["where"];
    const complete = await read({ first: 10, where: equivalent });
    expect(
      (await read({ first: 5, after: start.pageInfo.endCursor, where: equivalent })).edges,
    ).toEqual(complete.edges.slice(5, 10));
  },
);

zaytraTest(
  {
    sc: ["SC-w3n4", "SC-g4v6", "SC-l9b3", "SC-k7n2", "SC-f1a6", "SC-e8t1"],
    surface,
    aspect: "happy-path",
    title: "an entry returns the original metadata, ordered operations and the current user name",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const read = historyReader(request, endpoints.gateway, owner.headers);
    const names = { firstName: "Ada", lastName: `Auditor ${owner.suffix.slice(0, 8)}` };
    const { userUpdate } = await graphql(
      request,
      endpoints.gateway,
      ActorNameDocument,
      { profile: names },
      owner.headers,
    );
    expect(userUpdate.userErrors).toEqual([]);
    const claims = await adminContextClaims(request, endpoints, owner);
    const aggregate = { type: GlobalIdEntity.File, id: randomUUID() };
    const change = (path: string, state: "VISIBLE" | "MASKED" | "OMITTED", value?: string) => ({
      path,
      kind: "SET",
      after: { state, ...(value === undefined ? {} : { value }) },
    });
    const operation = (position: number, changes: ReturnType<typeof change>[]) => ({
      position,
      type: "fileCreateExternal",
      action: "CREATE",
      target: aggregate,
      changes,
    });
    const fact = mediaFact(owner, {
      eventType: "fileCreated",
      command: "fileCreateExternal",
      action: "CREATE",
      aggregate,
      sequence: 7,
      actor: { type: "user", id: claims.sub.slice("user:".length) },
      parentWorkflowId: `workflow-${randomUUID()}`,
      occurredAt: "2026-05-01T10:00:00.000Z",
      operations: [
        operation(4, [change("provider", "VISIBLE", "S3")]),
        operation(0, [
          change("originalName", "MASKED"),
          change("mimeType", "VISIBLE", "image/png"),
          change("sourceUrl", "OMITTED"),
        ]),
        operation(2, []),
      ],
    });
    const system = mediaFact(owner, { occurredAt: "2026-04-01T10:00:00.000Z" });
    await record(request, endpoints, fact, system);
    const page = await read({ first: 10, where: { sourceService: "media" } });
    expect(eventIds(page)).toEqual([fact.eventId, system.eventId]);
    const [full, minimal] = page.edges.map(({ node }) => node);
    const { payload } = fact;
    const reference = { type: aggregate.type, id: globalId(aggregate) };
    expect(full).toMatchObject({
      id: globalId({ type: GlobalIdEntity.AuditEntry, id: `PROJECT:${fact.eventId}` }),
      sequence: 7,
      eventType: "fileCreated",
      action: "CREATE",
      command: "fileCreateExternal",
      scope: "PROJECT",
      commandId: payload.commandId,
      groupId: payload.groupId,
      aggregate: reference,
      actor: {
        type: "USER",
        id: owner.user.id,
        user: { id: owner.user.id, ...names, avatar: null },
      },
      source: {
        service: "media",
        workflowId: fact.parentWorkflowId,
        correlationId: fact.context.correlationId,
      },
    });
    expect(Date.parse(full!.occurredAt)).toBe(Date.parse(fact.timestamp));
    expect(Date.parse(full!.recordedAt)).toBeGreaterThan(Date.parse(fact.timestamp));
    const value = (state: string, data: string | null = null) => ({ state, value: data });
    expect(
      full!.operations.map(({ position, target, changes }) => ({ position, target, changes })),
    ).toEqual([
      {
        position: 0,
        target: reference,
        changes: [
          { path: "originalName", kind: "SET", before: null, after: value("MASKED") },
          { path: "mimeType", kind: "SET", before: null, after: value("VISIBLE", "image/png") },
          { path: "sourceUrl", kind: "SET", before: null, after: value("OMITTED") },
        ],
      },
      { position: 2, target: reference, changes: [] },
      {
        position: 4,
        target: reference,
        changes: [{ path: "provider", kind: "SET", before: null, after: value("VISIBLE", "S3") }],
      },
    ]);
    expect(minimal).toMatchObject({
      eventId: system.eventId,
      sequence: 1,
      commandId: system.payload.commandId,
      groupId: "aggregate",
      actor: { type: "SYSTEM", id: null, user: null },
      operations: [],
      source: {
        service: "media",
        workflowId: null,
        correlationId: system.context.correlationId,
      },
    });
  },
);

zaytraTest(
  {
    sc: ["SC-b2d6", "SC-m7x4", "SC-r5a9", "SC-c8p1", "SC-y5h7"],
    surfaces: [surface, "Query.auditActivityLog", "Query.organizationAuditEntries"],
    aspects: ["auth-forbidden", "tenant-isolation"],
    title: "history needs a permission in the selected project and a project of the organization",
  },
  async ({ request, endpoints }) => {
    const { gateway } = endpoints;
    const { owner, invite, apply, project } = await membership(request, endpoints);
    const member = await memberSession(request, endpoints);
    const sibling = await siblingProject(request, gateway, owner);
    await invite(member.user.email, (await project()).domain, "manager");
    await apply({
      members: [
        {
          action: OrganizationMemberOperationAction.GrantAccess,
          grantAccess: {
            userId: member.user.id,
            domain: `project:${auditScope(sibling).projectId}`,
            role: "viewer",
          },
        },
      ],
    });
    const target = cdnRule();
    const operations = [targetOperation(0, target)];
    const [own] = await record(request, endpoints, mediaFact(owner, { operations }));
    await record(request, endpoints, mediaFact(sibling, { operations }));
    const authorization = member.headers.authorization;
    const allowed = { ...owner.headers, authorization };
    const denied = { ...sibling.headers, authorization };
    const where = { targetId: globalId(target) };

    const page = await historyReader(request, gateway, allowed)({ first: 10, where });
    expect(eventIds(page)).toEqual([own!.eventId]);
    expect(page.totalCount).toBe(1);

    // The denial and the missing scope must be decided while nobody can read the history.
    await withoutReading(
      endpoints.databases.business,
      [...historyTables, "audit.audit_comments"],
      async () => {
        for (const variables of [
          { first: 10 },
          { first: 10, where },
          { first: 10, after: page.pageInfo.endCursor, where },
        ]) {
          const { body } = await graphqlResponse(
            request,
            gateway,
            HistoryDocument,
            variables,
            denied,
          );
          expect(body?.data ?? null).toBeNull();
          expect(body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
        }
        const activity = await graphqlResponse(
          request,
          gateway,
          ActivityDocument,
          { entityId: sibling.project.id },
          denied,
        );
        expect(activity.body?.data ?? null).toBeNull();
        expect(activity.body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);

        const { "x-project-name": _project, ...organizationOnly } = owner.headers;
        const unselected = await graphqlResponse(
          request,
          gateway,
          HistoryDocument,
          { first: 10, where },
          organizationOnly,
        );
        expect(unselected.body?.data ?? null).toBeNull();
        expect(unselected.body?.errors?.length).toBeGreaterThan(0);

        const answers = [];
        const stranger = `missing-${randomUUID()}`;
        for (const name of [stranger, member.project.name]) {
          const { status, body } = await graphqlResponse(
            request,
            gateway,
            HistoryDocument,
            { first: 10, where },
            { ...owner.headers, "x-project-name": name },
          );
          expect(body?.data ?? null).toBeNull();
          answers.push({ status, codes: body?.errors?.map(({ extensions }) => extensions?.code) });
        }
        expect(answers[0]).toEqual({ status: 403, codes: ["ADMIN_CONTEXT_SCOPE_INVALID"] });
        expect(answers[1]).toEqual(answers[0]);
      },
    );

    const { "x-project-name": _selected, ...organizationOnly } = owner.headers;
    // Membership events reach the organization history asynchronously.
    await expect
      .poll(
        async () => {
          const { organizationAuditEntries } = await graphql(
            request,
            gateway,
            OrganizationHistoryDocument,
            { first: 100, details: true },
            organizationOnly,
          );
          for (const { node } of organizationAuditEntries.edges) {
            expect(node.scope).toBe("ORGANIZATION");
          }
          return organizationAuditEntries.edges.length;
        },
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);

    const { projectDelete } = await graphql(
      request,
      gateway,
      ProjectDeleteDocument,
      { projectId: sibling.project.id, commandKey: randomUUID() },
      sibling.headers,
    );
    expect(projectDelete.userErrors).toEqual([]);
    const deleted = await graphqlResponse(
      request,
      gateway,
      HistoryDocument,
      { first: 10, where },
      sibling.headers,
    );
    expect(deleted.status).toBe(403);
    expect(deleted.body?.data ?? null).toBeNull();
    // The project was their own, so the answer may name its state.
    expect(deleted.body?.errors).toMatchObject([{ extensions: { code: "TENANT_SUSPENDED" } }]);
  },
);

zaytraTest(
  {
    sc: ["SC-f4m8", "SC-q9u3"],
    surface,
    aspects: ["auth-unauthenticated", "tenant-isolation"],
    title: "a missing, corrupted, expired or inconsistent Admin context never reaches the history",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const stranger = await session(request, endpoints);
    await record(request, endpoints, mediaFact(owner));
    const claims = await adminContextClaims(request, endpoints, owner);
    const read = async (context?: string) => {
      const document =
        '{ auditEntries(first: 10, where: { sourceService: "media" }) { totalCount edges { node { eventId } } } }';
      const response = await request.post(auditSubgraph, {
        headers: context === undefined ? {} : { "x-zaytra-admin-context": context },
        data: { query: document },
      });
      const body = await response.json();
      recordGraphqlExecution({ document, httpStatus: response.status(), body });
      return { status: response.status(), body };
    };
    const valid = signAdminContext(claims);
    expect((await read(valid)).body.data.auditEntries.totalCount).toBe(1);

    const [header, payload, signature] = valid.split(".");
    const strangerScope = auditScope(stranger);
    const foreignPayload = Buffer.from(
      JSON.stringify({ ...claims, organizationId: strangerScope.organizationId }),
    ).toString("base64url");
    const invalid = {
      missing: undefined,
      corrupted: "corrupted",
      "changed after signing": [header, foreignPayload, signature].join("."),
      "without signature": `${header}.${payload}.`,
      expired: signAdminContext({ ...claims, iat: claims.iat - 120, exp: claims.iat - 60 }),
      "project of another organization": signAdminContext({
        ...claims,
        project: { ...claims.project, organizationId: strangerScope.organizationId },
      }),
      "another subject": signAdminContext({
        ...claims,
        user: { ...claims.user, id: randomUUID() },
      }),
    };
    await withoutReading(endpoints.databases.business, historyTables, async () => {
      for (const [reason, context] of Object.entries(invalid)) {
        const { status, body } = await read(context);
        expect(status, reason).toBe(401);
        expect(body, reason).toMatchObject({
          data: null,
          errors: [{ extensions: { code: "UNAUTHENTICATED" } }],
        });
      }
    });
  },
);

zaytraTest(
  {
    sc: "SC-d3y7",
    surface,
    aspect: "tenant-isolation",
    title: "an entry read in one project stays unavailable by the same ID in another project",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const sibling = await siblingProject(request, endpoints.gateway, owner);
    const [fact] = await record(request, endpoints, mediaFact(owner));
    // Verify the same isolation through the public history and the federation entity lookup.
    const filter = { first: 10, where: { sourceService: "media" } };
    const history = (tenant: typeof sibling) =>
      historyReader(request, endpoints.gateway, tenant.headers)(filter);
    expect(eventIds(await history(owner))).toEqual([fact!.eventId]);
    expect(eventIds(await history(sibling))).toEqual([]);
    const id = globalId({ type: GlobalIdEntity.AuditEntry, id: `PROJECT:${fact!.eventId}` });
    const read = async (tenant: typeof sibling) => {
      const context = signAdminContext(await adminContextClaims(request, endpoints, tenant));
      const response = await request.post(auditSubgraph, {
        headers: { "x-zaytra-admin-context": context },
        data: {
          query:
            "query ($items: [_Any!]!) { _entities(representations: $items) { ... on AuditEntry { id eventId } } }",
          variables: { items: [{ __typename: "AuditEntry", id }] },
        },
      });
      return (await response.json()).data?._entities?.[0] ?? null;
    };
    const entry = { id, eventId: fact!.eventId };
    expect(await read(owner)).toEqual(entry);
    expect(await read(sibling)).toBeNull();
    // The negative answer of the other project must not hide the entry either.
    expect(await read(owner)).toEqual(entry);
  },
);

zaytraTest(
  {
    sc: ["SC-r1n9", "SC-u6g2"],
    surface,
    aspect: "happy-path",
    title: "a skipped field reads no history and a repeated query changes nothing",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const database = endpoints.databases.business;
    const { projectId } = auditScope(owner);
    const read = historyReader(request, endpoints.gateway, owner.headers);
    await expect
      .poll(async () => (await read({ first: 10 })).totalCount, { timeout: 20_000 })
      .toBe(1);
    const [fact] = await record(
      request,
      endpoints,
      mediaFact(owner, { operations: [targetOperation(0, cdnRule())] }),
    );
    const state = async () => ({
      ...(await storedFact(database, fact!.eventId)),
      entries: await query(
        database,
        "SELECT * FROM audit.audit_entries WHERE project_id=$1 ORDER BY event_id",
        [projectId],
      ),
      published: await query(
        database,
        "SELECT event_id FROM public.domain_events WHERE subject_id=$1 ORDER BY event_id",
        [projectId],
      ),
    });
    const before = await state();
    expect(before.entries).toHaveLength(2);
    await withoutReading(database, historyTables, async () => {
      const { status, body } = await graphqlResponse(
        request,
        endpoints.gateway,
        `query ($read: Boolean!) {
          __typename
          auditEntries(first: 10) @include(if: $read) { totalCount edges { node { id } } }
        }`,
        { read: false },
        owner.headers,
      );
      expect(status).toBe(200);
      expect(body?.errors).toBeUndefined();
      expect(body?.data).toEqual({ __typename: "Query" });
    });
    const first = await read({ first: 10 });
    expect(await read({ first: 10 })).toEqual(first);
    expect(first.totalCount).toBe(2);
    expect(await state()).toEqual(before);
  },
);
