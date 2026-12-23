import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import { OrganizationCreateDocument } from "../../codegen/graphql.js";
import { query, workflowHistory } from "../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../fixtures/graphql.js";
import { platformUser } from "../../fixtures/session.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: ["SC-lv41", "SC-m0u1", "SC-oc11"],
    surfaces: ["Mutation.userUpdate", "Mutation.organizationCreate"],
    workflows: ["iam.userUpdateProfile", "iam.organizationCreate"],
    aspects: ["happy-path", "idempotency"],
    title: "a first profile edit and organization need no tenant selection",
  },
  async ({ request, endpoints }) => {
    const { auth, user, token } = await platformUser(request, endpoints);
    const subject = decodeGlobalIdByType(user.id, GlobalIdEntity.User);
    const response = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        'mutation { userUpdate(operations: {profile: {firstName: "Alex"}}) {user {id firstName} userErrors {code}} }',
        {},
        auth,
      )
    ).response;
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { userUpdate: { user: { id: user.id, firstName: "Alex" }, userErrors: [] } },
    });
    const input = { name: "first-" + randomUUID(), displayName: "First" };
    const create = async () =>
      (await graphql(request, endpoints.gateway, OrganizationCreateDocument, { input }, auth))
        .organizationCreate;
    const [first, repeat] = await Promise.all([create(), create()]);
    expect(first.userErrors).toEqual([]);
    expect(first.organization?.id).toBeTruthy();
    expect(repeat.organization?.id).toBe(first.organization!.id);
    expect(repeat.userErrors).toEqual([]);
    const rows = await query(
      endpoints.databases.zaytra_dbos,
      `SELECT w.queue_partition_key, w.attributes, w.inputs, c.scope, c.semantic_key
    FROM ${workflowHistory} w JOIN workflow_runtime.command_window c ON w.workflow_uuid=c.command_id
    WHERE w.attributes->>'zaytraSubject'=$1
      AND w.attributes->>'zaytraOperation' IN ('iam.userUpdateProfile','iam.organizationCreate')
    ORDER BY w.attributes->>'zaytraOperation' `,
      [subject],
    );
    expect(rows.map((row) => row.attributes.zaytraOperation)).toEqual([
      "iam.organizationCreate",
      "iam.userUpdateProfile",
    ]);
    for (const row of rows) {
      recordWorkflowExecution({ workflow: row.attributes.zaytraOperation, ok: true });
    }
    for (const row of rows) {
      expect(row.attributes).toMatchObject({
        zaytraSourceService: "iam",
        zaytraScope: "instance",
        zaytraInstanceId: "e2e",
        zaytraSubject: subject,
        zaytraAuthorization: "account",
      });
      expect(row.attributes).not.toHaveProperty("zaytraOrganizationId");
      expect(row.attributes).not.toHaveProperty("zaytraProjectId");
      expect(row.scope.scope).toEqual({ kind: "instance", instanceId: "e2e" });
      expect(row.scope.authorization).toMatchObject({
        kind: "account",
        subject,
        mode: "TENANT",
        sessionId: expect.any(String),
        admittedAt: expect.any(Number),
        grant: {
          id: expect.any(String),
          scopes: expect.any(Array),
          expiresAt: expect.any(Number),
          expirySource: expect.any(String),
        },
      });
      const serialized = JSON.stringify([row.scope, row.inputs]);
      expect(serialized.includes(token)).toBe(false);
      expect(serialized).not.toMatch(/organizationId|projectId|userId/);
      const target =
        row.attributes.zaytraOperation === "iam.organizationCreate" ? input.name : subject;
      expect(JSON.parse(row.semantic_key).slice(0, 7)).toEqual([
        row.attributes.zaytraOperation,
        "iam",
        "e2e",
        null,
        null,
        subject,
        target,
      ]);
    }
    expect(rows[1].queue_partition_key).toBe(JSON.stringify(["iam", "e2e:user:" + subject]));
  },
);
