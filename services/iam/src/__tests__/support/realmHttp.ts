import { auditReceiver } from "./auditReceiver.js";
import { installAuditHealth } from "../../api/http/application-auth/securityAudit.js";
import { seedOrganizationPolicy } from "./organizationPolicy.js";
import { BrokerApplicationAuthAuditAdapter } from "../../infrastructure/audit/BrokerApplicationAuthAuditAdapter.js";
import { opsPlugin } from "../../api/graphql-ops/server.js";
import { adminContextHttpPlugin } from "../../api/http/admin-context/adminContextHttpPlugin.js";
import { platformEmailPlugin } from "../../api/http/platformEmail.js";
import { UserRepository } from "../../repositories/user/UserRepository.js";
import { ProjectRepository } from "../../repositories/project/ProjectRepository.js";
import { OrganizationRepository } from "../../repositories/organization/OrganizationRepository.js";
import { AuthorizationStateReader } from "../../repositories/authorization/AuthorizationStateReader.js";
import { randomBytes, createHash } from "node:crypto";
import { expect } from "@jest/globals";
import Fastify from "fastify";
import { request, type IncomingHttpHeaders } from "node:http";
import { parseSetCookie } from "cookie";
import { consoleLogger, type BrokerCallOptions } from "@zaytra/service-runtime";
import { decodeJwt } from "jose";
import { applicationAuthHttpPlugin } from "../../api/http/application-auth/applicationAuthHttpPlugin.js";
import {
  ADMIN_CLIENT_ID,
  ADMIN_RESOURCE,
  bootstrapPlatform,
} from "../../auth/platformBootstrap.js";
import {
  ACCOUNT_SCOPES,
  ADMIN_SCOPES,
  LOGIN_SCOPES,
  type AccountScope,
} from "../../auth/applicationOAuthPolicy.js";
import { ApplicationAuthLiveStateInvalidationBus } from "../../events/application-auth/index.js";
import { iamTransactions } from "../../infrastructure/db/database.js";
import type { Kernel } from "../../kernel/Kernel.js";
import { AuthSessionRepositoryFactory } from "../../repositories/auth-session/AuthSessionRepository.js";
import { ApplicationUserRepositoryFactory } from "../../repositories/application-user/ApplicationUserRepository.js";
import { ApplicationAuthorizationContextRepository } from "../../repositories/ApplicationAuthorizationContextRepository.js";
import { ApplicationAuthConfigurationRepository } from "../../repositories/ApplicationAuthConfigurationRepository.js";
import { ApplicationAuthAdminMutationRepository } from "../../repositories/ApplicationAuthAdminMutationRepository.js";
import { ApplicationOAuthClientRepository } from "../../repositories/ApplicationOAuthClientRepository.js";
import { ApplicationTokenValidationRepository } from "../../repositories/ApplicationTokenValidationRepository.js";
import {
  ApplicationAuthAuditService,
  type ApplicationAuthAuditEvent,
} from "../../services/ApplicationAuthAuditService.js";
import {
  ApplicationAuthRateLimiter,
  InMemoryApplicationAuthRateLimitAdapter,
} from "../../services/ApplicationAuthRateLimiter.js";
import { ApplicationAuthSecretService } from "../../services/ApplicationAuthSecretService.js";
import { ApplicationTokenValidationService } from "../../services/ApplicationTokenValidationService.js";
import { PlatformEmailVerification } from "../../services/PlatformEmailVerification.js";
import { OAuthClientSecretCodec } from "../../services/OAuthClientSecretCodec.js";
import type { AuthDeliveryPort } from "../../services/AuthDeliveryPort.js";
import { platformSettings, type RealmDatabase } from "./realmDatabase.js";
import { testRealmFactory, testKeyring } from "./realmFactory.js";

export const origin = "https://iam.example.test";
export const random = () => randomBytes(32).toString("base64url");
const pkce = (value: string) => createHash("sha256").update(value).digest("base64url");
const basic = (client: string, secret: string) =>
  "Basic " + Buffer.from(client + ":" + secret).toString("base64");
export interface Client {
  base: string;
  clientId: string;
  authorization: string;
  redirect: string;
  resource: string;
  scope: string;
}
export interface Tokens {
  access_token: string;
  refresh_token: string;
  id_token: string;
  scope: string;
}

interface TestResponse {
  statusCode: number;
  headers: IncomingHttpHeaders;
  cookies: ReturnType<typeof parseSetCookie>[];
  body: string;
  json<T = ReturnType<typeof JSON.parse>>(): T;
}

// Exercise the real network listener and preserve each Set-Cookie field, including
// the deletion cookies. Keep redirects manual so only the fixture follows them.
function httpClient(listener: string) {
  function send({
    method,
    url,
    headers = {},
    payload,
  }: {
    method: "GET" | "POST" | "OPTIONS";
    url: string;
    headers?: Record<string, string>;
    payload?: object | string;
  }): Promise<TestResponse> {
    return new Promise((resolve, reject) => {
      const json = typeof payload === "object";
      const req = request(
        listener,
        {
          method,
          path: url,
          headers: {
            ...(json ? { "content-type": "application/json" } : {}),
            ...headers,
          },
        },
        (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("error", reject);
          res.on("end", () =>
            resolve({
              statusCode: res.statusCode!,
              headers: res.headers,
              body,
              cookies: (res.headers["set-cookie"] ?? []).map((field) => parseSetCookie(field)),
              json: () => JSON.parse(body),
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(json ? JSON.stringify(payload) : payload);
    });
  }
  return { send };
}

export async function realmHttp(
  fixture: RealmDatabase,
  options: {
    required?: boolean;
    settings?: ReturnType<typeof platformSettings>;
    replica?: boolean;
    limits?: InMemoryApplicationAuthRateLimitAdapter;
    delivery?: AuthDeliveryPort;
    keyring?: ReturnType<typeof testKeyring>;
  } = {},
) {
  const db = options.replica ? fixture.second : fixture.db;
  const pool = options.replica ? fixture.replicaPool : fixture.pool;
  const settings = options.settings ?? platformSettings(options.required);
  const realmId = await bootstrapPlatform(db, settings);
  const keyring = options.keyring ?? testKeyring();
  const secrets = new ApplicationAuthSecretService(keyring);
  const events = new ApplicationAuthLiveStateInvalidationBus();
  const receiver = await auditReceiver(fixture.pool);
  type Captured = ApplicationAuthAuditEvent & { transaction?: { source: string; xid: string } };
  const audit: Captured[] = [];
  const auditTransport = {
    reject: (_event: Captured) => false,
    ready: true,
    async call<TResult>(
      name: string,
      params?: unknown,
      callOptions?: BrokerCallOptions,
    ): Promise<TResult> {
      if (name === "audit.iamSecurityReady") {
        if (!this.ready) {
          throw new Error("Audit unavailable");
        }
        return receiver.call<TResult>(name, params, callOptions);
      }
      const { event } = params as { event: Captured };
      if (this.reject(event)) {
        throw new Error("Audit unavailable");
      }
      const receipt = await receiver.call<TResult>(name, params, callOptions);
      audit.push(event);
      return receipt;
    },
  };
  const journal = new BrokerApplicationAuthAuditAdapter(auditTransport, db, "test");
  await journal.assertReady();
  const manager = iamTransactions(db);
  const platformVerification = new PlatformEmailVerification(
    db,
    settings.verificationRequired,
    options.delivery,
  );
  const authRealms = testRealmFactory(db, {
    keyring,
    secrets,
    liveStateInvalidation: events,
    platformVerification,
    ...(options.delivery ? { delivery: options.delivery } : {}),
  });
  const sessions = new AuthSessionRepositoryFactory(db, manager);
  const clients = new ApplicationOAuthClientRepository(db, manager);
  const contexts = new ApplicationAuthorizationContextRepository(db, manager);
  const tokens = new ApplicationTokenValidationRepository(db, manager);
  const validation = new ApplicationTokenValidationService(tokens, events, origin, realmId);
  const kernel = {
    workflow: { instanceId: "test" },
    db,
    authRealms,
    applicationTokenValidation: validation,
    platformEmailVerification: platformVerification,
    applicationAuthSecrets: secrets,
    applicationAuthKeyring: keyring,
    applicationAuthAudit: new ApplicationAuthAuditService(secrets, consoleLogger, journal),
    applicationAuthLiveStateInvalidation: events,
    applicationAuthRateLimiter: new ApplicationAuthRateLimiter(
      options.limits ?? new InMemoryApplicationAuthRateLimitAdapter(),
    ),
    authDelivery: options.delivery ?? {
      available: async () => false,
      enqueue: async () => {
        throw new Error("No mail configured");
      },
    },
    repository: {
      txManager: manager,
      applicationTokenValidation: tokens,
      user: new UserRepository(db, manager),
      project: new ProjectRepository(db, manager),
      organization: new OrganizationRepository(db, manager),
      authorization: new AuthorizationStateReader(db, manager),
      applicationAuthorizationContext: contexts,
      applicationOAuthClient: clients,
      authSession: sessions,
      applicationUser: new ApplicationUserRepositoryFactory(db, manager, events),
    },
    applicationUserLifecycle: { projectionChanged: async () => {} },
  } as unknown as Kernel;
  const app = Fastify();
  installAuditHealth(app, kernel.applicationAuthAudit);
  await app.register(applicationAuthHttpPlugin, { kernel, publicBaseUrl: origin });
  const gatewayKey = random();
  if (settings.ops) {
    await app.register(opsPlugin, { kernel, gatewayKey });
  }
  const serviceToken = random();
  await app.register(adminContextHttpPlugin, { kernel, serviceToken });
  await app.register(platformEmailPlugin, { kernel });
  const platform: Client = {
    base: "/auth/platform",
    clientId: ADMIN_CLIENT_ID,
    resource: ADMIN_RESOURCE,
    authorization: basic(ADMIN_CLIENT_ID, settings.clientSecret),
    redirect: settings.callbackUrls[0]!,
    scope: ADMIN_SCOPES.join(" "),
  };
  async function provision(
    accountScopes: readonly AccountScope[] = ACCOUNT_SCOPES,
  ): Promise<Client> {
    const repository = new ApplicationAuthAdminMutationRepository(db, manager, keyring);
    const id = await repository.allocateApplicationId();
    const {
      rows: [owner],
    } = await pool.query(
      "INSERT INTO iam.organization(name,display_name) VALUES($1,'Test') RETURNING id",
      ["owner-" + id],
    );
    await seedOrganizationPolicy(db, owner.id);
    const clientId = random(),
      secret = random();
    const redirect = "https://app.example.test/callback";
    const { configuration } = await repository.createApplication({
      applicationId: id,
      organizationId: owner.id,
      name: "auth",
      displayName: "App",
      managementMode: "service",
      applicationAuth: {
        clientId,
        clientSecretHash: new OAuthClientSecretCodec().hash(secret),
        accountScopes,
        redirectUri: redirect,
        origin: new URL(redirect).origin,
        defaultLocale: "en",
        emailVerificationRequired: false,
        actorId: "fixture",
      },
    });
    await new ApplicationAuthConfigurationRepository(db, manager, keyring, events).update(id, {
      passwordSignUpEnabled: true,
      passwordSignInEnabled: true,
    });
    return {
      base: "/auth/applications/" + id,
      clientId,
      redirect,
      resource: configuration.resource,
      authorization: basic(clientId, secret),
      scope: [...LOGIN_SCOPES, ...accountScopes].join(" "),
    };
  }
  const close = async () => {
    authRealms.close();
    await app.close();
    await receiver.close();
  };
  const listener = await app.listen({ host: "127.0.0.1", port: 0 });
  return {
    app: httpClient(listener),
    listener,
    serviceToken,
    gatewayKey,
    resolve: (
      accessToken: string,
      selection: { organizationId?: string; projectName?: string } = {},
    ) =>
      httpClient(listener).send({
        method: "POST",
        url: "/internal/admin-context/resolve",
        headers: { authorization: "Bearer " + serviceToken },
        payload: { requestId: random(), accessToken, ...selection },
      }),
    kernel,
    auditTransport,
    audit,
    realmId,
    platform,
    provision,
    contexts,
    clients,
    close,
  };
}

export type AuthServer = Awaited<ReturnType<typeof realmHttp>>;

// Each simulated server session represents a different end-user address.
// Requests within that session still share the real IP and identity buckets.
let address = 1;
export function oauth(app: ReturnType<typeof httpClient>, client: Client) {
  const { base, authorization, resource, redirect } = client;
  const issuer = origin + base;
  const serverHeaders = {
    authorization,
    "zaytra-end-user-ip": "192.0.2." + address++,
    "zaytra-end-user-agent": "IAM test BFF",
  };
  const headless = (
    path: string,
    body?: object,
    token?: string,
    headers: Record<string, string> = {},
  ) =>
    app.send({
      method: body ? "POST" : "GET",
      url: base + "/headless/v1" + path,
      headers: {
        ...serverHeaders,
        ...(token ? { "zaytra-end-user-access-token": token } : {}),
        ...headers,
      },
      ...(body ? { payload: body } : {}),
    });
  const protocol = (
    path: string,
    form: Record<string, string>,
    headers: Record<string, string> = {},
  ) =>
    app.send({
      method: "POST",
      url: base + "/oauth2/" + path,
      headers: {
        ...(path === "token" ? serverHeaders : { authorization }),
        "content-type": "application/x-www-form-urlencoded",
        ...headers,
      },
      payload: new URLSearchParams(form).toString(),
    });
  const refresh = (token: string) =>
    protocol("token", { grant_type: "refresh_token", refresh_token: token, resource });
  const startFields = (scope = client.scope) => {
    const verifier = random();
    const fields = {
      redirect_uri: redirect,
      resource,
      state: random(),
      nonce: random(),
      scope,
      code_challenge: pkce(verifier),
      code_challenge_method: "S256",
    };
    return { verifier, fields };
  };
  async function start(scope?: string) {
    const { fields, verifier } = startFields(scope);
    const response = await headless("/transactions", fields);
    expect(response.statusCode).toBe(201);
    expect(response.json().expires_in).toBe(600);
    return { verifier, fields, id: response.json().transaction_id as string };
  }
  const step = (id: string, name: string, body: object) =>
    headless("/transactions/" + id + "/" + name, body);
  const exchange = (code: string, verifier: string) =>
    protocol("token", {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
      resource,
    });
  const tokens = async (code: string, verifier: string) => {
    const response = await exchange(code, verifier);
    expect(response.statusCode).toBe(200);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(response.headers["set-auth-token"]).toBeUndefined();
    const result = response.json<Tokens>();
    expect(decodeJwt(result.access_token)).toMatchObject({
      iss: issuer,
      aud: resource,
      azp: client.clientId,
    });
    return result;
  };
  const signIn = async (email: string, password: string, register = false, scope?: string) => {
    const { id, verifier, fields } = await start(scope);
    const response = await step(id, register ? "password/sign-up" : "password/sign-in", {
      email,
      password,
      verify_uri: new URL("/verify", redirect).href,
      ...(register ? { firstName: "Test" } : {}),
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(response.json().status).toBe("completed");
    expect(response.json().state).toBe(fields.state);
    return tokens(response.json().code, verifier);
  };
  return {
    issuer,
    headless,
    protocol,
    startFields,
    start,
    step,
    exchange,
    tokens,
    signIn,
    refresh,
  };
}

/** Follow the signed navigation without exposing a provider session. */
export function browser(app: ReturnType<typeof httpClient>, client: Client) {
  return {
    async visit(path: string) {
      const target = new URL(path, origin);
      expect(target.origin).toBe(origin);
      expect(target.pathname.startsWith(client.base + "/headless/v1/")).toBe(true);
      const response = await app.send({
        method: "GET",
        url: target.pathname + target.search,
        headers: { accept: "text/html", "user-agent": "Test browser" },
      });
      expect(response.headers["set-cookie"]).toBeUndefined();
      return response;
    },
  };
}

export async function platformSubject(server: AuthServer, email: string, password: string) {
  const tokens = await oauth(server.app, server.platform).signIn(email, password);
  const grant = await server.kernel.applicationTokenValidation.validateAdminAccessToken(
    tokens.access_token,
  );
  if (grant.status !== "active") {
    throw new Error("Missing test grant");
  }
  return { channel: "headless" as const, grant };
}
