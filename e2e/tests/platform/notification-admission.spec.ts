import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { test } from "../../fixtures/api.js";
import { connectDatabase, query, workflowHistory } from "../../fixtures/database.js";
import { installProvider, startHeadlessDelivery } from "../../fixtures/delivery.js";
import { expect, httpRequest, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-nd2a",
    aspect: "auth-forbidden",
    title: "foreign service cannot enqueue an IAM notification",
  },
  async ({ request, endpoints }) => {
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
    const db = await connectDatabase(endpoints.databases.zaytra_dbos);
    try {
      const result = await db.query(
        `SELECT count(*)::int AS count FROM ${workflowHistory} w WHERE inputs LIKE $1`,
        [`%${idempotencyKey}%`],
      );
      expect(result.rows[0].count).toBe(0);
    } finally {
      await db.end();
    }
  },
);

const loginCode = "iam.auth.login_code";
const phone = "+12025550126";

/** Sends a sign-in code of an application through the test SMS provider. */
async function phoneCode(
  request: APIRequestContext,
  endpoints: Parameters<typeof installProvider>[1] & { databases: { business: string } },
  beforeSend: (projectId: string) => Promise<unknown> = async () => undefined,
) {
  const provider = await installProvider(request, endpoints, "test-twilio");
  const { projectId, organizationId } = provider;
  const { steps, headers } = await startHeadlessDelivery(request, endpoints, provider, "phone_otp");
  await beforeSend(projectId);
  const sent = await httpRequest(
    request,
    steps + "/phone-otp/send",
    "/auth/applications/{applicationId}/headless/v1/transactions/{transaction}/phone-otp/send",
    { method: "POST", headers, data: { phoneNumber: phone } },
  );
  expect(sent.status()).toBe(200);
  const deliveries = () =>
    query(
      endpoints.databases.business,
      `SELECT d.id, d.status, o.source_idempotency_key AS reference, o.subject_id AS application
       FROM notifications.notification_deliveries d
       JOIN notifications.notification_occurrences o ON o.id = d.occurrence_id
       WHERE d.project_id = $1`,
      [projectId],
    );
  await expect
    .poll(async () => (await deliveries()).map(({ status }) => status), { timeout: 30_000 })
    .toEqual(["DELIVERED"]);
  const [delivery] = await deliveries();
  return { projectId, organizationId, delivery, deliveries };
}

function actions(request: APIRequestContext, proxy: string) {
  return async (action: string, params: unknown, callerService: string) => {
    const response = await request.post(`${proxy}/__test/actions/call`, {
      data: { action, params, callerService },
    });
    return { status: response.status(), body: await response.json() };
  };
}

zaytraTest(
  {
    sc: "SC-d9s1",
    aspects: ["happy-path", "validation"],
    title: "a literal code or an extra link is rejected before a workflow, a reference is rendered",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90_000);
    const { projectId, organizationId, delivery } = await phoneCode(request, endpoints);
    const history = (value: string) =>
      query(
        endpoints.databases.zaytra_dbos,
        `SELECT attributes->>'zaytraOperation' AS operation, inputs FROM ${workflowHistory} w
         WHERE attributes->>'zaytraOperation' LIKE 'notifications.%' AND inputs LIKE $1`,
        [`%${value}%`],
      );
    // The matching IAM request reached the provider step with the reference in place of the code.
    const rendered = (await history(delivery.reference)).filter(
      ({ operation }) => operation === "notifications.deliverProvider",
    );
    expect(rendered).toHaveLength(1);
    expect(rendered[0].inputs).toContain(`${delivery.reference} is your sign-in code`);

    const call = actions(request, endpoints.proxy);
    const enqueue = (authentication: (reference: string) => Record<string, string>) => {
      const reference = randomUUID();
      const params = {
        key: loginCode,
        projectId,
        organizationId,
        protectedContent: {
          reference,
          realmId: randomUUID(),
          applicationId: delivery.application,
          purpose: "phone_otp",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
        recipients: [{ phone }],
        locale: "en",
        channels: ["SMS"],
        idempotencyKey: reference,
        subject: { type: "applicationAuth", id: delivery.application },
        data: {
          application: { id: delivery.application },
          authentication: authentication(reference),
        },
      };
      return { reference, response: call("notifications.enqueue", params, "iam") };
    };
    for (const authentication of [
      () => ({ reference: "482913" }),
      (reference: string) => ({ reference, link: "https://example.test/sign-in" }),
    ]) {
      const { reference, response } = enqueue(authentication);
      const { status, body } = await response;
      expect(status).toBe(500);
      expect(body.error.message).toBe("INVALID_PROTECTED_NOTIFICATION");
      expect(await history(reference)).toEqual([]);
    }
    // The same request with the expected reference passes the check and starts its workflow.
    const { reference, response } = enqueue((value) => ({ reference: value }));
    expect((await response).status).toBe(200);
    expect(await history(reference)).not.toEqual([]);
  },
);

zaytraTest(
  {
    sc: "SC-d9s2",
    aspects: ["auth-forbidden", "idempotency"],
    title: "a protected reference cannot be sent to another recipient or by another delivery",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90_000);
    const { business } = endpoints.databases;
    const kept = `keep_auth_delivery_${randomUUID().replaceAll("-", "")}`;
    try {
      // A finished delivery releases its content. Keep the bound content of this project to reuse it.
      const { projectId, organizationId, delivery, deliveries } = await phoneCode(
        request,
        endpoints,
        (projectId) =>
          query(
            business,
            `CREATE FUNCTION iam.${kept}() RETURNS trigger LANGUAGE plpgsql AS
               $$ BEGIN RETURN CASE WHEN OLD.project_id = '${projectId}' THEN NULL ELSE OLD END; END $$;
             CREATE TRIGGER ${kept} BEFORE DELETE ON iam.auth_delivery
               FOR EACH ROW EXECUTE FUNCTION iam.${kept}()`,
          ),
      );
      const content = async () =>
        (
          await query(
            business,
            // The binding includes the exact UTC instant. A pg Date discards microseconds.
            `SELECT d.id, d.realm_id, d.purpose,
                    to_char(d.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS expires_at,
                    d.delivery_id, r.application_id
             FROM iam.auth_delivery d JOIN iam.auth_realm r ON r.id = d.realm_id
             WHERE d.project_id = $1`,
            [projectId],
          )
        )[0];
      const bound = await content();
      expect(bound).toMatchObject({ id: delivery.reference, delivery_id: delivery.id });

      const [{ provider_slot_id: installationId }] = await query(
        business,
        "SELECT provider_slot_id FROM notifications.notification_deliveries WHERE id = $1",
        [delivery.id],
      );
      const call = actions(request, endpoints.proxy);
      const protectedContent = {
        reference: bound.id,
        realmId: bound.realm_id,
        applicationId: bound.application_id,
        purpose: bound.purpose,
        expiresAt: bound.expires_at,
      };
      const bind = async (deliveryId: string, recipient: string) => {
        const { status, body } = await call(
          "iam.bindAuthDelivery",
          {
            ...protectedContent,
            projectId,
            organizationId,
            deliveryId,
            recipient,
            notificationKey: loginCode,
            channel: "SMS",
          },
          "notifications",
        );
        expect(status, JSON.stringify(body)).toBe(200);
        return body.result;
      };
      const send = (deliveryId: string, recipient: string) =>
        call(
          "apps.executeCapability",
          {
            projectId,
            capability: "notifications",
            operation: "deliver",
            installationId,
            input: {
              deliveryId,
              idempotencyKey: `${deliveryId}:${installationId}`,
              projectId,
              notificationKey: loginCode,
              correlationId: bound.id,
              metadata: { protectedContent },
              channel: "SMS",
              to: recipient,
              text: `${bound.id} is your sign-in code for Migration.`,
              encoding: "GSM_7",
              segmentCount: 1,
            },
          },
          "notifications",
        );
      const outbox = async (to: string) =>
        (
          await call(
            "apps.executeCapability",
            {
              projectId,
              capability: "notifications",
              operation: "getCapabilities",
              input: { includeMessages: true, to },
            },
            "notifications",
          )
        ).body.result.data.messages;
      // The outbox belongs to one runtime process: a control send shows that it is the one we read.
      const stranger = "+12025550127";
      for (const [deliveryId, recipient] of [
        [randomUUID(), phone],
        [delivery.id, stranger],
      ]) {
        const before = await outbox(recipient);
        expect(await bind(deliveryId, recipient)).toEqual({ accepted: false });
        const { status, body } = await send(deliveryId, recipient);
        expect(status).toBe(500);
        expect(body.error.message).toBe("Protected notification delivery failed");
        expect(await outbox(recipient)).toEqual(before);
      }
      expect(await outbox(stranger)).toEqual([]);
      expect(await content()).toEqual(bound);
      expect(await deliveries()).toEqual([delivery]);

      // The owner of the binding still has it: the same request differs only in the identity.
      expect(await bind(delivery.id, phone)).toEqual({ accepted: true });
      const sent = await outbox(phone);
      expect((await send(delivery.id, phone)).status).toBe(200);
      expect(await outbox(phone)).toHaveLength(sent.length + 1);
    } finally {
      await query(business, `DROP FUNCTION IF EXISTS iam.${kept}() CASCADE`);
    }
  },
);
