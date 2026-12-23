import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { initializeRuntimeStorage } from "../module/runtimeStorage.js";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { acceptWindow } from "./CommandWindow.js";

const connectionString = process.env.COMMAND_WINDOW_TEST_DATABASE_URL;
(connectionString ? describe : describe.skip)("command admission on PostgreSQL", () => {
  const a = new Pool({ connectionString, max: 2 });
  const b = new Pool({ connectionString, max: 2 });
  beforeAll(async () => {
    await Promise.all([initializeRuntimeStorage(a), initializeRuntimeStorage(b)]);
  });
  afterAll(async () => {
    await Promise.all([a.end(), b.end()]);
  });
  function start(
    pool: Pool,
    time: number,
    resourceId: string,
    hash = "h",
    accept = async (id: string) => id,
    delivery?: string,
    authorize?: () => Promise<void>,
  ) {
    return acceptWindow(
      pool,
      "api",
      "iam.organizationUpdate",
      {
        source: "time-window",
        operation: "organizationUpdate",
        actorId: "actor",
        resourceId,
        content: { name: "abc" },
        windowMs: 5000,
        requestTimestamp: time,
      },
      hash,
      "iam",
      {},
      accept,
      delivery,
      authorize,
    );
  }
  it("SC-m0c1 SC-m0r1 joins a renewed session across replicas and isolates actors and instances", async () => {
    const submit = (
      pool: Pool,
      instanceId: string,
      actorId: string,
      sessionId: string,
      requestTimestamp: number,
    ) =>
      acceptWindow(
        pool,
        "api",
        "iam.organizationCreate",
        {
          source: "time-window",
          callerService: "iam",
          instanceId,
          actorId,
          operation: "organizationCreate",
          resourceId: "first",
          content: { name: "first" },
          windowMs: 5000,
          requestTimestamp,
        },
        "digest",
        "iam",
        { sessionId, instanceId, actorId },
        async (commandId, original) => ({ commandId, original }),
      );
    const first = await submit(a, "east", "one", "original", 4900);
    expect(await submit(b, "east", "one", "renewed", 5100)).toEqual(first);
    expect(first.original).toEqual({ sessionId: "original", instanceId: "east", actorId: "one" });
    expect((await submit(a, "west", "one", "original", 5100)).commandId).not.toBe(first.commandId);
    expect((await submit(b, "east", "two", "original", 5100)).commandId).not.toBe(first.commandId);
    expect((await submit(b, "east", "one", "next", 9900)).commandId).not.toBe(first.commandId);
  });
  it("SC-tw15 persists one client identity across replicas, preserving the original grant and payload", async () => {
    const clientKey = randomUUID();
    const application = "client-" + randomUUID();
    let admissions = 0;
    const submit = (
      pool: Pool,
      actorId: string,
      sessionId: string,
      requestHash = "first",
      organizationId = "org",
    ) =>
      acceptWindow(
        pool,
        application,
        "iam.organizationUpdate",
        {
          source: "client",
          apiKeyId: "ownership",
          clientKey,
          callerService: "iam",
          instanceId: "east",
          organizationId,
          actorId,
          resourceId: organizationId,
          operation: "organizationUpdate",
        },
        requestHash,
        "iam",
        { actorId, sessionId },
        async (commandId, original) => ({ commandId, original }),
        undefined,
        async () => {
          admissions++;
        },
      );
    const first = await submit(a, "alice", "original");
    expect(await submit(b, "alice", "renewed")).toEqual(first);
    expect(first.original).toEqual({ actorId: "alice", sessionId: "original" });
    await expect(submit(b, "alice", "renewed", "changed")).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    expect(admissions).toBe(1);
    expect((await submit(a, "bob", "other")).commandId).not.toBe(first.commandId);
    expect((await submit(b, "alice", "renewed", "first", "other")).commandId).not.toBe(
      first.commandId,
    );
    const { rows } = await a.query(
      "SELECT semantic_key,command_id FROM workflow_runtime.command_window WHERE application=$1",
      [application],
    );
    expect(rows).toHaveLength(3);
    expect(JSON.stringify(rows)).not.toContain(clientKey);
  });
  it("SC-tw11 authorizes reservations outside the transaction and rechecks an unconfirmed start", async () => {
    let checks = 0;
    const authorize = async () => {
      checks++;
      expect(a.totalCount - a.idleCount).toBe(0);
    };
    await expect(
      start(
        a,
        3000,
        "reserve",
        "h",
        async () => {
          throw new Error("no reply");
        },
        undefined,
        authorize,
      ),
    ).rejects.toThrow("no reply");
    await expect(
      start(a, 3001, "reserve", "h", undefined, undefined, async () => {
        throw new Error("denied");
      }),
    ).rejects.toThrow("denied");
    const id = await start(a, 3002, "reserve", "h", undefined, undefined, authorize);
    expect(await start(a, 3003, "reserve", "h", undefined, undefined, authorize)).toBe(id);
    expect(checks).toBe(2);
  });
  it("SC-tw11 remembers an unconfirmed start without any workflow history", async () => {
    let original = "";
    await expect(
      start(a, 4900, "lost", "h", async (id) => {
        original = id;
        throw new Error("no reply");
      }),
    ).rejects.toThrow("no reply");
    await expect(start(b, 5100, "lost", "other")).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    expect(await start(b, 5100, "lost")).toBe(original);
    expect(await start(a, 9899, "lost")).toBe(original);
    expect(await start(b, 9900, "lost")).not.toBe(original);
    expect(await start(b, 12000, "lost", "h", undefined, original)).toBe(original);
  });
  it("SC-tw12 SC-tw13 joins late arrivals without moving the first timestamp", async () => {
    const first = await start(a, 5100, "reverse");
    const ids = await Promise.all(
      Array.from({ length: 12 }, (_, i) => start(i % 2 ? a : b, i % 2 ? 4900 : 10099, "reverse")),
    );
    expect([...new Set(ids)]).toEqual([first]);
    expect(await start(a, 10100, "reverse")).not.toBe(first);
    await expect(start(b, 10, "reverse")).rejects.toMatchObject({
      code: "INVALID_TIME_WINDOW_IDEMPOTENCY_CONTEXT",
    });
  });
});
