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
