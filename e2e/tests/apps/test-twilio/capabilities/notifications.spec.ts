import { randomUUID } from "node:crypto";
import { query, workflowHistory } from "../../../../fixtures/database.js";
import { installProvider, startHeadlessDelivery } from "../../../../fixtures/delivery.js";
import {
  expect,
  httpRequest,
  recordCapabilityExecution,
  zaytraTest,
} from "../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../fixtures/workflows.js";
zaytraTest(
  {
    sc: "SC-d9s6",
    surface: "app:test-twilio:notifications.deliver",
    workflow: "apps.test-twilio.install",
    aspects: ["idempotency", "tenant-isolation"],
    title: "Notifications → Apps: SMS delivered once, outbox isolated per project",
  },
  async ({ request, endpoints }) => {
    const provider = await installProvider(request, endpoints, "test-twilio");
    const { projectId, organizationId } = provider;
    await finishedWorkflows(
      endpoints.databases.zaytra_dbos,
      { organizationId },
      "apps.test-twilio.install",
    );
    const phone = "+12025550123";
    const params = {
      projectId,
      organizationId,
      key: "iam.auth.login_code",
      channel: "SMS",
      recipient: { phone, locale: "en" },
      locale: "en",
      idempotencyKey: randomUUID(),
    };
    const call = async (action: string, params: unknown, callerService: string) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
        data: { action, params, callerService },
      });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()).result;
    };
    const first = await call("notifications.sendTest", params, "notifications");
    expect(first.accepted).toBe(true);
    expect(await call("notifications.sendTest", params, "notifications")).toEqual(first);
    await expect
      .poll(
        async () =>
          (
            await call(
              "apps.executeCapability",
              {
                projectId,
                capability: "notifications",
                operation: "getCapabilities",
                input: { includeMessages: true, to: phone },
              },
              "notifications",
            )
          ).data.messages,
        { timeout: 20000 },
      )
      .toEqual([
        expect.objectContaining({
          projectId,
          to: phone,
          text: expect.stringMatching(/^[0-9a-f-]{36} is your sign-in code for Migration\.$/u),
        }),
      ]);
    // The actual authentication workflow starts at IAM, includes an outbox lease and
    // a sealed last-hop delivery. The test provider only reports redacted messages.
    const { steps, headers } = await startHeadlessDelivery(
      request,
      endpoints,
      provider,
      "phone_otp",
    );
    const destination = "+12025550124";
    const sent = await httpRequest(
      request,
      steps + "/phone-otp/send",
      "/auth/applications/{applicationId}/headless/v1/transactions/{transaction}/phone-otp/send",
      { method: "POST", headers, data: { phoneNumber: destination } },
    );
    expect(sent.status()).toBe(200);
    expect((await sent.json()).status).toBe("otp_sent");
    await expect
      .poll(
        async () =>
          (
            await call(
              "apps.executeCapability",
              {
                projectId,
                capability: "notifications",
                operation: "getCapabilities",
                input: { includeMessages: true, to: destination },
              },
              "notifications",
            )
          ).data.messages,
        { timeout: 30000 },
      )
      .toEqual([expect.objectContaining({ projectId, to: destination, text: "[code delivered]" })]);
    await expect
      .poll(
        async () =>
          (
            await query(
              endpoints.databases.business,
              "SELECT count(*)::int AS n FROM iam.auth_delivery WHERE project_id=$1",
              [projectId],
            )
          )[0].n,
      )
      .toBe(0);
    const [disclosure] = await query(
      endpoints.databases.zaytra_dbos,
      `
    SELECT count(*) FILTER (WHERE w.attributes->>'zaytraOperation'='iam.authDelivery')::int AS attempts,
      bool_or(concat_ws(' ',w.inputs,w.output,w.error,o.output,o.error) ~ '(^|[^0-9])[0-9]{6} is your sign-in code') AS exposed
    FROM ${workflowHistory} w LEFT JOIN dbos.operation_outputs o USING (workflow_uuid)
    WHERE w.attributes->>'zaytraOperation' IN ('iam.authDelivery','notifications.enqueue','notifications.deliver','notifications.deliverProvider')`,
    );
    expect(disclosure.attempts).toBeGreaterThan(0);
    expect(disclosure.exposed).toBe(false);
    recordCapabilityExecution({
      app: "test-twilio",
      capability: "notifications",
      operation: "deliver",
      ok: true,
    });
    const { projectId: otherProject } = await installProvider(request, endpoints, "test-twilio");
    expect(
      (
        await call(
          "apps.executeCapability",
          {
            projectId: otherProject,
            capability: "notifications",
            operation: "getCapabilities",
            input: { includeMessages: true, to: phone },
          },
          "notifications",
        )
      ).data.messages,
    ).toEqual([]);
  },
);
