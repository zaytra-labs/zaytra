import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { SmtpConnectionRepository } from "./connections/SmtpConnectionRepository.js";
import { assertSmtpAdminAccess } from "./api/graphql-admin/resolvers/context.js";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const scope = { organizationId: id(1), projectId: id(2), installationId: id(3) };

test("SC-gq52 SMTP read and write policies use the verified installation", () => {
  const context = {
    adminContext: {
      user: { id: "actor" },
      organizationId: scope.organizationId,
      project: { id: scope.projectId, organizationId: scope.organizationId },
      permissions: [
        {
          domain: "project:" + scope.projectId,
          resource: "project.apps",
          action: "read",
        },
      ],
    },
    app: { ...scope, appCode: "zaytra-smtp" },
  };
  const check = (c: unknown, action: "read" | "write") =>
    assertSmtpAdminAccess(c as Parameters<typeof assertSmtpAdminAccess>[0], action);
  assert.doesNotThrow(() => check(context, "read"));
  assert.throws(() => check(context, "write"), /Access denied/);
  for (const key of ["projectId", "organizationId", "installationId", "appCode"]) {
    assert.throws(() => check({ ...context, app: { ...context.app, [key]: "" } }, "read"));
  }
});

test("SMTP pages isolate project and installation even with equal creation times", async () => {
  const client = new PGlite();
  try {
    const db = drizzle(client);
    const repo = new SmtpConnectionRepository(db as never, { getConnection: () => db } as never);
    await client.exec(`CREATE SCHEMA app_zaytra_smtp;
     CREATE TABLE app_zaytra_smtp.smtp_connections(
       id uuid PRIMARY KEY, organization_id uuid, project_id uuid, installation_id uuid, created_at timestamptz);
     INSERT INTO app_zaytra_smtp.smtp_connections VALUES
       ('${id(11)}','${id(1)}','${id(2)}','${id(3)}','2026-02-01'),
       ('${id(12)}','${id(1)}','${id(2)}','${id(3)}','2026-02-01'),
       ('${id(13)}','${id(1)}','${id(2)}','${id(4)}','2026-02-01');`);
    const start = await repo.getConnection(scope, { first: 1 });
    assert.equal(start.totalCount, 2);
    assert.equal(start.edges[0]?.nodeId, id(11));
    const after = start.pageInfo.endCursor;
    const next = await repo.getConnection(scope, { first: 1, after });
    assert.equal(next.edges[0]?.nodeId, id(12));
    const back = await repo.getConnection(scope, { last: 1, before: next.pageInfo.startCursor });
    assert.deepEqual(back.edges, start.edges);
    const end = await repo.getConnection(scope, { first: 1, after: next.pageInfo.endCursor });
    assert.equal(end.totalCount, 2);
    assert.deepEqual(end.edges, []);
    assert.equal(end.pageInfo.startCursor, null);
    assert.equal(end.pageInfo.endCursor, null);
    for (const key of Object.keys(scope)) {
      await assert.rejects(repo.getConnection({ ...scope, [key]: id(4) }, { first: 1, after }));
    }
    for (const input of [
      {},
      { first: 101 },
      { first: 0 },
      { last: 1, after },
      { last: 1, first: 1 },
    ]) {
      await assert.rejects(repo.getConnection(scope, input));
    }
  } finally {
    await client.close();
  }
});
