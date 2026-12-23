import { standPort } from "../../fixtures/stand.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

for (const [service, port] of Object.entries({
  apps: 11001,
  audit: 11033,
  iam: 11010,
  media: 11007,
  notifications: 11021,
})) {
  zaytraTest(
    {
      sc: "SC-zx22",
      aspect: "happy-path",
      title: `${service}: healthz and root route are available after readiness`,
    },
    async ({ request }) => {
      const health = await request.get(`http://127.0.0.1:${standPort(port)}/healthz`);
      expect(health.status()).toBe(200);
      expect(await health.json()).toMatchObject({ status: "ok", service });
      const root = await request.get(`http://127.0.0.1:${standPort(port)}/`);
      expect(root.status()).toBe(200);
      expect(await root.json()).toMatchObject({ status: "ok", service });
    },
  );
}

zaytraTest(
  {
    sc: "SC-zx23",
    aspects: ["happy-path", "auth-forbidden"],
    title: "Conductor exposes health checks without the operator API",
  },
  async ({ request }) => {
    const base = `http://127.0.0.1:${standPort(11031)}`;
    const ready = await request.get(base + "/readyz");
    expect(ready.status()).toBe(200);
    expect(await ready.json()).toEqual({ ready: true });
    expect(await (await request.get(base + "/healthz")).json()).toEqual({
      status: "ok",
      service: "workflow-control",
    });
    expect((await request.get(base + "/control/v1/protocol")).status()).toBe(404);
    expect((await request.post(base + "/control/v1/commands", { data: {} })).status()).toBe(404);
  },
);
