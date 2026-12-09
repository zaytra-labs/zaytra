import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { ControlRepository } from "./ControlRepository.js";
import { ExecutorRepository } from "./ExecutorRepository.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("recovery reads exclude capabilities and wait for a healthy compatible recipient", async (t) => {
  const client = new PGlite();
  const selects: string[] = [];
  const db = drizzle(client, {
    logger: { logQuery: (query) => selects.push(query) },
  });
  let inTransaction = false;
  const tx = {
    getConnection: () => db,
    isInTransaction: () => inTransaction,
    run: async <T>(work: () => Promise<T>): Promise<T> => {
      await client.exec("BEGIN");
      inTransaction = true;
      try {
        const result = await work();
        await client.exec("COMMIT");
        return result;
      } catch (error) {
        await client.exec("ROLLBACK");
        throw error;
      } finally {
        inTransaction = false;
      }
    },
  } as never;
  const executors = new ExecutorRepository(tx);
  const control = new ControlRepository(tx);
  try {
    await client.exec(`
      CREATE SCHEMA workflow_control;
      CREATE TABLE workflow_control.application (
        id uuid PRIMARY KEY, enabled boolean NOT NULL DEFAULT true,
        executor_timeout_seconds int NOT NULL DEFAULT 60,
        name text DEFAULT 'application', environment text DEFAULT 'test',
        database_ref text DEFAULT 'workflows', system_schema text DEFAULT 'dbos',
        created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
      );
      CREATE TABLE workflow_control.control_node (id uuid PRIMARY KEY, expires_at timestamptz);
      CREATE TABLE workflow_control.executor (
        application_id uuid, id uuid PRIMARY KEY, executor_id text, application_version text,
        runtime text DEFAULT 'worker', instance text DEFAULT 'instance', state text,
        capabilities jsonb DEFAULT '{}', registered_at timestamptz DEFAULT now(),
        last_heartbeat_at timestamptz DEFAULT now(), disconnected_at timestamptz,
        retired_at timestamptz, owner_node_id uuid
      );
    `);
    await client.query(`INSERT INTO workflow_control.application(id) VALUES ($1),($2)`, [
      id(1),
      id(2),
    ]);
    await client.query(
      `INSERT INTO workflow_control.control_node VALUES ($1,now()+interval '1 hour')`,
      [id(10)],
    );
    await client.query(
      `INSERT INTO workflow_control.executor
        (application_id,id,executor_id,application_version,state,capabilities,disconnected_at)
       VALUES ($1,$2,'dead','v1','DEAD',$3,now()-interval '1 day')`,
      [id(1), id(100), JSON.stringify({ definitions: "x".repeat(100_000) })],
    );

    await t.test(
      "recovery and heartbeat read scalar fields without a large JSON document",
      async () => {
        selects.length = 0;
        assert.deepEqual(await executors.findLifecycleTarget(id(1), id(100)), {
          id: id(100),
          executorId: "dead",
          applicationVersion: "v1",
          state: "DEAD",
        });
        assert.deepEqual(await executors.findCurrent(id(1), "dead"), {
          id: id(100),
          executorId: "dead",
          applicationVersion: "v1",
          state: "DEAD",
        });
        assert.equal(
          selects.some((query) => query.includes("capabilities")),
          false,
        );
        assert.equal(await executors.findLifecycleTarget(id(2), id(100)), null);
      },
    );

    await t.test(
      "an unavailable version is excluded, then becomes eligible on connection",
      async () => {
        assert.deepEqual(await control.deadCandidates(), []);
        await client.query(
          `INSERT INTO workflow_control.executor
          (application_id,id,executor_id,application_version,state,owner_node_id)
         VALUES ($1,$2,'healthy','v1','CONNECTED',$3)`,
          [id(1), id(101), id(10)],
        );
        assert.deepEqual(await control.deadCandidates(), [{ application_id: id(1), id: id(100) }]);
      },
    );

    await t.test(
      "SC-r9k2: heartbeat and lifecycle updates do not read, return or rewrite capabilities",
      async () => {
        const capabilities = { definitions: "x".repeat(100_000) };
        await client.query(`UPDATE workflow_control.executor SET capabilities=$1 WHERE id=$2`, [
          JSON.stringify(capabilities),
          id(101),
        ]);
        selects.length = 0;
        const disconnected = await executors.setState(id(1), id(101), "DISCONNECTED");
        assert.deepEqual(disconnected, {
          id: id(101),
          executorId: "healthy",
          applicationVersion: "v1",
          state: "DISCONNECTED",
        });
        assert.deepEqual(await executors.heartbeat(id(1), id(101)), {
          ...disconnected,
          state: "CONNECTED",
        });
        assert.equal(
          selects.some((query) => query.includes("capabilities")),
          false,
        );
        const stored = await client.query<{ capabilities: typeof capabilities }>(
          `SELECT capabilities FROM workflow_control.executor WHERE id=$1`,
          [id(101)],
        );
        assert.deepEqual(stored.rows[0].capabilities, capabilities);
      },
    );

    await t.test(
      "another application, version or expired connection cannot receive recovery",
      async () => {
        for (const change of [
          `application_id='${id(2)}'`,
          "application_version='v2'",
          "last_heartbeat_at=now()-interval '2 minutes'",
          "state='DEAD'",
          "retired_at=now()",
        ]) {
          await client.query(`UPDATE workflow_control.executor SET ${change} WHERE id=$1`, [
            id(101),
          ]);
          assert.deepEqual(await control.deadCandidates(), [], change);
          await client.query(
            `UPDATE workflow_control.executor SET application_id=$1,application_version='v1',
            last_heartbeat_at=now(),state='CONNECTED',retired_at=NULL WHERE id=$2`,
            [id(1), id(101)],
          );
        }
        await client.exec(
          `UPDATE workflow_control.control_node SET expires_at=now()-interval '1 second'`,
        );
        assert.deepEqual(await control.deadCandidates(), []);
        await client.exec(
          `UPDATE workflow_control.control_node SET expires_at=now()+interval '1 hour'`,
        );
        await client.query(`UPDATE workflow_control.application SET enabled=false WHERE id=$1`, [
          id(1),
        ]);
        assert.deepEqual(await control.deadCandidates(), []);
        await client.query(`UPDATE workflow_control.application SET enabled=true WHERE id=$1`, [
          id(1),
        ]);
      },
    );

    await t.test("unavailable old versions do not exhaust the candidate page", async () => {
      await client.query(
        `INSERT INTO workflow_control.executor
          (application_id,id,executor_id,application_version,state,disconnected_at)
         SELECT $1,gen_random_uuid(),'old-'||n,'unavailable','DEAD',now()-interval '2 days'
         FROM generate_series(1,201) n`,
        [id(1)],
      );
      assert.deepEqual(await control.deadCandidates(), [{ application_id: id(1), id: id(100) }]);
    });
  } finally {
    await client.close();
  }
});
