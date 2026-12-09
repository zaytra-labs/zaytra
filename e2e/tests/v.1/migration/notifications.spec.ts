import pg from "pg";
import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/api.js";

test("SC-nd2a foreign service cannot enqueue an IAM notification", async ({
  request,
  endpoints,
}) => {
  const idempotencyKey = randomUUID();
  const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
    data: {
      action: "notifications.enqueue",
      callerService: "media",
      params: {
        key: "iam.auth.login_code",
        organizationId: randomUUID(),
        projectId: randomUUID(),
        idempotencyKey,
        recipients: [],
        data: {},
      },
    },
  });
  expect(response.status()).toBe(500);
  expect(await response.json()).toEqual({
    ok: false,
    error: {
      code: "ACTION_PROXY_ERROR",
      name: "Error",
      message: "Notification iam.auth.login_code can only be enqueued by iam",
    },
  });
  const db = new pg.Client({
    host: "127.0.0.1",
    port: 15432,
    user: "postgres",
    password: "postgres",
    database: endpoints.databases.zaytra_dbos,
  });
  await db.connect();
  try {
    const result = await db.query(
      "SELECT count(*)::int AS count FROM dbos.workflow_status WHERE inputs LIKE $1",
      [`%${idempotencyKey}%`],
    );
    expect(result.rows[0].count).toBe(0);
  } finally {
    await db.end();
  }
});
