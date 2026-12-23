import { createHash, randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import WebSocket from "ws";
import { test } from "../../fixtures/api.js";
import { connectDatabase } from "../../fixtures/database.js";
import { standPort } from "../../fixtures/stand.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

const conductor = `127.0.0.1:${standPort(11031)}`;

interface Command {
  type: string;
  request_id: string;
  executor_id?: string;
  application_version?: string;
  executor_ids?: string[];
}
type Answer = Record<string, unknown>;

/** An executor identity that no runtime of the stand uses, so recovery never mixes the two. */
const identity = (version = `e2e-${randomUUID()}`, id = `e2e:${randomUUID()}`) => ({ id, version });
type Identity = ReturnType<typeof identity>;

const address = (application: string, key: string) =>
  `ws://${conductor}/conductor/v1alpha1/websocket/${application}/${key}`;

/** Connects as the DBOS SDK does. An unanswered command stays pending on the server. */
function connect(
  application: string,
  key: string,
  { id, version }: Identity,
  answer: (command: Command) => Answer | undefined = () => ({ exist: false }),
) {
  const socket = new WebSocket(address(application, key));
  const commands: Command[] = [];
  const reply = (command: Command, body: Answer) =>
    socket.send(JSON.stringify({ type: command.type, request_id: command.request_id, ...body }));
  const introduce = (command: Command) =>
    reply(command, {
      executor_id: id,
      application_version: version,
      hostname: "e2e-host",
      language: "typescript",
      dbos_version: "4",
    });
  socket.on("error", () => undefined);
  const closed = new Promise<number>((resolve) => socket.on("close", resolve));
  socket.on("message", (data) => {
    const command = JSON.parse(String(data)) as Command;
    if (command.type === "executor_info") {
      introduce(command);
      return;
    }
    commands.push(command);
    const body = answer(command);
    if (body) {
      reply(command, body);
    }
  });
  return { socket, commands, reply, closed };
}

/** Opens a connection that does not introduce itself and returns the first command it receives. */
async function openSilently(application: string, key: string) {
  const socket = new WebSocket(address(application, key));
  const closed = new Promise<number>((resolve) => socket.on("close", resolve));
  const command = await new Promise<Command>((resolve, reject) => {
    socket.once("message", (data) => resolve(JSON.parse(String(data)) as Command));
    socket.once("error", reject);
  });
  return { socket, command, closed };
}

/** The HTTP status of the upgrade: 101 when the connection is accepted. */
function upgradeStatus(application: string, key: string) {
  return new Promise<number>((resolve, reject) => {
    const socket = new WebSocket(address(application, key));
    socket.once("open", () => {
      socket.terminate();
      resolve(101);
    });
    socket.once("unexpected-response", (_request, response) => {
      response.resume();
      resolve(response.statusCode!);
    });
    socket.once("error", reject);
  });
}

/** Storage of the control plane. The test adds its own key and rows next to those of the stand. */
async function controlStorage(database: string) {
  const db: pg.Client = await connectDatabase(database);
  const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
  const applications: { id: string; name: string; enabled: boolean }[] = await rows(
    "SELECT id, name, enabled FROM workflow_control.application ORDER BY name",
  );
  const application = applications[0]!;
  return {
    rows,
    applications,
    application,
    close: () => db.end(),
    async issueKey(applicationId = application.id) {
      const key = randomBytes(32).toString("hex");
      const id = randomUUID();
      await rows(
        "INSERT INTO workflow_control.credential (id, application_id, digest) VALUES ($1, $2, $3)",
        [id, applicationId, createHash("sha256").update(key).digest("hex")],
      );
      return {
        key,
        revoke: () =>
          rows(
            "UPDATE workflow_control.credential SET revoked_at = clock_timestamp() WHERE id = $1",
            [id],
          ),
      };
    },
    incarnations: ({ id }: Identity, applicationId = application.id) =>
      rows(
        `SELECT id, state, application_version, runtime, instance, owner_node_id
         FROM workflow_control.executor WHERE application_id = $1 AND executor_id = $2
         ORDER BY registered_at`,
        [applicationId, id],
      ),
    async states(executor: Identity, applicationId = application.id) {
      return (await this.incarnations(executor, applicationId)).map(({ state }) => state);
    },
    /** An executor that was lost long ago. The next expiry pass recovers it. */
    async lose({ id, version }: Identity, applicationId = application.id, age = "1 hour") {
      const incarnation = randomUUID();
      await rows(
        `INSERT INTO workflow_control.executor
           (application_id, id, executor_id, application_version, runtime, instance, state,
            disconnected_at)
         VALUES ($1, $2, $3, $4, 'e2e', 'lost', 'DEAD', clock_timestamp() - $5::interval)`,
        [applicationId, incarnation, id, version, age],
      );
      return incarnation;
    },
  };
}
type Storage = Awaited<ReturnType<typeof controlStorage>>;

/** The upgrade succeeds before the handshake is stored, so wait for the incarnation. */
async function registered(storage: Storage, executor: Identity, applicationId?: string) {
  await expect
    .poll(async () => (await storage.states(executor, applicationId)).at(-1), { timeout: 10_000 })
    .toBe("CONNECTED");
}

const recoveryPass = { timeout: 30_000, intervals: [200] };

zaytraTest(
  {
    sc: ["SC-wfcd", "SC-wfce", "SC-wfcr"],
    aspects: ["happy-path", "auth-unauthenticated", "auth-forbidden", "error"],
    title: "only a valid key and a complete handshake register an executor",
  },
  async ({ endpoints }) => {
    test.setTimeout(90_000);
    const storage = await controlStorage(endpoints.databases.zaytra_dbos);
    const { application, rows } = storage;
    const sockets: WebSocket[] = [];
    try {
      const { key, revoke } = await storage.issueKey();
      const all = () => rows("SELECT id FROM workflow_control.executor ORDER BY id");
      const before = await all();
      const wrong = randomBytes(32).toString("hex");
      expect(await upgradeStatus(application.name, wrong)).toBe(401);
      expect(await upgradeStatus(`absent-${randomUUID()}`, key)).toBe(401);
      expect(await all()).toEqual(before);

      const invalid = await openSilently(application.name, key);
      sockets.push(invalid.socket);
      expect(invalid.command.type).toBe("executor_info");
      invalid.socket.send(JSON.stringify({ type: "list_workflows", request_id: randomUUID() }));
      expect(await invalid.closed).toBe(1003);
      expect(await all()).toEqual(before);

      // The first command asks for the identity. An answer to another request does not register it.
      const executor = identity();
      const handshake = await openSilently(application.name, key);
      sockets.push(handshake.socket);
      const received: Command[] = [];
      handshake.socket.on("message", (data) => received.push(JSON.parse(String(data)) as Command));
      const introduce = (requestId: string) =>
        handshake.socket.send(
          JSON.stringify({
            type: "executor_info",
            request_id: requestId,
            executor_id: executor.id,
            application_version: executor.version,
            hostname: "e2e-host",
            language: "typescript",
            dbos_version: "4",
          }),
        );
      expect(handshake.command.type).toBe("executor_info");
      const lost = identity(executor.version);
      await storage.lose(lost);
      introduce(randomUUID());
      handshake.socket.ping();
      await new Promise((resolve) => handshake.socket.once("pong", resolve));
      expect(await storage.incarnations(executor)).toEqual([]);
      expect(received).toEqual([]);
      introduce(handshake.command.request_id);
      await registered(storage, executor);
      expect(await storage.incarnations(executor)).toEqual([
        expect.objectContaining({
          state: "CONNECTED",
          application_version: executor.version,
          runtime: "e2e",
          instance: executor.id.slice("e2e:".length),
          owner_node_id: expect.any(String),
        }),
      ]);
      await expect
        .poll(() => received[0], recoveryPass)
        .toMatchObject({ type: "exist_pending_workflows", executor_id: lost.id });

      try {
        await rows("UPDATE workflow_control.application SET enabled = false WHERE id = $1", [
          application.id,
        ]);
        expect(await upgradeStatus(application.name, key)).toBe(403);
        expect(await upgradeStatus(application.name, wrong)).toBe(401);
      } finally {
        await rows("UPDATE workflow_control.application SET enabled = true WHERE id = $1", [
          application.id,
        ]);
      }
      try {
        await rows("ALTER TABLE workflow_control.credential RENAME TO credential_unavailable");
        expect(await upgradeStatus(application.name, key)).toBe(503);
      } finally {
        await rows("ALTER TABLE workflow_control.credential_unavailable RENAME TO credential");
      }
      expect(await upgradeStatus(application.name, key)).toBe(101);
      await revoke();
      expect(await upgradeStatus(application.name, key)).toBe(401);
    } finally {
      sockets.forEach((socket) => socket.terminate());
      await storage.close();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-wfcf", "SC-wfc5", "SC-wfc8"],
    aspects: ["recovery", "validation"],
    title: "a reconnected executor gets a new incarnation that the old connection cannot change",
  },
  async ({ endpoints }) => {
    test.setTimeout(60_000);
    const storage = await controlStorage(endpoints.databases.zaytra_dbos);
    const { application, rows } = storage;
    const sockets: WebSocket[] = [];
    try {
      const { key } = await storage.issueKey();
      const executor = identity();
      const first = connect(application.name, key, executor);
      sockets.push(first.socket);
      await registered(storage, executor);
      const [previous] = await storage.incarnations(executor);

      const second = connect(application.name, key, executor);
      sockets.push(second.socket);
      expect(await first.closed).toBe(1012);
      const [retired, current, ...others] = await storage.incarnations(executor);
      expect(others).toEqual([]);
      expect(retired).toMatchObject({ id: previous.id, state: "RETIRED" });
      expect(current.state).toBe("CONNECTED");
      expect(current.id).not.toBe(previous.id);

      // The close of the old connection is behind us: a heartbeat still finds the new incarnation.
      const heartbeat = async () =>
        (
          await rows("SELECT last_heartbeat_at FROM workflow_control.executor WHERE id = $1", [
            current.id,
          ])
        )[0].last_heartbeat_at.getTime();
      const registeredAt = await heartbeat();
      second.socket.ping();
      await expect.poll(heartbeat).toBeGreaterThan(registeredAt);
      expect(await storage.states(executor)).toEqual(["RETIRED", "CONNECTED"]);

      await expect(
        rows(
          `INSERT INTO workflow_control.executor
             (application_id, id, executor_id, application_version, runtime, instance)
           VALUES ($1, $2, $3, $4, 'e2e', 'duplicate')`,
          [application.id, randomUUID(), executor.id, executor.version],
        ),
      ).rejects.toMatchObject({ code: "23505", constraint: "executor_live_identity_idx" });
      for (const change of [
        "id = gen_random_uuid()",
        "executor_id = 'other'",
        "application_version = 'other'",
        "runtime = 'other'",
        "instance = 'other'",
        "registered_at = registered_at - interval '1 second'",
      ]) {
        await expect(
          rows(`UPDATE workflow_control.executor SET ${change} WHERE id = $1`, [current.id]),
          change,
        ).rejects.toMatchObject({ code: "23514" });
      }

      second.socket.terminate();
      await expect
        .poll(() => storage.states(executor), { timeout: 10_000 })
        .toEqual(["RETIRED", "DISCONNECTED"]);
    } finally {
      sockets.forEach((socket) => socket.terminate());
      await storage.close();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-wfck", "SC-wfr5", "SC-wfr7"],
    aspect: "recovery",
    title: "the stand connects its runtimes and recovers only the executor that did not return",
  },
  async ({ endpoints }) => {
    test.setTimeout(120_000);
    expect(process.env.DBOS_CONDUCTOR_URL ?? "").toBe("");
    expect(process.env.DBOS_CONDUCTOR_KEY ?? "").toBe("");
    const storage = await controlStorage(endpoints.databases.zaytra_dbos);
    const { application, applications, rows } = storage;
    const sockets: WebSocket[] = [];
    try {
      expect(applications.length).toBeGreaterThan(0);
      for (const { id, name, enabled } of applications) {
        const runtime = name.split("--").at(-1);
        expect(enabled, name).toBe(true);
        await expect
          .poll(
            () =>
              rows(
                `SELECT runtime FROM workflow_control.executor
                 WHERE application_id = $1 AND runtime = $2 AND state = 'CONNECTED'`,
                [id, runtime],
              ),
            { message: name, timeout: 10_000 },
          )
          .toEqual([{ runtime }]);
      }

      const { key } = await storage.issueKey();
      const observer = identity();
      const lost = identity(observer.version);
      const returning = identity(observer.version);
      const commands: Command[] = [];
      let unfinished = true;
      const answer = (command: Command) => {
        commands.push(command);
        if (command.type === "recovery") {
          unfinished = false;
          return { success: true };
        }
        return { exist: unfinished };
      };
      const open = async (executor: Identity) => {
        const { socket } = connect(application.name, key, executor, answer);
        sockets.push(socket);
        await registered(storage, executor);
        return socket;
      };
      await open(observer);
      for (const executor of [lost, returning]) {
        (await open(executor)).terminate();
        await expect
          .poll(() => storage.states(executor), { timeout: 10_000 })
          .toEqual(["DISCONNECTED"]);
      }
      await open(returning);
      expect(commands).toEqual([]);

      // Both executors left more than one timeout ago; only one of them is back.
      await rows(
        `UPDATE workflow_control.executor SET disconnected_at = clock_timestamp() - interval '1 hour'
         WHERE application_id = $1 AND application_version = $2 AND disconnected_at IS NOT NULL`,
        [application.id, observer.version],
      );
      await expect.poll(() => storage.states(lost), recoveryPass).toEqual(["RETIRED"]);
      const probe = {
        type: "exist_pending_workflows",
        executor_id: lost.id,
        application_version: lost.version,
      };
      expect(commands).toEqual([
        expect.objectContaining(probe),
        expect.objectContaining({ type: "recovery", executor_ids: [lost.id] }),
        expect.objectContaining(probe),
      ]);
      expect(await storage.states(returning)).toEqual(["RETIRED", "CONNECTED"]);
    } finally {
      sockets.forEach((socket) => socket.terminate());
      await storage.close();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-wfc2", "SC-wfc6"],
    aspects: ["tenant-isolation", "validation"],
    title: "an application recovers its own executor and never one of another application",
  },
  async ({ endpoints }) => {
    test.setTimeout(60_000);
    const storage = await controlStorage(endpoints.databases.zaytra_dbos);
    const { application, rows } = storage;
    const foreign = randomUUID();
    let socket: WebSocket | undefined;
    try {
      await rows(
        `INSERT INTO workflow_control.application (id, name, environment, database_ref)
         VALUES ($1, $2, 'e2e', 'workflows')`,
        [foreign, `foreign-${foreign}`],
      );
      const { key } = await storage.issueKey();
      const observer = identity();
      const connection = connect(application.name, key, observer);
      socket = connection.socket;
      await registered(storage, observer);
      // A pass takes the longest lost executor first, so the foreign one would come before ours.
      const shared = identity(observer.version);
      await storage.lose(shared, foreign, "2 hours");
      await storage.lose(shared);
      await expect.poll(() => storage.states(shared), recoveryPass).toEqual(["RETIRED"]);
      expect(connection.commands).toHaveLength(1);
      expect(await storage.states(shared, foreign)).toEqual(["DEAD"]);

      for (const change of [
        "id = gen_random_uuid()",
        "name = 'other'",
        "environment = 'other'",
        "database_ref = 'other'",
        "system_schema = 'other'",
        "created_at = created_at - interval '1 second'",
      ]) {
        await expect(
          rows(`UPDATE workflow_control.application SET ${change} WHERE id = $1`, [foreign]),
          change,
        ).rejects.toMatchObject({ code: "23514" });
      }
      expect(
        await rows(
          `UPDATE workflow_control.application SET executor_timeout_seconds = 90 WHERE id = $1
           RETURNING executor_timeout_seconds`,
          [foreign],
        ),
      ).toEqual([{ executor_timeout_seconds: 90 }]);
    } finally {
      socket?.terminate();
      await rows("DELETE FROM workflow_control.executor WHERE application_id = $1", [foreign]);
      await rows("DELETE FROM workflow_control.application WHERE id = $1", [foreign]);
      await storage.close();
    }
  },
);

zaytraTest(
  {
    sc: "SC-wfcg",
    aspect: "error",
    title: "a command ends with its connection and accepts no answer of another executor",
  },
  async ({ endpoints }) => {
    test.setTimeout(60_000);
    const storage = await controlStorage(endpoints.databases.zaytra_dbos);
    const { application } = storage;
    const sockets: WebSocket[] = [];
    try {
      const { key } = await storage.issueKey();
      const other = identity();
      const chosen = identity(other.version);
      const second = connect(application.name, key, other);
      sockets.push(second.socket);
      await registered(storage, other);
      // A probe goes to the executor with the latest heartbeat first.
      const first = connect(application.name, key, chosen, () => undefined);
      sockets.push(first.socket);
      await registered(storage, chosen);
      const lost = identity(other.version);
      await storage.lose(lost);
      await expect.poll(() => first.commands.length, recoveryPass).toBe(1);
      const [pending] = first.commands;

      second.reply(pending!, { exist: false });
      second.socket.ping();
      await new Promise((resolve) => second.socket.once("pong", resolve));
      expect(await storage.states(lost)).toEqual(["DEAD"]);
      expect(second.commands).toEqual([]);

      // The next candidate is asked at once, not after the 15 second request timeout.
      first.socket.terminate();
      await expect.poll(() => second.commands.length, { timeout: 5_000 }).toBe(1);
      expect(second.commands[0]).toMatchObject({ type: pending!.type, executor_id: lost.id });
      expect(second.commands[0]!.request_id).not.toBe(pending!.request_id);
      await expect.poll(() => storage.states(chosen)).toEqual(["DISCONNECTED"]);
      await expect.poll(() => storage.states(lost)).toEqual(["RETIRED"]);
    } finally {
      sockets.forEach((socket) => socket.terminate());
      await storage.close();
    }
  },
);

zaytraTest(
  {
    sc: "SC-wfcj",
    aspect: "error",
    title: "a late answer does not complete the next request to the same executor",
  },
  async ({ endpoints }) => {
    test.setTimeout(120_000);
    const storage = await controlStorage(endpoints.databases.zaytra_dbos);
    let socket: WebSocket | undefined;
    try {
      const { key } = await storage.issueKey();
      const executor = identity();
      const { commands, reply, ...connection } = connect(
        storage.application.name,
        key,
        executor,
        () => undefined,
      );
      socket = connection.socket;
      await registered(storage, executor);
      const lost = identity(executor.version);
      await storage.lose(lost);
      await expect.poll(() => commands.length, recoveryPass).toBe(1);
      await expect
        .poll(
          () => {
            socket!.ping();
            return commands.length;
          },
          { timeout: 40_000, intervals: [1_000] },
        )
        .toBe(2);
      const [expired, active] = commands;
      expect(active!.request_id).not.toBe(expired!.request_id);

      // The late answer would retire the lost executor. Only the current answer decides.
      reply(expired!, { exist: false });
      reply(active!, { exist: true });
      await expect
        .poll(() => commands[2], recoveryPass)
        .toMatchObject({
          type: "recovery",
          executor_ids: [lost.id],
        });
      expect(await storage.states(lost)).toEqual(["DEAD"]);
    } finally {
      socket?.terminate();
      await storage.close();
    }
  },
);

zaytraTest(
  {
    sc: "SC-wfcs",
    aspects: ["recovery", "auth-forbidden"],
    title: "a storage failure keeps connections open, and a lost right stops commands only",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const storage = await controlStorage(endpoints.databases.zaytra_dbos);
    const { application, rows } = storage;
    const sockets: WebSocket[] = [];
    const ready = async () => (await request.get(`http://${conductor}/readyz`)).status();
    try {
      const healthy = identity();
      const disowned = identity(healthy.version);
      const revoked = identity(healthy.version);
      const open = async (executor: Identity, key: string) => {
        const connection = connect(application.name, key, executor);
        sockets.push(connection.socket);
        await registered(storage, executor);
        return connection;
      };
      const { key } = await storage.issueKey();
      const revocable = await storage.issueKey();
      const kept = await open(healthy, key);
      const [incarnation] = await storage.incarnations(healthy);
      expect(await ready()).toBe(200);
      try {
        await rows("ALTER TABLE workflow_control.control_node RENAME TO control_node_unavailable");
        await expect.poll(ready, { timeout: 20_000 }).toBe(503);
      } finally {
        await rows("ALTER TABLE workflow_control.control_node_unavailable RENAME TO control_node");
      }
      await expect.poll(ready, { timeout: 20_000 }).toBe(200);
      expect(kept.socket.readyState).toBe(WebSocket.OPEN);
      expect(await storage.incarnations(healthy)).toEqual([incarnation]);
      kept.socket.ping();
      await new Promise((resolve) => kept.socket.once("pong", resolve));

      // Both have a later heartbeat than the healthy executor and would be asked before it.
      const withoutOwner = await open(disowned, key);
      const withoutKey = await open(revoked, revocable.key);
      const ghost = randomUUID();
      await rows(
        "INSERT INTO workflow_control.control_node VALUES ($1, clock_timestamp() - interval '1 hour')",
        [ghost],
      );
      await rows("UPDATE workflow_control.executor SET owner_node_id = $1 WHERE executor_id = $2", [
        ghost,
        disowned.id,
      ]);
      await revocable.revoke();
      const lost = identity(healthy.version);
      await storage.lose(lost);
      await expect.poll(() => storage.states(lost), recoveryPass).toEqual(["RETIRED"]);
      expect(kept.commands).toEqual([
        expect.objectContaining({ type: "exist_pending_workflows", executor_id: lost.id }),
      ]);
      for (const { commands, socket } of [withoutOwner, withoutKey]) {
        expect(commands).toEqual([]);
        expect(socket.readyState).toBe(WebSocket.OPEN);
      }
    } finally {
      sockets.forEach((socket) => socket.terminate());
      await storage.close();
    }
  },
);
