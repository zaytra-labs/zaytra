import { print } from "graphql";
import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";
import { graphql } from "../../../fixtures/graphql.js";
import {
  MigrationSmtpPresetsDocument,
  MigrationInstallDocument,
  MigrationInstallationDocument,
} from "../../../codegen/graphql.js";

test("Apps ingress: App subgraph via gateway and closed direct routes", async ({
  request,
  endpoints,
}) => {
  const owner = await session(request, endpoints.gateway);
  const installed = (
    await graphql(
      request,
      endpoints.gateway,
      MigrationInstallDocument,
      { input: { appCode: "zaytra-smtp" } },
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
  const presets = await graphql(
    request,
    endpoints.gateway,
    MigrationSmtpPresetsDocument,
    {},
    owner.headers,
  );
  expect(presets.smtpAppQuery.smtpProviderPresets).toEqual([
    { provider: "SENDGRID", label: "SendGrid", port: 587, security: "STARTTLS" },
    {
      provider: "MAILCHIMP_TRANSACTIONAL",
      label: "Mailchimp Transactional",
      port: 587,
      security: "STARTTLS",
    },
    { provider: "GOOGLE_WORKSPACE", label: "Google Workspace", port: 587, security: "STARTTLS" },
    { provider: "CUSTOM", label: "Custom SMTP", port: 587, security: "STARTTLS" },
  ]);
  const direct = await request.post("http://127.0.0.1:11022/subgraphs/zaytra-smtp/graphql", {
    headers: owner.headers,
    data: { query: print(MigrationSmtpPresetsDocument) },
  });
  expect(direct.status(), await direct.text()).toBe(401);
  const unknown = await request.post("http://127.0.0.1:11022/subgraphs/missing/graphql", {
    data: { query: print(MigrationSmtpPresetsDocument) },
  });
  expect(unknown.status()).toBe(503);
  expect(await unknown.json()).toEqual({
    code: "APP_SUBGRAPH_NOT_READY",
    appCode: "missing",
    surface: "admin",
  });
  expect((await request.get("http://127.0.0.1:11096/healthz")).status()).toBe(200);
  const publicResponse = await request.get(
    `http://127.0.0.1:11096/apps/zaytra-smtp/${installed.appInstallation!.id}/invalid/`,
  );
  expect(publicResponse.status()).toBe(404);
});
