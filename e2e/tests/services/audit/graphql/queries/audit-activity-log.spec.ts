import { randomUUID } from "node:crypto";
import {
  ActivityPageDocument,
  type ActivityPageQueryVariables,
} from "../../../../../codegen/graphql.js";
import {
  auditScope,
  cdnRule,
  globalId,
  mediaFact,
  record,
  siblingProject,
  targetOperation,
} from "../../../../../fixtures/audit.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

const surface = "Query.auditActivityLog";
type Page = Omit<ActivityPageQueryVariables, "entityId">;

/** Stores a comment with a chosen time, which the API does not accept from a caller. */
async function comment(
  database: string,
  owner: Parameters<typeof auditScope>[0],
  entity: { type: string; id: string },
  createdAt: string,
) {
  const { organizationId, projectId } = auditScope(owner);
  const [row] = await query(
    database,
    `INSERT INTO audit.audit_comments
     (organization_id, project_id, entity_type, entity_id, author_user_id, message,
      client_mutation_id, created_at)
     VALUES ($1, $2, $3, $4, $5, 'Comment', $6, $7) RETURNING id`,
    [organizationId, projectId, entity.type, entity.id, randomUUID(), randomUUID(), createdAt],
  );
  return row.id as string;
}

zaytraTest(
  {
    sc: ["SC-d5a9", "SC-l3b8"],
    surface,
    aspects: ["happy-path", "validation"],
    title: "a log of events and comments pages in one stable order and refuses a foreign cursor",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const database = endpoints.databases.business;
    const [entity, other] = [cdnRule(), cdnRule()];
    const operations = [targetOperation(0, entity)];
    const at = (minute: number) => `2026-06-01T00:0${minute}:00.000Z`;
    // The application time orders a stamped entry, even when its publication was much later.
    const facts = [1, 2, 2, 4].map((minute) =>
      mediaFact(owner, {
        operations,
        appliedAt: at(minute),
        occurredAt: "2026-06-02T00:00:00.000Z",
      }),
    );
    await record(request, endpoints, ...facts);
    for (const minute of [2, 2, 3]) {
      await comment(database, owner, entity, at(minute));
    }
    await comment(database, owner, other, at(3));
    const read = async (page: Page, entityId = globalId(entity)) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          ActivityPageDocument,
          { entityId, ...page },
          owner.headers,
        )
      ).auditActivityLog;

    const complete = await read({ first: 100 });
    expect(complete.totalCount).toBe(7);
    expect(new Set(complete.edges.map(({ node }) => node.id)).size).toBe(7);
    const kinds = complete.edges.map(({ node }) => node.__typename);
    expect([kinds[0], kinds[1], kinds[6]]).toEqual(["AuditEntry", "AuditComment", "AuditEntry"]);
    expect(complete.edges[0]!.node).toMatchObject({ eventId: facts[3]!.eventId });
    expect(complete.edges[6]!.node).toMatchObject({ eventId: facts[0]!.eventId });

    const forward = [];
    for (let after: string | null | undefined, more = true; more;) {
      const page: Awaited<ReturnType<typeof read>> = await read({ first: 2, after });
      expect(page.totalCount).toBe(7);
      forward.push(...page.edges);
      ({ endCursor: after, hasNextPage: more } = page.pageInfo);
    }
    expect(forward).toEqual(complete.edges);
    const cursor = complete.edges[5]!.cursor;
    expect((await read({ last: 3, before: cursor })).edges).toEqual(complete.edges.slice(2, 5));

    for (const variables of [
      { entityId: globalId(other), first: 2, after: cursor },
      { entityId: globalId(entity), first: 101 },
      { entityId: globalId(entity), first: 0 },
      { entityId: globalId(entity) },
      { entityId: globalId(entity), first: 1, last: 1 },
      { entityId: "corrupted", first: 1 },
    ]) {
      const { body } = await graphqlResponse(
        request,
        endpoints.gateway,
        ActivityPageDocument,
        variables,
        owner.headers,
      );
      const input = JSON.stringify(variables);
      expect(body?.data ?? null, input).toBeNull();
      expect(body?.errors, input).toMatchObject([
        { extensions: { code: "BAD_USER_INPUT" }, path: ["auditActivityLog"] },
      ]);
    }
  },
);

zaytraTest(
  {
    sc: "SC-y2p6",
    surface,
    aspect: "tenant-isolation",
    title: "events and comments of the same identity in another project stay out of the log",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const sibling = await siblingProject(request, endpoints.gateway, owner);
    const stranger = await session(request, endpoints);
    const entity = cdnRule();
    const operations = [targetOperation(0, entity)];
    const expected = new Map<string, string[]>();
    for (const tenant of [owner, sibling, stranger]) {
      const [fact] = await record(request, endpoints, mediaFact(tenant, { operations }));
      await comment(endpoints.databases.business, tenant, entity, "2026-06-01T00:00:00.000Z");
      expected.set(tenant.project.id, [fact!.eventId]);
    }
    const seen = new Set<string>();
    for (const tenant of [owner, sibling, stranger]) {
      const { auditActivityLog: log } = await graphql(
        request,
        endpoints.gateway,
        ActivityPageDocument,
        { entityId: globalId(entity), first: 10 },
        tenant.headers,
      );
      expect(log.totalCount).toBe(2);
      expect(
        log.edges.flatMap(({ node }) => (node.__typename === "AuditEntry" ? [node.eventId] : [])),
      ).toEqual(expected.get(tenant.project.id));
      for (const { node } of log.edges) {
        expect(seen.has(node.id)).toBe(false);
        seen.add(node.id);
      }
    }
  },
);
