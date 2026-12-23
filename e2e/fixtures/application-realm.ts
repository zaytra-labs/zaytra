import type { APIRequestContext } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { testSmtp } from "../../services/iam/src/__tests__/support/smtp.js";
import {
  ApplicationAuthMethodCapability as Capability,
  ApplicationCreateDocument,
  ApplicationRegistrationMode,
  ApplicationUpdateDocument,
  MigrationNotificationChannelDocument,
  MigrationSmtpConfigurationDocument,
  NotificationChannel,
  SmtpConfigurationProvider,
  SmtpConfigurationSecurity,
  type ApplicationUpdateInput,
} from "../codegen/graphql.js";
import { expect } from "./api.js";
import { installProvider } from "./delivery.js";
import { graphql } from "./graphql.js";
import { session } from "./session.js";
import { httpRequest } from "./testing.js";

interface Endpoints {
  gateway: string;
  iam: string;
}

interface RealmOptions {
  owner?: Awaited<ReturnType<typeof session>>;
  authentication?: ApplicationUpdateInput["authentication"];
  passwordCapabilities?: Capability[];
  /** Further enabled methods, next to the password. */
  methods?: ApplicationUpdateInput["authenticationMethods"];
}

/** The page origin of the client application. Nothing listens on it. */
export const CLIENT_ORIGIN = "http://localhost:13001";
const REDIRECT_URI = CLIENT_ORIGIN + "/callback";
const ROUTE = "/auth/applications/{applicationId}";
export const LOGIN_SCOPE = "openid profile email offline_access";

/** Attempts of different tests never share a rate limit. */
export const endUserIp = () =>
  "2001:db8:" + randomBytes(2).toString("hex") + ":" + randomBytes(2).toString("hex") + "::1";

/** An enabled application realm and the server of its client application. */
export async function applicationRealm(
  request: APIRequestContext,
  endpoints: Endpoints,
  options: RealmOptions = {},
) {
  const owner = options.owner ?? (await session(request, endpoints));
  const { organizationId } = owner;
  const created = (
    await graphql(
      request,
      endpoints.gateway,
      ApplicationCreateDocument,
      { input: { organizationId, name: "realm-" + randomUUID(), displayName: "Realm" } },
      owner.headers,
    )
  ).applicationCreate;
  expect(created.userErrors).toEqual([]);
  const app = created.application!;
  const update = async (operations: ApplicationUpdateInput) =>
    (
      await graphql(
        request,
        endpoints.gateway,
        ApplicationUpdateDocument,
        { organizationId, applicationId: app.id, operations },
        owner.headers,
      )
    ).applicationUpdate;
  const apply = async (operations: ApplicationUpdateInput) => {
    const result = await update(operations);
    expect(result.userErrors).toEqual([]);
    expect(result.operationResults.every(({ applied }) => applied)).toBe(true);
    return result;
  };
  const configured = await apply({
    authentication: {
      redirectUris: [REDIRECT_URI],
      registrationMode: ApplicationRegistrationMode.Open,
      emailVerificationRequired: false,
      ...options.authentication,
    },
  });
  await apply({
    authenticationMethods: [
      {
        methodId: "password",
        enabledCapabilities: options.passwordCapabilities ?? [Capability.SignIn, Capability.SignUp],
      },
      ...(options.methods ?? []),
    ],
  });
  await apply({ authenticationRealmEnabled: true });

  const { oauthClient, clientSecret } = configured.operationResults.find(
    (result) => result.oauthClient,
  )!;
  const { clientId } = oauthClient!;
  expect(Boolean(clientSecret)).toBe(true);
  const issuer = app.auth.protocolUrls.issuer;
  const applicationId = new URL(issuer).pathname.split("/").at(-1)!;
  const resource = "urn:zaytra:application:" + applicationId;
  const clientHeaders = {
    authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
  };
  const headers = {
    ...clientHeaders,
    "zaytra-end-user-ip": endUserIp(),
    "zaytra-end-user-agent": "Zaytra E2E",
  };
  type Headers = Record<string, string>;

  /** `route` is the OpenAPI template of `path`, when it has parameters. */
  const get = (path: string, extra: Headers = {}) =>
    httpRequest(request, issuer + path, ROUTE + path, { headers: { ...headers, ...extra } });
  const post = (path: string, data: object, requestHeaders: Headers = headers, route = path) =>
    httpRequest(request, issuer + path, ROUTE + route, {
      method: "POST",
      headers: requestHeaders,
      data,
    });
  const authorization = (scope = LOGIN_SCOPE) => {
    const verifier = randomBytes(32).toString("base64url");
    return {
      verifier,
      fields: {
        resource,
        redirect_uri: REDIRECT_URI,
        scope,
        state: randomUUID(),
        nonce: randomUUID(),
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
      },
    };
  };
  const start = async (scope?: string) => {
    const { verifier, fields } = authorization(scope);
    const response = await post("/headless/v1/transactions", fields);
    expect(response.status()).toBe(201);
    const { transaction_id } = await response.json();
    return { id: transaction_id as string, verifier, state: fields.state };
  };
  const step = (transaction: string, name: string, data: object, extra: Headers = {}) =>
    post(
      `/headless/v1/transactions/${transaction}/${name}`,
      data,
      { ...headers, ...extra },
      `/headless/v1/transactions/{transaction}/${name}`,
    );
  const token = (form: Record<string, string>, requestHeaders: Headers = clientHeaders) =>
    httpRequest(request, issuer + "/oauth2/token", ROUTE + "/oauth2/token", {
      method: "POST",
      headers: requestHeaders,
      form: { resource, ...form },
    });
  const exchange = (code: string, verifier: string, requestHeaders?: Headers) =>
    token(
      {
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: REDIRECT_URI,
      },
      requestHeaders,
    );
  const refresh = (refreshToken: string) =>
    token({ grant_type: "refresh_token", refresh_token: refreshToken });
  const userInfo = (accessToken: string) =>
    httpRequest(request, issuer + "/oauth2/userinfo", ROUTE + "/oauth2/userinfo", {
      headers: { authorization: "Bearer " + accessToken },
    });
  const newUser = () => ({
    email: `user-${randomUUID()}@example.test`,
    password: "Realm!" + randomUUID(),
  });
  type Credentials = ReturnType<typeof newUser>;

  /** Runs one password step in its own transaction and returns the code it issued. */
  const authenticate = async (
    action: "sign-in" | "sign-up",
    { email, password }: Credentials,
    scope?: string,
  ) => {
    const transaction = await start(scope);
    const response = await step(transaction.id, "password/" + action, {
      email,
      password,
      ...(action === "sign-up" ? { firstName: "Ada" } : {}),
    });
    expect(response.status()).toBe(200);
    const result = await response.json();
    expect(result.status).toBe("completed");
    return { ...transaction, code: result.code as string, result };
  };
  const tokens = async (
    action: "sign-in" | "sign-up",
    credentials: Credentials,
    scope?: string,
  ) => {
    const { code, verifier } = await authenticate(action, credentials, scope);
    const response = await exchange(code, verifier);
    expect(response.status()).toBe(200);
    return (await response.json()) as {
      access_token: string;
      refresh_token: string;
      id_token: string;
    };
  };
  /** A request of a signed-in user to the account API. */
  const account = (path: string, accessToken: string, data?: object) => {
    const extra = { "zaytra-end-user-access-token": accessToken };
    const target = "/headless/v1/account/" + path;
    return data ? post(target, data, { ...headers, ...extra }) : get(target, extra);
  };

  return {
    owner,
    app,
    applicationId,
    issuer,
    clientId,
    clientHeaders,
    headers,
    update,
    apply,
    get,
    post,
    authorization,
    start,
    step,
    exchange,
    refresh,
    userInfo,
    newUser,
    authenticate,
    tokens,
    account,
  };
}

export type ApplicationRealm = Awaited<ReturnType<typeof applicationRealm>>;

/** A realm whose messages go through the SMTP App of a project to the given local sink. */
export async function mailingRealm(
  request: APIRequestContext,
  endpoints: Endpoints & { resolverToken: string },
  smtp: Awaited<ReturnType<typeof testSmtp>>,
  options: Omit<RealmOptions, "owner"> = {},
) {
  const { owner, projectId } = await installProvider(request, endpoints, "zaytra-smtp");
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
      owner.headers,
    )
  ).smtpConfigurationCreate;
  expect(created.userErrors).toEqual([]);
  const templates = {
    emailVerificationTemplateId: "iam.auth.email_verification",
    passwordResetTemplateId: "iam.auth.password_reset",
    emailOtpSignInTemplateId: "iam.auth.login_code",
  };
  const channels = Object.values(templates).map((key) => ({
    values: {
      key,
      channel: NotificationChannel.Email,
      enabled: true,
      senderEmail: "project@example.test",
    },
  }));
  const configured = (
    await graphql(
      request,
      endpoints.gateway,
      MigrationNotificationChannelDocument,
      { operations: { channels } },
      owner.headers,
    )
  ).notificationConfigurationUpdate;
  expect(configured.userErrors).toEqual([]);
  const realm = await applicationRealm(request, endpoints, {
    ...options,
    owner,
    authentication: {
      ...options.authentication,
      emailDelivery: { transportProfile: "notifications", senderIdentity: projectId, ...templates },
    },
  });
  const messages = (email: string) =>
    smtp.mail.filter(({ recipient }) => recipient.includes(email));
  /** The text of message number `count` to the address. Delivery is asynchronous. */
  const message = async (email: string, count = 1) => {
    await expect.poll(() => messages(email).length, { timeout: 25_000 }).toBe(count);
    return messages(email).at(-1)!.text;
  };
  const link = async (email: string, count?: number) => {
    const url = (await message(email, count)).match(/https?:\/\/[^\s"<]+/u)?.[0];
    if (!url) {
      throw new Error("The message has no link");
    }
    return new URL(url);
  };
  return { ...realm, projectId, messages, message, link };
}
