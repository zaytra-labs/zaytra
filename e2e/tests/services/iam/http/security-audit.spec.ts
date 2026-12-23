import { test } from "../../../../fixtures/api.js";
import { query } from "../../../../fixtures/database.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-s7rc",
    surface: "POST /auth/platform/oauth2/token",
    aspect: "recovery",
    title: "Audit confirms the IAM grant independently of the completed token response",
  },
  async ({ request, endpoints }) => {
    // Include a second scheduler tick if the first lands inside the commit margin.
    test.setTimeout(150_000);
    const database = endpoints.databases.business;
    const auth = await platformOAuth(request, endpoints.iam);
    const [{ since }] = await query(database, "SELECT clock_timestamp()::text AS since");
    await auth.register();
    const grants = await query(
      database,
      `
      SELECT a.instance_id, a.outcome, a.organization_id, c.event_id
      FROM audit.iam_security_attempts a
      JOIN audit.iam_security_changes c USING (instance_id, attempt_id)
      WHERE a.mode = 'platform' AND a.action = 'oauth_exchange' AND a.started_at >= $1
        AND c.action = 'grant_issued'`,
      [since],
    );
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ outcome: "success", organization_id: null });
    await expect
      .poll(
        async () =>
          query(
            database,
            `
        SELECT outcome, resolved_at IS NOT NULL AS confirmed
        FROM audit.iam_security_changes WHERE instance_id = $1 AND event_id = $2`,
            [grants[0].instance_id, grants[0].event_id],
          ),
        { timeout: 130_000, intervals: [1000, 3000, 5000] },
      )
      .toEqual([{ outcome: "committed", confirmed: true }]);
  },
);
