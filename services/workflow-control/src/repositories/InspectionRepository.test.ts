import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { InspectionRepository, runFilter } from "./InspectionRepository.js";

test("SC-tm18 SC-wi12 SC-wi14 reads only retained runs of the deployment, with tie-safe opaque cursors", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`CREATE SCHEMA history;
      CREATE TABLE history.workflow_status (
        workflow_uuid text PRIMARY KEY, created_at bigint DEFAULT 1733000000000,
        updated_at bigint DEFAULT 1733000000010, application_name text DEFAULT 'engine',
        attributes jsonb DEFAULT '{"zaytraInstanceId":"test","zaytraOperation":"iam.projectDelete"}',
        status text DEFAULT 'SUCCESS', recovery_attempts int DEFAULT 1, queue_name text,
        inputs text, output text, error text
      );
      CREATE TABLE history.workflow_input (workflow_uuid text PRIMARY KEY, inputs text);
      CREATE TABLE history.workflow_output (workflow_uuid text PRIMARY KEY, output text, error text);
      INSERT INTO history.workflow_status(workflow_uuid) VALUES ('sensitive-a'), ('sensitive-b');
      INSERT INTO history.workflow_input VALUES
        ('sensitive-a','[{"phase":"claim","caller":"sensitive"}]'),
        ('sensitive-b',repeat('x',65537));
      INSERT INTO history.workflow_output VALUES
        ('sensitive-a','{"active":true}',NULL), ('sensitive-b',NULL,'sensitive-error');
      INSERT INTO history.workflow_status(workflow_uuid,application_name) VALUES ('old','retired');
      INSERT INTO history.workflow_status(workflow_uuid,attributes) VALUES
        ('foreign','{"zaytraInstanceId":"other","zaytraOperation":"iam.projectDelete"}'),
        ('unscoped','{}');`);
    const repository = new InspectionRepository(drizzle(pg) as never, {
      instance: "test",
      schema: "history",
      applications: ["engine"],
    });
    const first = await repository.runs({ limit: 1 });
    assert.ok(first.nextCursor);
    const second = await repository.runs({ cursor: first.nextCursor, limit: 1 });
    assert.equal(second.nextCursor, null);
    assert.notEqual(first.items[0]!.id, second.items[0]!.id);
    const all = await repository.runs({
      limit: 10,
      status: "SUCCESS",
      operation: "iam.projectDelete",
    });
    assert.deepEqual(all.items, [...first.items, ...second.items]);
    assert.ok(!JSON.stringify(all).includes("sensitive"));
    const values = await Promise.all(all.items.map((run) => repository.redactedPayload(run.id)));
    assert.ok(!JSON.stringify(values).includes("sensitive"));
    assert.equal(values.find((p) => p?.failed)?.input, null);
    assert.equal(JSON.parse(values.find((p) => !p?.failed)!.input!).phase, "claim");
    await pg.exec(`SET TIME ZONE 'Europe/Kyiv';
      INSERT INTO history.workflow_status (workflow_uuid, created_at, updated_at)
      VALUES ('before-epoch', -1, 0), ('ancient', -62135596800000, 253402300799999);`);
    const before = await repository.runs({ cursor: second.items[0]!.id, limit: 1 });
    assert.equal(before.items[0]!.startedAt, "1969-12-31T23:59:59.999000Z");
    assert.equal(before.items[0]!.updatedAt, "1970-01-01T00:00:00.000000Z");
    const ancient = await repository.runs(runFilter.parse({ cursor: before.nextCursor }));
    assert.equal(ancient.items[0]!.startedAt, "0001-01-01T00:00:00.000000Z");
    assert.equal(ancient.items[0]!.updatedAt, "9999-12-31T23:59:59.999000Z");
    const located = await repository.runs(runFilter.parse({ id: before.items[0]!.id }));
    assert.deepEqual(located.items, before.items);
    await pg.exec("DELETE FROM history.workflow_status");
    assert.equal(await repository.redactedPayload(first.items[0]!.id), null);
    assert.equal((await repository.runs({ id: first.items[0]!.id, limit: 1 })).items.length, 0);
  } finally {
    await pg.close();
  }
});
