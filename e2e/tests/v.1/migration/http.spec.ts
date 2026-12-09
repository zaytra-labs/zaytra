import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/api.js";

test("admin-context resolver: credential is checked before request validation", async ({
  request,
  endpoints,
}) => {
  const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    data: {},
  });
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ code: "UNAUTHORIZED" });
});

test("admin-context resolver: invalid payload returns INVALID_REQUEST", async ({
  request,
  endpoints,
}) => {
  const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: {},
  });
  expect(response.status()).toBe(400);
  expect(await response.json()).toEqual({ code: "INVALID_REQUEST" });
});

test("admin-context resolver: invalid token returns ADMIN_CONTEXT_INVALID", async ({
  request,
  endpoints,
}) => {
  const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: { accessToken: "invalid", requestId: randomUUID() },
  });
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ code: "ADMIN_CONTEXT_INVALID" });
});

for (const [service, port] of Object.entries({
  apps: 11001,
  audit: 11033,
  iam: 11010,
  media: 11007,
  notifications: 11021,
  project: 11009,
  "workflow-control": 11032,
})) {
  test(`${service}: healthz and root route are available after readiness`, async ({ request }) => {
    const health = await request.get(`http://127.0.0.1:${port}/healthz`);
    expect(health.status()).toBe(200);
    expect(await health.json()).toMatchObject({ status: "ok", service });
    const root = await request.get(`http://127.0.0.1:${port}/`);
    expect(root.status()).toBe(200);
    expect(await root.json()).toMatchObject({ status: "ok", service });
  });
}

test("conductor: readiness and rejection without operator credential", async ({ request }) => {
  const ready = await request.get("http://127.0.0.1:11031/readyz");
  expect(ready.status()).toBe(200);
  expect(await ready.json()).toEqual({ ready: true });
  const response = await request.get("http://127.0.0.1:11031/control/v1/protocol");
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ code: "UNAUTHORIZED" });
});

test("conductor: operator credential opens the control protocol", async ({
  request,
  endpoints,
}) => {
  const response = await request.get("http://127.0.0.1:11031/control/v1/protocol", {
    headers: { authorization: `Bearer ${endpoints.conductorToken}` },
  });
  expect(response.status()).toBe(200);
  const protocol = await response.json();
  expect(protocol.sdkVersion).toBe("4.27.6");
  expect(protocol.commands).toContainEqual({ type: "list_workflows", read: true });
});
