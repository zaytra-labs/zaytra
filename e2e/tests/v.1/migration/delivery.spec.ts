import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";
import { graphql } from "../../../fixtures/graphql.js";
import {
  MigrationInstallDocument,
  MigrationInstallationDocument,
} from "../../../codegen/graphql.js";

test("Notifications → Apps: SMS delivered once, outbox isolated per project", async ({
  request,
  endpoints,
}) => {
  const owner = await session(request, endpoints.gateway);
  const installed = (
    await graphql(
      request,
      endpoints.gateway,
      MigrationInstallDocument,
      {
        input: { appCode: "test-twilio" },
      },
      owner.headers,
    )
  ).appsMutation.appInstallationCreate;
  expect(installed.userErrors).toEqual([]);
  await expect
    .poll(
      async () =>
        (
          await graphql(
            request,
            endpoints.gateway,
            MigrationInstallationDocument,
            { id: installed.appInstallation!.id },
            owner.headers,
          )
        ).appsQuery.appInstallation?.status,
      { timeout: 15000 },
    )
    .toBe("ACTIVE");
  const resolved = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: {
      accessToken: owner.token,
      organizationId: owner.organizationId,
      projectName: owner.project.name,
      requestId: randomUUID(),
    },
  });
  expect(resolved.status()).toBe(200);
  const context = (await resolved.json()).result;
  const projectId = context.project.id;
  const organizationId = context.organizationId;
  const phone = "+15555550123";
  const params = {
    projectId,
    organizationId,
    key: "iam.auth.login_code",
    channels: ["SMS"],
    recipients: [{ phone, locale: "en" }],
    locale: "en",
    idempotencyKey: randomUUID(),
    data: { application: { id: randomUUID() }, authentication: { otp: "123456" } },
  };
  const call = async (action: string, params: unknown, callerService: string) => {
    const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
      data: { action, params, callerService },
    });
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()).result;
  };
  const first = await call("notifications.enqueue", params, "iam");
  expect(first.accepted).toBe(true);
  expect(await call("notifications.enqueue", params, "iam")).toEqual(first);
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
        text: "123456 is your sign-in code for Migration.",
      }),
    ]);
  const outsider = await session(request, endpoints.gateway);
  const otherInstall = (
    await graphql(
      request,
      endpoints.gateway,
      MigrationInstallDocument,
      { input: { appCode: "test-twilio" } },
      outsider.headers,
    )
  ).appsMutation.appInstallationCreate;
  expect(otherInstall.userErrors).toEqual([]);
  await expect
    .poll(
      async () =>
        (
          await graphql(
            request,
            endpoints.gateway,
            MigrationInstallationDocument,
            { id: otherInstall.appInstallation!.id },
            outsider.headers,
          )
        ).appsQuery.appInstallation?.status,
      { timeout: 15000 },
    )
    .toBe("ACTIVE");
  const otherResponse = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: {
      accessToken: outsider.token,
      organizationId: outsider.organizationId,
      projectName: outsider.project.name,
      requestId: randomUUID(),
    },
  });
  expect(otherResponse.status()).toBe(200);
  const otherProject = (await otherResponse.json()).result.project.id;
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
});
