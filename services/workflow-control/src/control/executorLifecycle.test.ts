import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { workflowConductorKey } from "@zaytra/service-config";
import { drizzle } from "drizzle-orm/pglite";
import { ConductorControlPlane } from "../api/websocket/conductorControlPlane.js";
import type { ConductorWebSocketConnection } from "../api/websocket/conductorWebSocketApi.js";
import type { ConductorCommand } from "../api/websocket/conductorWebSocketProtocol.js";
import { uuidV7 } from "../api/websocket/uuidV7.js";
import { Repository } from "../repositories/Repository.js";
import { CommandRouter } from "./commandRouter.js";
import { ControlError } from "./errors.js";

const migrations = fileURLToPath(new URL("../../migrations/domains", import.meta.url));
const client = new PGlite();
const session = {
  query: (text: string, values?: unknown[]) => client.query(text, values),
  release() {},
};
const pool = { ...session, connect: async () => session } as never;
const repository = Repository.create(drizzle(client) as never, pool, pool);
const applicationId = uuidV7();

before(async () => {
  const files = readdirSync(migrations, { recursive: true, encoding: "utf8" });
  for (const file of files.filter((name) => name.endsWith(".sql")).sort()) {
    await client.exec(readFileSync(join(migrations, file), "utf8"));
  }
  // PGlite has one session, so a lock of another session is simulated by the lock functions.
  await client.exec(`
    CREATE SCHEMA foreign_session;
    CREATE FUNCTION foreign_session.pg_try_advisory_lock(bigint) RETURNS boolean
      LANGUAGE sql AS 'SELECT false';
    CREATE FUNCTION foreign_session.pg_try_advisory_xact_lock(bigint) RETURNS boolean
      LANGUAGE sql AS 'SELECT false';
  `);
  await repository.applications.register({
    id: applicationId,
    name: "app",
    environment: "test",
    databaseRef: "workflows",
    systemSchema: "dbos",
    enabled: true,
    executorTimeoutSeconds: 60,
  });
  await repository.control.credential(
    applicationId,
    uuidV7(),
    createHash("sha256").update(workflowConductorKey("key", "app")).digest("hex"),
  );
});
after(() => client.close());
beforeEach(() => client.exec("DELETE FROM workflow_control.executor"));

/** Another session holds the recovery lock while `work` runs. */
async function whileLocked(work: () => Promise<void>): Promise<void> {
  await client.exec("SET search_path = foreign_session, pg_catalog, public");
  try {
    await work();
  } finally {
    await client.exec("RESET search_path");
  }
}

async function controlPlane() {
  const plane = new ConductorControlPlane(repository, {
    appNames: ["app"],
    conductorKey: "key",
    environment: "test",
    databaseRef: "workflows",
    systemSchema: "dbos",
  });
  await repository.control.node(plane.nodeId);
  return plane;
}

/** A live WebSocket of an executor that answers the handshake. */
function connect(plane: ConductorControlPlane) {
  const closed: number[] = [];
  const connection = {
    appName: "app",
    conductorKey: workflowConductorKey("key", "app"),
    send: (command: ConductorCommand<"executor_info">) => {
      void plane.gateway.responses.executor_info(connection, {
        type: "executor_info",
        request_id: command.request_id,
        executor_id: "worker:one",
        application_version: "v1",
        hostname: "host",
        language: "typescript",
        dbos_version: "4",
      });
    },
    close: (code: number) => closed.push(code),
  } as unknown as ConductorWebSocketConnection;
  return { connection, closed };
}

const incarnations = async () =>
  (
    await client.query<{ id: string; state: string }>(
      "SELECT id,state FROM workflow_control.executor ORDER BY registered_at,id",
    )
  ).rows;
const available = () => repository.control.candidates(applicationId, "v1");

for (const state of ["DEAD", "RETIRED"] as const) {
  test(`SC-wfct: a live connection of a ${state} incarnation registers a new one`, async () => {
    const plane = await controlPlane();
    const { connection, closed } = connect(plane);
    await plane.gateway.connected(connection);
    const [first] = await incarnations();
    await repository.executors.setState(applicationId, first!.id, "DEAD");
    if (state === "RETIRED") {
      await repository.executors.setState(applicationId, first!.id, "RETIRED");
    }
    assert.deepEqual(await available(), []);

    await whileLocked(() => plane.gateway.heartbeat(connection));
    assert.deepEqual(await incarnations(), [{ id: first!.id, state }]);

    await Promise.all([
      plane.gateway.heartbeat(connection),
      plane.gateway.heartbeat(connection),
      plane.gateway.heartbeat(connection),
    ]);
    const [retired, renewed, ...others] = await incarnations();
    assert.deepEqual(retired, { id: first!.id, state: "RETIRED" });
    assert.equal(renewed!.state, "CONNECTED");
    assert.deepEqual(others, []);
    assert.deepEqual(await available(), [{ id: renewed!.id, owner_node_id: plane.nodeId }]);
    assert.deepEqual(closed, []);
  });
}

test("SC-wfct: a late heartbeat of an old connection keeps the newer incarnation", async () => {
  const [old, current] = [await controlPlane(), await controlPlane()];
  const stale = connect(old).connection;
  await old.gateway.connected(stale);
  await current.gateway.connected(connect(current).connection);
  const before = await incarnations();
  assert.deepEqual(
    before.map(({ state }) => state),
    ["RETIRED", "CONNECTED"],
  );

  await old.gateway.heartbeat(stale);
  assert.deepEqual(await incarnations(), before);
  assert.deepEqual(await available(), [{ id: before[1]!.id, owner_node_id: current.nodeId }]);
});

test("SC-wfct: a connection closed during the registration does not become available", async () => {
  const plane = await controlPlane();
  const { connection } = connect(plane);
  await plane.gateway.connected(connection);
  const [first] = await incarnations();
  await repository.executors.setState(applicationId, first!.id, "DEAD");

  const heartbeat = plane.gateway.heartbeat(connection);
  await plane.gateway.disconnected(connection, 1006, "");
  await heartbeat;
  assert.deepEqual(await available(), []);
  assert.ok((await incarnations()).every(({ state }) => state !== "CONNECTED"));
  await plane.gateway.heartbeat(connection);
  assert.deepEqual(await available(), []);
});

test("SC-wfr4: a competing node neither checks the work nor trusts its old observation", async () => {
  const plane = await controlPlane();
  await plane.gateway.connected(connect(plane).connection);
  const [observed] = await incarnations();
  await repository.executors.setState(applicationId, observed!.id, "DEAD");
  const other = new CommandRouter(repository, uuidV7(), 1_000);
  const code = (expected: string) => (error: unknown) =>
    error instanceof ControlError && error.code === expected;

  // Past the lock and the state check the attempt fails with NO_HEALTHY_EXECUTOR.
  await assert.rejects(other.recover(applicationId, observed!.id), code("NO_HEALTHY_EXECUTOR"));
  await whileLocked(() =>
    assert.rejects(other.recover(applicationId, observed!.id), code("RECOVERY_IN_PROGRESS")),
  );
  await repository.executors.setState(applicationId, observed!.id, "RETIRED");
  await assert.rejects(other.recover(applicationId, observed!.id), code("EXECUTOR_NOT_DEAD"));
});

test("SC-wfc7: a request taken before a restart is not delivered again", async () => {
  const plane = await controlPlane();
  await plane.gateway.connected(connect(plane).connection);
  const [candidate] = await available();
  const id = uuidV7();
  await repository.control.openRequest({
    id,
    applicationId,
    command: { type: "recovery", executor_ids: ["worker:two"] },
    candidate: candidate!,
    requesterNodeId: plane.nodeId,
    timeoutMs: 60_000,
  });
  assert.equal((await repository.control.takeRequest(id, plane.nodeId))?.id, id);

  const restarted = await controlPlane();
  assert.equal(await repository.control.takeRequest(id, restarted.nodeId), undefined);
  assert.equal(await repository.control.takeRequest(id, plane.nodeId), undefined);
  assert.equal((await repository.control.requestResult(id))?.completed, false);
});
