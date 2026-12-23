import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { testSmtp } from "../../../../../services/iam/src/__tests__/support/smtp.js";
import {
  MigrationNotificationChannelDocument,
  MigrationSmtpConfigurationDocument,
  NotificationChannel,
  SmtpConfigurationProvider,
  SmtpConfigurationSecurity,
} from "../../../../codegen/graphql.js";
import { test } from "../../../../fixtures/api.js";
import { query, workflowHistory } from "../../../../fixtures/database.js";
import { installProvider, startHeadlessDelivery } from "../../../../fixtures/delivery.js";
import { graphql } from "../../../../fixtures/graphql.js";
import {
  expect,
  httpRequest,
  recordCapabilityExecution,
  zaytraTest,
} from "../../../../fixtures/testing.js";

/** Installs the SMTP App with an active connection to the local sink. */
async function installSmtp(
  request: APIRequestContext,
  endpoints: Parameters<typeof installProvider>[1],
  smtp: Awaited<ReturnType<typeof testSmtp>>,
) {
  const provider = await installProvider(request, endpoints, "zaytra-smtp");
  const created = (
    await graphql(
      request,
      endpoints.gateway,
      MigrationSmtpConfigurationDocument,
      {
        input: {
          displayName: "Local delivery sink",
          provider: SmtpConfigurationProvider.Custom,
          host: "127.0.0.1",
          port: Number(new URL(smtp.env.IAM_PLATFORM_SMTP_URL).port),
          security: SmtpConfigurationSecurity.None,
        },
      },
      provider.owner.headers,
    )
  ).smtpConfigurationCreate;
  expect(created.userErrors).toEqual([]);
  expect(created.smtpConfiguration?.status).toBe("ACTIVE");
  return provider;
}

zaytraTest(
  {
    sc: ["SC-d7p7", "SC-d7p9"],
    surface: "app:zaytra-smtp:notifications.deliver",
    aspect: "recovery",
    title:
      "Application verification retries through project SMTP with a single-use link and redacted history",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const smtp = await testSmtp();
    try {
      const provider = await installSmtp(request, endpoints, smtp);
      const { owner, projectId } = provider;
      const configured = (
        await graphql(
          request,
          endpoints.gateway,
          MigrationNotificationChannelDocument,
          {
            operations: {
              channels: [
                {
                  values: {
                    channel: NotificationChannel.Email,
                    enabled: true,
                    key: "iam.auth.email_verification",
                    senderEmail: "project@example.test",
                  },
                },
              ],
            },
          },
          owner.headers,
        )
      ).notificationConfigurationUpdate;
      expect(configured.userErrors).toEqual([]);
      expect(configured.operationResults).toEqual([{ applied: true, errors: [] }]);
      const { steps, headers, issuer } = await startHeadlessDelivery(
        request,
        endpoints,
        provider,
        "password",
      );
      const email = "verify-" + randomUUID() + "@example.test";
      const password = "Migration!" + randomUUID();
      smtp.failOnce();
      const verify_uri = "http://localhost:13001/verified";
      const signup = await httpRequest(
        request,
        steps + "/password/sign-up",
        "/auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-up",
        {
          method: "POST",
          headers,
          data: { email, password, firstName: "Application", verify_uri },
        },
      );
      expect(signup.status()).toBe(200);
      expect((await signup.json()).status).toBe("verification_required");
      await expect.poll(() => smtp.mail.length, { timeout: 25_000 }).toBe(2);
      const links = smtp.mail.map((message) => message.text.match(/https?:\/\/[^\s"<]+/u)?.[0]);
      const url = links[0] ? new URL(links[0]) : null;
      const token = url?.searchParams.get("token");
      if (
        !url ||
        !token ||
        url.origin + url.pathname !== issuer + "/headless/v1/email-verification/link"
      ) {
        throw new Error("Missing realm verification link");
      }
      expect(links[0] === links[1]).toBe(true);
      expect(
        smtp.mail[0].id === smtp.mail[1].id && smtp.mail[0].id.endsWith("@example.test>"),
      ).toBe(true);
      expect(smtp.mail.every((message) => message.recipient.includes(email))).toBe(true);
      await expect
        .poll(
          async () =>
            (
              await query(
                endpoints.databases.business,
                "SELECT id FROM iam.auth_delivery WHERE project_id=$1",
                [projectId],
              )
            ).length,
        )
        .toBe(0);
      const rows = await query(
        endpoints.databases.business,
        `
      SELECT d.rendered_content,d.status,d.idempotency_key,a.error_code,a.diagnostics,
             o.data_snapshot,o.source_idempotency_key
      FROM notifications.notification_deliveries d
      JOIN notifications.notification_occurrences o ON o.id=d.occurrence_id
      JOIN notifications.notification_delivery_attempts a ON a.delivery_id=d.id
      WHERE d.project_id=$1 AND o.definition_key='iam.auth.email_verification'`,
        [projectId],
      );
      expect(rows.length).toBe(2);
      expect(rows[0].status).toBe("ACCEPTED");
      recordCapabilityExecution({
        app: "zaytra-smtp",
        capability: "notifications",
        operation: "deliver",
        ok: true,
      });
      const history = await query(
        endpoints.databases.zaytra_dbos,
        `
      SELECT w.attributes->>'zaytraOperation' AS operation,w.inputs,w.output,w.error,w.deduplication_id,
             o.output AS step_output,o.error AS step_error
      FROM ${workflowHistory} w LEFT JOIN dbos.operation_outputs o USING (workflow_uuid)
      WHERE w.attributes->>'zaytraOperation' IN (
        'iam.authDelivery','notifications.enqueue','notifications.deliver','notifications.deliverProvider')`,
      );
      expect(history.some((row) => row.operation === "notifications.deliverProvider")).toBe(true);
      for (const suffix of ["?email_verified=true", "?error=invalid_token"]) {
        const response = await request.get(url.href, { maxRedirects: 0 });
        expect(response.status()).toBe(303);
        expect(response.headers().location).toBe(verify_uri + suffix);
      }
      const directory = dirname(process.env.E2E_ENDPOINTS!);
      const logs = readdirSync(directory)
        .filter((name) => name.endsWith(".log"))
        .map((name) => readFileSync(join(directory, name), "utf8"));
      const serialized = JSON.stringify([rows, history, logs]);
      expect(serialized.includes(token) || serialized.includes(password)).toBe(false);
    } finally {
      await smtp.close();
    }
  },
);

zaytraTest(
  {
    sc: "SC-d7pf",
    surface: "app:zaytra-smtp:notifications.deliver",
    aspect: "error",
    title: "an email channel without a sender sends none and the provider refuses the delivery",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const smtp = await testSmtp();
    try {
      const { projectId, organizationId } = await installSmtp(request, endpoints, smtp);
      const call = (action: string, params: object) =>
        request.post(`${endpoints.proxy}/__test/actions/call`, {
          data: { action, callerService: "notifications", params },
        });
      const recipient = `sender-${randomUUID()}@example.test`;
      const response = await call("notifications.sendTest", {
        projectId,
        organizationId,
        key: "iam.auth.login_code",
        channel: "EMAIL",
        recipient: { email: recipient },
        idempotencyKey: randomUUID(),
      });
      expect(response.status(), await response.text()).toBe(200);
      const inputs = async () =>
        (
          await query(
            endpoints.databases.zaytra_dbos,
            `SELECT inputs FROM ${workflowHistory} w
             WHERE attributes->>'zaytraOperation' = 'notifications.deliverProvider'
               AND strpos(inputs, $1) > 0`,
            [recipient],
          )
        ).map((row) => row.inputs as string);
      await expect.poll(async () => (await inputs()).length, { timeout: 25_000 }).toBe(1);
      // The stored format writes an absent value as null.
      expect((await inputs())[0]).toContain('"from":null');
      const attempts = async () =>
        (
          await query(
            endpoints.databases.business,
            `SELECT a.status FROM notifications.notification_delivery_attempts a
             JOIN notifications.notification_deliveries d ON d.id = a.delivery_id
             WHERE d.project_id = $1`,
            [projectId],
          )
        ).map(({ status }) => status);
      await expect.poll(attempts, { timeout: 25_000 }).toEqual(["FAILED"]);

      // The same delivery asked of the provider directly names the missing configuration.
      const deliveryId = randomUUID();
      const refused = await call("apps.executeCapability", {
        projectId,
        capability: "notifications",
        operation: "deliver",
        input: {
          channel: "EMAIL",
          deliveryId,
          idempotencyKey: deliveryId,
          projectId,
          notificationKey: "iam.auth.login_code",
          correlationId: deliveryId,
          metadata: {},
          to: [{ email: recipient }],
          subject: "Sign-in code",
          text: "Your sign-in code",
        },
      });
      expect(refused.status()).toBe(500);
      expect((await refused.json()).error.message).toBe(
        "Email sender must be configured before SMTP delivery",
      );
      recordCapabilityExecution({
        app: "zaytra-smtp",
        capability: "notifications",
        operation: "deliver",
        ok: false,
      });
      expect(smtp.mail).toEqual([]);
    } finally {
      await smtp.close();
    }
  },
);
