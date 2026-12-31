import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "../../fixtures/api.js";
import { query } from "../../fixtures/database.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-zx11",
    aspect: "tenant-isolation",
    title: "admin-context: confirmed tenant and catalog fingerprint, foreign project rejected",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const outsider = await session(request, endpoints);
    const resolve = (token: string) =>
      request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
        headers: { authorization: `Bearer ${endpoints.resolverToken}` },
        data: {
          accessToken: token,
          organizationId: owner.organizationId,
          projectName: owner.project.name,
          requestId: randomUUID(),
        },
      });
    const response = await resolve(owner.token);
    expect(response.status()).toBe(200);
    const envelope = await response.json();
    expect(envelope.catalogFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(envelope.result.user.email).toBe(owner.user.email);
    expect(envelope.result.project).toEqual({
      id: expect.any(String),
      name: owner.project.name,
      displayName: owner.project.displayName,
      organizationId: envelope.result.organizationId,
    });
    expect(envelope.result.isOrganizationOwner).toBe(true);
    expect(Object.keys(envelope).sort()).toEqual(["catalogFingerprint", "result"]);
    const denied = await resolve(outsider.token);
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toEqual({ code: "ADMIN_CONTEXT_SCOPE_INVALID" });
  },
);

zaytraTest(
  {
    sc: ["SC-7zr9", "SC-7zrl"],
    aspect: "auth-forbidden",
    title: "bootstrap does not expand the tenant context",
  },
  async ({ request, endpoints }) => {
    // Four separate CLI processes load the platform from source on a shared runner.
    test.setTimeout(90_000);
    const owner = await session(request, endpoints);
    const resolve = async () => {
      const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
        headers: { authorization: `Bearer ${endpoints.resolverToken}` },
        data: {
          accessToken: owner.token,
          organizationId: owner.organizationId,
          requestId: randomUUID(),
        },
      });
      expect(response.status()).toBe(200);
      return (await response.json()).result;
    };
    const before = await resolve();
    const [account] = await query(
      endpoints.databases.business,
      `SELECT id FROM iam.platform_identity WHERE email=$1 AND NOT email_verified`,
      [owner.user.email],
    );
    const run = (operatorId: string) =>
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--conditions=zaytra-source",
          "packages/cli/src/cli.ts",
          "iam",
          "bootstrap-owner",
          "--user-id",
          owner.user.id,
        ],
        {
          env: { ...process.env, IAM_OPERATOR_ID: operatorId },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    expect(() => run("  ")).toThrow(/IAM_OPERATOR_ID/);
    expect(() => run("operator-a")).toThrow(/Owner bootstrap denied/);
    await query(
      endpoints.databases.business,
      "UPDATE iam.auth_user SET email_verified=true WHERE id=$1",
      [account.id],
    );
    expect(run("operator-a")).toContain("Instance Owner assigned");
    expect(() => run("operator-b")).toThrow(/Owner bootstrap denied/);
    expect(await resolve()).toEqual(before);
    expect(
      await query(
        endpoints.databases.business,
        "SELECT bootstrap_actor, bootstrap_user FROM iam.operator_state",
        [],
      ),
    ).toEqual([{ bootstrap_actor: "operator-a", bootstrap_user: account.id }]);
  },
);
