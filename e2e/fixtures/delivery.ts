import type { APIRequestContext } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  ApplicationAuthMethodCapability,
  ApplicationCreateDocument,
  ApplicationRegistrationMode,
  ApplicationUpdateDocument,
  MigrationInstallDocument,
  MigrationInstallationDocument,
} from "../codegen/graphql.js";
import { graphql } from "./graphql.js";
import { session } from "./session.js";
import { expect, httpRequest } from "./testing.js";

type DeliveryEndpoints = { gateway: string; iam: string; resolverToken: string };

export async function installProvider(
  request: APIRequestContext,
  endpoints: DeliveryEndpoints,
  appCode: "test-twilio" | "zaytra-smtp",
  tenant?: Awaited<ReturnType<typeof session>>,
) {
  const owner = tenant ?? (await session(request, endpoints));
  const installed = (
    await graphql(
      request,
      endpoints.gateway,
      MigrationInstallDocument,
      {
        input: { appCode },
      },
      owner.headers,
    )
  ).appInstallationCreate;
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
        ).appInstallation?.status,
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
  const projectId: string = context.project.id;
  const organizationId: string = context.organizationId;
  return { owner, projectId, organizationId, installationId: installed.appInstallation!.id };
}

export async function startHeadlessDelivery(
  request: APIRequestContext,
  endpoints: DeliveryEndpoints,
  provider: Awaited<ReturnType<typeof installProvider>>,
  methodId: "phone_otp" | "password",
) {
  const { owner, projectId } = provider;
  const verification = methodId === "password";
  const created = (
    await graphql(
      request,
      endpoints.gateway,
      ApplicationCreateDocument,
      {
        input: {
          organizationId: owner.organizationId,
          name: "delivery-" + owner.suffix,
          displayName: "Delivery realm",
        },
      },
      owner.headers,
    )
  ).applicationCreate;
  expect(created.userErrors).toEqual([]);
  const app = created.application!;
  const redirectUri = "http://localhost:13001/callback";
  const update = async (operations: import("../codegen/graphql.js").ApplicationUpdateInput) => {
    const result = (
      await graphql(
        request,
        endpoints.gateway,
        ApplicationUpdateDocument,
        {
          organizationId: owner.organizationId,
          applicationId: app.id,
          operations,
        },
        owner.headers,
      )
    ).applicationUpdate;
    expect(result.userErrors).toEqual([]);
    expect(result.operationResults.flatMap((item) => item.errors)).toEqual([]);
    return result;
  };
  const config = await update({
    authentication: {
      registrationMode: ApplicationRegistrationMode.Open,
      emailVerificationRequired: verification,
      redirectUris: [redirectUri],
      emailDelivery: {
        transportProfile: "notifications",
        senderIdentity: projectId,
        emailVerificationTemplateId: "iam.auth.email_verification",
        passwordResetTemplateId: "iam.auth.password_reset",
        emailOtpSignInTemplateId: "iam.auth.login_code",
      },
    },
  });
  await update({
    authenticationMethods: [
      {
        methodId,
        enabledCapabilities: [
          ApplicationAuthMethodCapability.SignIn,
          ApplicationAuthMethodCapability.SignUp,
        ],
      },
    ],
  });
  await update({ authenticationRealmEnabled: true });
  const clientId = config.operationResults.find((item) => item.oauthClient)!.oauthClient!.clientId;
  const issuer = app.auth.protocolUrls.issuer;
  const clientSecret = config.operationResults.find((item) => item.oauthClient)!.clientSecret;
  expect(Boolean(clientSecret)).toBe(true);
  const headers = {
    authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
    "zaytra-end-user-ip": "203.0.113.11",
    "zaytra-end-user-agent": "Zaytra delivery E2E",
  };
  const started = await httpRequest(
    request,
    issuer + "/headless/v1/transactions",
    "/auth/applications/{applicationId}/headless/v1/transactions",
    {
      method: "POST",
      headers,
      data: {
        scope: "openid profile",
        resource: "urn:zaytra:application:" + new URL(issuer).pathname.split("/").at(-1),
        redirect_uri: redirectUri,
        state: randomUUID(),
        nonce: randomUUID(),
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(randomBytes(32).toString("base64url"))
          .digest("base64url"),
      },
    },
  );
  expect(started.status()).toBe(201);
  const steps = issuer + "/headless/v1/transactions/" + (await started.json()).transaction_id;
  return { issuer, steps, headers };
}
