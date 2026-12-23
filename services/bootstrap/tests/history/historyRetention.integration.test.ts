import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, escapeIdentifier } from "pg";
import { createRequire } from "node:module";
import { prepareHistoryRetention } from "../../src/history/historyRetention.js";
import { retentionConfig } from "./retentionConfig.js";
import type { HistoryRetentionOptions } from "../../../../packages/dbos/sdk/src/history_retention.js";
const require = createRequire(import.meta.url);
const {
  retainWorkflowHistory,
  collectHistoryStatusBatch,
  historyMutationLockKey,
  historyRetentionLockKey,
} =
  require("../../../../packages/dbos/sdk/dist/src/history_retention.js") as typeof import("../../../../packages/dbos/sdk/src/history_retention.js");
const { migrationTracks } =
  require("../../../../packages/dbos/sdk/dist/src/sysdb_migrations/internal/migrations.js") as typeof import("../../../../packages/dbos/sdk/src/sysdb_migrations/internal/migrations.js");
const { runSysMigrationTracksPg } =
  require("../../../../packages/dbos/sdk/dist/src/sysdb_migrations/migration_runner.js") as typeof import("../../../../packages/dbos/sdk/src/sysdb_migrations/migration_runner.js");

const { SystemDatabase } =
  require("../../../../packages/dbos/sdk/dist/src/system_database.js") as typeof import("../../../../packages/dbos/sdk/src/system_database.js");
const { DBOSJSON } =
  require("../../../../packages/dbos/sdk/dist/src/serialization.js") as typeof import("../../../../packages/dbos/sdk/src/serialization.js");
const { GlobalLogger } =
  require("../../../../packages/dbos/sdk/dist/src/telemetry/logs.js") as typeof import("../../../../packages/dbos/sdk/src/telemetry/logs.js");

// Isolated databases on local PostgreSQL only. Never run this against stage.
test(
  "retention PostgreSQL: dependencies, batches, orphans and concurrency",
  {
    skip: !process.env.HISTORY_GC_TEST_ADMIN_URL,
  },
  async (t) => {
    const url = new URL(process.env.HISTORY_GC_TEST_ADMIN_URL!);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    const admin = new Pool({ connectionString: url.toString(), max: 1 });
    const systemName = `gc_system_${randomUUID().replaceAll("-", "")}`;
    const businessName = `gc_business_${randomUUID().replaceAll("-", "")}`;
    const dbUrl = (name: string) => {
      const copy = new URL(url);
      copy.pathname = `/${name}`;
      return copy.toString();
    };
    const system = new Pool({ connectionString: dbUrl(systemName), max: 1 });
    const business = new Pool({ connectionString: dbUrl(businessName), max: 1 });
    const competitor = new Pool({ connectionString: dbUrl(systemName), max: 2 });
    const now = Date.now();
    const cutoff = now - 3_600_000;
    const old = now - 3 * 3_600_000;
    const settings: HistoryRetentionOptions = {
      transactionPool: business,
      orphanCutoffEpochMs: cutoff,
      batchSize: 3,
      budgetMs: 10_000,
      policies: [
        { applicationName: "short", cutoffEpochMs: cutoff },
        { applicationName: "long", cutoffEpochMs: now - 30 * 86_400_000 },
        { applicationName: "disabled", cutoffEpochMs: null },
      ],
    };
    const status = async (
      id: string,
      state = "SUCCESS",
      completed: number | null = old,
      app = "short",
      parent: string | null = null,
    ) => {
      await system.query(
        `INSERT INTO dbos.workflow_status(workflow_uuid,status,name,application_name,created_at,updated_at,completed_at,parent_workflow_id)
      VALUES ($1,$2,'test',$3,$4,$4,$5,$6)`,
        [id, state, app, old, completed, parent],
      );
    };
    const payload = async (id: string, count = 1) => {
      await system.query(
        `INSERT INTO dbos.workflow_input(workflow_uuid,inputs,retention_timestamp) VALUES ($1,'[]',$2)`,
        [id, old],
      );
      await system.query(
        `INSERT INTO dbos.workflow_output(workflow_uuid,output,retention_timestamp) VALUES ($1,'{}',$2)`,
        [id, old],
      );
      await system.query(
        `INSERT INTO dbos.operation_outputs(workflow_uuid,function_id,function_name,output,retention_timestamp)
      SELECT $1,n,'DBOS.recv/sleep','{}',$2 FROM generate_series(0,$3::int-1) n`,
        [id, old, count],
      );
      await business.query(
        `INSERT INTO dbos.transaction_completion(workflow_id,function_num,output,created_at)
      SELECT $1,n,'{}',$2 FROM generate_series(0,$3::int-1) n`,
        [id, old, count],
      );
    };
    const exists = async (id: string) =>
      (await system.query("SELECT 1 FROM dbos.workflow_status WHERE workflow_uuid=$1", [id]))
        .rowCount === 1;
    const fullPass = async () => {
      for (let i = 0; i < 100; i++) {
        const result = await retainWorkflowHistory(system, "dbos", settings);
        assert.equal(result.busy, false);
        const cursor = (await system.query("SELECT cursor FROM dbos.history_gc_state")).rows[0]
          .cursor;
        if (cursor.phase === "status" && cursor.key === "") {
          return;
        }
      }
      assert.fail("retention did not finish a pass");
    };
    try {
      await admin.query(`CREATE DATABASE ${escapeIdentifier(systemName)}`);
      await admin.query(`CREATE DATABASE ${escapeIdentifier(businessName)}`);
      const migrationClient = await system.connect();
      try {
        await runSysMigrationTracksPg(migrationClient, migrationTracks(), "dbos", {
          onWarn: () => {},
        });
      } finally {
        migrationClient.release();
      }
      await business.query(`CREATE SCHEMA dbos; CREATE TABLE dbos.transaction_completion(
      workflow_id text, function_num int, output text, error text, created_at bigint,
      PRIMARY KEY(workflow_id,function_num))`);

      await t.test(
        "SC-gcp1/SC-gcp2: TTL by completion and application; a live parent protects the child chain",
        async () => {
          await status("live", "PENDING", null);
          await status("child", "SUCCESS", old, "short", "live");
          await status("grandchild", "SUCCESS", old, "short", "child");
          await status("fresh-completion", "SUCCESS", now);
          await status("boundary", "SUCCESS", cutoff);
          await status("long", "SUCCESS", old, "long");
          await status("disabled", "SUCCESS", old, "disabled");
          await status("unregistered", "SUCCESS", old, "unknown");
          await status("null-completion", "SUCCESS", null);
          await status("expired");
          await status("cancelled", "CANCELLED");
          await status("error", "ERROR");
          await status("retries", "MAX_RECOVERY_ATTEMPTS_EXCEEDED");
          for (const id of [
            "live",
            "child",
            "grandchild",
            "expired",
            "cancelled",
            "error",
            "retries",
            "orphan",
          ]) {
            await payload(id, id === "expired" ? 101 : 1);
          }
          await payload("orphan-bridge");
          await payload("orphan-leaf");
          await system.query(
            `INSERT INTO dbos.operation_outputs(workflow_uuid,function_id,child_workflow_id,retention_timestamp)
            VALUES ('live',9,'orphan-bridge',$1)`,
            [old],
          );
          await system.query(
            "UPDATE dbos.operation_outputs SET child_workflow_id='orphan-leaf' WHERE workflow_uuid='orphan-bridge'",
          );
          await system.query(
            "INSERT INTO dbos.notifications(destination_uuid,topic,message) VALUES ('live','wake','null')",
          );
          await system.query(
            "INSERT INTO dbos.workflow_events(workflow_uuid,key,value) VALUES ('live','event','null')",
          );
          await fullPass();
          for (const id of [
            "live",
            "child",
            "grandchild",
            "fresh-completion",
            "boundary",
            "long",
            "disabled",
            "unregistered",
            "null-completion",
          ]) {
            assert.equal(await exists(id), true, id);
          }
          for (const id of ["expired", "cancelled", "error", "retries", "orphan"]) {
            assert.equal(await exists(id), false, id);
            for (const table of [
              "workflow_input",
              "workflow_output",
              "operation_outputs",
              "history_gc_pending",
            ]) {
              assert.equal(
                (await system.query(`SELECT 1 FROM dbos.${table} WHERE workflow_uuid=$1`, [id]))
                  .rowCount,
                0,
                table,
              );
            }
            assert.equal(
              (
                await business.query(
                  "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id=$1",
                  [id],
                )
              ).rowCount,
              0,
            );
          }
          assert.equal(
            (
              await business.query(
                "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id='grandchild'",
              )
            ).rowCount,
            1,
          );
        },
      );

      await t.test(
        "SC-gcp2: an orphan chain keeps payloads and transactions referenced by a live owner",
        async () => {
          for (const id of ["orphan-bridge", "orphan-leaf"]) {
            assert.equal(
              (
                await business.query(
                  "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id=$1",
                  [id],
                )
              ).rowCount,
              1,
            );
            assert.equal(
              (
                await system.query("SELECT 1 FROM dbos.workflow_output WHERE workflow_uuid=$1", [
                  id,
                ])
              ).rowCount,
              1,
            );
          }
          assert.equal(
            (await system.query("SELECT 1 FROM dbos.notifications WHERE destination_uuid='live'"))
              .rowCount,
            1,
          );
          assert.equal(
            (await system.query("SELECT 1 FROM dbos.workflow_events WHERE workflow_uuid='live'"))
              .rowCount,
            1,
          );
        },
      );

      await t.test(
        "SC-gcp3: fork copies the child reference; recv/sleep and recovery keep checkpoints",
        async () => {
          await status("fork-source");
          await status("fork-child", "SUCCESS", old, "short", "fork-source");
          await status("live-fork", "ENQUEUED", null);
          await payload("fork-child");
          await system.query(
            `INSERT INTO dbos.operation_outputs(workflow_uuid,function_id,function_name,child_workflow_id,retention_timestamp)
        VALUES ('live-fork',0,'DBOS.getResult','fork-child',$1)`,
            [old],
          );
          await fullPass();
          assert.equal(await exists("fork-source"), false);
          assert.equal(await exists("fork-child"), true);
          assert.equal(await exists("live-fork"), true);
          await system.query(
            "UPDATE dbos.workflow_status SET status='SUCCESS',completed_at=$1 WHERE workflow_uuid IN ('live','live-fork')",
            [old],
          );
          for (let pass = 0; pass < 3; pass++) {
            await fullPass();
          }
          for (const id of ["child", "grandchild", "fork-child", "live-fork"]) {
            assert.equal(await exists(id), false, id);
          }
        },
      );

      await t.test(
        "SC-gcp4: equal completed_at values do not widen the batch and the cursor survives a restart",
        async () => {
          for (let i = 0; i < 9; i++) {
            await status(`tie-${i}`);
          }
          const client = await system.connect();
          try {
            await client.query("BEGIN");
            await client.query("SELECT pg_advisory_xact_lock($1)", [
              historyMutationLockKey("dbos"),
            ]);
            const batch = await collectHistoryStatusBatch(client, "dbos", settings, {
              key: "",
              number: -1,
            });
            assert.ok(batch.deleted <= 3);
            await client.query("COMMIT");
          } finally {
            client.release();
          }
          // An extremely short budget must still commit one bounded page, then resume from it.
          const first = await retainWorkflowHistory(system, "dbos", { ...settings, budgetMs: 1 });
          assert.ok(first.pages >= 1);
          const saved = (await system.query("SELECT cursor FROM dbos.history_gc_state")).rows[0]
            .cursor;
          assert.ok(saved.key || saved.phase !== "status");
          await fullPass();
          assert.equal(
            (
              await system.query(
                "SELECT 1 FROM dbos.workflow_status WHERE workflow_uuid LIKE 'tie-%'",
              )
            ).rowCount,
            0,
          );
        },
      );

      await t.test(
        "SC-gcp5: concurrent GC and the resume shared lock do not wait for the pool",
        async () => {
          const holder = await competitor.connect();
          try {
            await holder.query("SELECT pg_advisory_lock($1)", [historyRetentionLockKey("dbos")]);
            assert.equal((await retainWorkflowHistory(system, "dbos", settings)).busy, true);
            await holder.query("SELECT pg_advisory_unlock($1)", [historyRetentionLockKey("dbos")]);
            await holder.query("BEGIN");
            await holder.query("SELECT pg_advisory_xact_lock_shared($1)", [
              historyMutationLockKey("dbos"),
            ]);
            assert.equal((await retainWorkflowHistory(system, "dbos", settings)).busy, true);
            await holder.query("ROLLBACK");
            assert.equal((await retainWorkflowHistory(system, "dbos", settings)).busy, false);
          } finally {
            await holder.query("ROLLBACK");
            holder.release();
          }
          assert.equal(system.idleCount, 1);
          assert.equal(business.idleCount, 1);
        },
      );

      await t.test(
        "SC-gcp6: repeated start/import is closed until all payloads and transactions are deleted",
        async () => {
          await payload("fenced");
          await system.query("INSERT INTO dbos.history_gc_pending VALUES ('fenced')");
          await assert.rejects(status("fenced", "ENQUEUED", null), /history has expired/);
          await assert.rejects(
            system.query(`INSERT INTO dbos.operation_outputs(workflow_uuid,function_id,child_workflow_id)
        VALUES ('boundary',9,'fenced')`),
            /history has expired/,
          );
          await fullPass();
          await status("fenced", "ENQUEUED", null);
          assert.equal(
            (
              await system.query(
                "SELECT 1 FROM dbos.operation_outputs WHERE workflow_uuid='fenced'",
              )
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await business.query(
                "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id='fenced'",
              )
            ).rowCount,
            0,
          );
        },
      );

      await t.test(
        "SC-gcp3/SC-gcp5/SC-gcp6: real SDK resume, fork and import are consistent with cleanup",
        async () => {
          const sdk = new SystemDatabase(
            dbUrl(systemName),
            new GlobalLogger(),
            DBOSJSON,
            2,
            competitor,
            "dbos",
            false,
          );
          await status("resume-real", "CANCELLED");
          await payload("resume-real");
          await sdk.resumeWorkflows(["resume-real"]);
          await fullPass();
          assert.equal(
            (
              await system.query(
                "SELECT status,completed_at FROM dbos.workflow_status WHERE workflow_uuid='resume-real'",
              )
            ).rows[0].completed_at,
            null,
          );
          assert.equal(
            (
              await business.query(
                "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id='resume-real'",
              )
            ).rowCount,
            1,
          );

          await status("source-real");
          await payload("source-real");
          await status("child-real", "SUCCESS", old, "short", "source-real");
          await payload("child-real");
          await system.query(
            "UPDATE dbos.operation_outputs SET child_workflow_id='child-real' WHERE workflow_uuid='source-real'",
          );
          const holder = await system.connect();
          let fork!: Promise<string>;
          try {
            await holder.query("BEGIN");
            await holder.query("SELECT pg_advisory_xact_lock($1)", [
              historyMutationLockKey("dbos"),
            ]);
            fork = sdk.forkWorkflow("source-real", 1, { newWorkflowID: "fork-real" });
            // The fork cannot copy source data while a GC page holds its mutation lock.
            const state = await competitor.query(
              "SELECT 1 FROM dbos.workflow_status WHERE workflow_uuid='fork-real'",
            );
            assert.equal(state.rowCount, 0);
            await holder.query("COMMIT");
          } finally {
            await holder.query("ROLLBACK");
            holder.release();
          }
          assert.equal(await fork, "fork-real");
          await fullPass();
          assert.equal(await exists("source-real"), false);
          assert.equal(await exists("child-real"), true);
          assert.equal(
            (
              await system.query(
                "SELECT child_workflow_id FROM dbos.operation_outputs WHERE workflow_uuid='fork-real'",
              )
            ).rows[0].child_workflow_id,
            "child-real",
          );

          await status("import-real");
          await payload("import-real");
          const exported = await sdk.exportWorkflow("import-real");
          await system.query("DELETE FROM dbos.workflow_status WHERE workflow_uuid='import-real'");
          await system.query("INSERT INTO dbos.history_gc_pending VALUES ('import-real')");
          await assert.rejects(sdk.importWorkflow(exported), /history has expired/);
          assert.equal(await exists("import-real"), false);
          await fullPass();
        },
      );

      await t.test(
        "SC-gcp5: an expired parent outside the page can still resume and protects the child",
        async () => {
          const sdk = new SystemDatabase(
            dbUrl(systemName),
            new GlobalLogger(),
            DBOSJSON,
            2,
            competitor,
            "dbos",
            false,
          );
          await status("zzz-resumable", "CANCELLED");
          await status("000-dependent", "SUCCESS", old, "short", "zzz-resumable");
          await payload("000-dependent");
          const client = await system.connect();
          try {
            await client.query("BEGIN");
            await client.query("SELECT pg_advisory_xact_lock($1)", [
              historyMutationLockKey("dbos"),
            ]);
            const batch = await collectHistoryStatusBatch(
              client,
              "dbos",
              { ...settings, batchSize: 1 },
              { key: "", number: -1 },
            );
            assert.equal(batch.deleted, 0);
            await client.query("COMMIT");
          } finally {
            client.release();
          }
          assert.equal(await exists("000-dependent"), true);
          await sdk.resumeWorkflows(["zzz-resumable"]);
          await fullPass();
          assert.equal(await exists("000-dependent"), true);
          assert.equal(
            (
              await business.query(
                "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id='000-dependent'",
              )
            ).rowCount,
            1,
          );
        },
      );

      await t.test(
        "SC-gcp4/SC-gcp5: a large FK cascade is cleaned up in batches and closed for resume/fork",
        async () => {
          const sdk = new SystemDatabase(
            dbUrl(systemName),
            new GlobalLogger(),
            DBOSJSON,
            2,
            competitor,
            "dbos",
            false,
          );
          // Select this fixture first regardless of how the database collates punctuation.
          await status("000-!metadata", "CANCELLED", old - 1);
          await payload("000-!metadata");
          await system.query(`INSERT INTO dbos.notifications(destination_uuid,topic,message)
          SELECT '000-!metadata','topic','null' FROM generate_series(1,13)`);
          const client = await system.connect();
          try {
            await client.query("BEGIN");
            await client.query("SELECT pg_advisory_xact_lock($1)", [
              historyMutationLockKey("dbos"),
            ]);
            const batch = await collectHistoryStatusBatch(
              client,
              "dbos",
              { ...settings, batchSize: 1 },
              { key: "", number: -1 },
            );
            assert.equal(batch.deleted, 0);
            await client.query("COMMIT");
          } finally {
            client.release();
          }
          assert.equal(await exists("000-!metadata"), true);
          assert.equal(
            (
              await system.query(
                "SELECT 1 FROM dbos.notifications WHERE destination_uuid='000-!metadata'",
              )
            ).rowCount,
            12,
          );
          await assert.rejects(sdk.resumeWorkflows(["000-!metadata"]), /history has expired/);
          await assert.rejects(sdk.forkWorkflow("000-!metadata", 1), /does not exist/);
          await fullPass();
          assert.equal(await exists("000-!metadata"), false);
          assert.equal(
            (
              await system.query(
                "SELECT 1 FROM dbos.notifications WHERE destination_uuid='000-!metadata'",
              )
            ).rowCount,
            0,
          );
        },
      );

      await t.test(
        "SC-gcp9: scheduler drains the same checkpoint database before releasing IDs",
        async () => {
          const db = {
            host: url.hostname,
            port: Number(url.port || 5432),
            database: businessName,
            user: url.username,
            password: "",
          };
          const config = retentionConfig(db, dbUrl(systemName));
          const id = "scheduler-cleanup";
          await status(id, "SUCCESS", old, "test--worker");
          await payload(id);
          const checkpoints = async () =>
            (
              await business.query(
                "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id=$1",
                [id],
              )
            ).rowCount;
          assert.throws(
            () => prepareHistoryRetention(config, { ...db, database: systemName }),
            /shared business database/,
          );
          assert.equal(await exists(id), true);
          assert.equal(await checkpoints(), 1);
          const start = prepareHistoryRetention(config, db);
          assert.ok(start);
          const stop = start(business);
          await stop();
          assert.equal(await exists(id), false);
          assert.equal(await checkpoints(), 0);
          assert.equal(
            (
              await system.query("SELECT 1 FROM dbos.history_gc_pending WHERE workflow_uuid=$1", [
                id,
              ])
            ).rowCount,
            0,
          );
        },
      );

      await t.test(
        "SC-gcp7: an error of a separate database does not skip the page and releases the locks",
        async () => {
          await system.query(
            `UPDATE dbos.history_gc_state SET cursor='{"phase":"transaction_completion","key":"","number":-1}'`,
          );
          await business.query(
            "ALTER TABLE dbos.transaction_completion RENAME TO temporarily_unavailable",
          );
          await assert.rejects(retainWorkflowHistory(system, "dbos", settings), /does not exist/);
          assert.equal(
            (await system.query("SELECT cursor FROM dbos.history_gc_state")).rows[0].cursor.phase,
            "transaction_completion",
          );
          await business.query(
            "ALTER TABLE dbos.temporarily_unavailable RENAME TO transaction_completion",
          );
          await fullPass();
          assert.equal(system.idleCount, 1);
          assert.equal(business.idleCount, 1);
        },
      );
    } finally {
      await Promise.all([system.end(), business.end(), competitor.end()]);
      await admin.query(`DROP DATABASE IF EXISTS ${escapeIdentifier(systemName)}`);
      await admin.query(`DROP DATABASE IF EXISTS ${escapeIdentifier(businessName)}`);
      await admin.end();
    }
  },
);
