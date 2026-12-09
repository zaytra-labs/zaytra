import { createHash, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it, jest } from "@jest/globals";
import { createEndpoint } from "better-call";
import { createEmailVerificationToken } from "better-auth/api";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { ApplicationAuthFactoryRuntime } from "../auth/ApplicationAuthFactory.js";
import { createEffectiveApplicationAuthRouteManifest } from "../auth/applicationAuthRouteManifest.js";
import type { ApplicationAuthProviderName } from "../auth/applicationSocialProviders.js";
import type { EffectiveApplicationAuthPolicy } from "../auth/applicationAuthConfiguration.js";
import { ApplicationAuthHeadlessController } from "../api/http/application-auth/headless/ApplicationAuthHeadlessController.js";
import type { Kernel } from "../kernel/Kernel.js";
import type { ApplicationHeadlessSession } from "../repositories/ApplicationAuthorizationContextRepository.js";
import type { ApplicationOAuthClientCredentials } from "../repositories/ApplicationOAuthClientRepository.js";
import type {
  ApplicationAuthorizationContext,
  ApplicationHeadlessAccountTicket,
} from "../repositories/models/index.js";
import {
  ApplicationAuthRateLimiter,
  InMemoryApplicationAuthRateLimitAdapter,
} from "../services/ApplicationAuthRateLimiter.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import { verificationEmailUrl } from "../auth/applicationAuthEmailLinks.js";
import {
  applicationId,
  auth,
  clientId,
  clientSecret,
  db,
  email,
  exchangeCode,
  issuer,
  password,
  publicBaseUrl,
  realmSecret,
  redirectUri,
  resource,
  scopes,
  seedHeadlessRealm,
} from "./support/headlessBetterAuthRealm.js";

/**
 * The headless controller end to end: real Better Auth realm, in-memory
 * transaction store with the repository's atomic semantics, in-memory rate
 * limits and a recording audit port.
 */

function hashValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}

/** In-memory `ApplicationAuthorizationContextRepository` with the same row semantics. */
class MemoryContexts {
  readonly rows = new Map<string, ApplicationAuthorizationContext>();
  readonly accountTickets = new Map<string, ApplicationHeadlessAccountTicket>();
  readonly sessions = new Map<string, ApplicationHeadlessSession>();
  now = (): Date => new Date();

  async createAccountTicket(
    _applicationId: string,
    input: Omit<
      ApplicationHeadlessAccountTicket,
      "id" | "applicationId" | "expiresAt" | "consumedAt" | "createdAt"
    > & {
      ttlSeconds: number;
    },
  ): Promise<string> {
    const opaque = randomBytes(32).toString("base64url");
    const { ttlSeconds, ...values } = input;
    const createdAt = this.now();
    this.accountTickets.set(hashValue(opaque), {
      ...values,
      id: hashValue(opaque),
      applicationId,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + ttlSeconds * 1_000),
      consumedAt: null,
    });
    return opaque;
  }

  async consumeAccountTicket(_applicationId: string, opaque: string, kind: string) {
    const ticket = this.accountTickets.get(hashValue(opaque));
    if (!ticket || ticket.kind !== kind || ticket.consumedAt || ticket.expiresAt <= this.now()) {
      return null;
    }
    ticket.consumedAt = this.now();
    return ticket;
  }

  async findSession(_applicationId: string, sessionId: string) {
    const session = this.sessions.get(sessionId);
    return session && session.expiresAt > this.now() ? session : null;
  }

  private active(opaqueId: string): ApplicationAuthorizationContext | null {
    const row = this.rows.get(hashValue(opaqueId));
    return row && !row.consumedAt && row.expiresAt > this.now() ? row : null;
  }

  private insert(
    values: Omit<ApplicationAuthorizationContext, "id" | "createdAt" | "updatedAt" | "expiresAt">,
  ): { opaqueId: string; context: ApplicationAuthorizationContext } {
    const opaqueId = randomBytes(32).toString("base64url");
    const createdAt = this.now();
    const context = {
      ...values,
      id: hashValue(opaqueId),
      createdAt,
      updatedAt: createdAt,
      expiresAt: new Date(createdAt.getTime() + 10 * 60 * 1_000),
    } as ApplicationAuthorizationContext;
    this.rows.set(context.id, context);
    return { opaqueId, context };
  }

  async create(_applicationId: string, input: Record<string, any>) {
    const now = this.now();
    return this.insert({
      applicationId,
      clientId: input.clientId,
      redirectUriHash: hashValue(input.redirectUri),
      postLoginReturnPathHash: hashValue(input.postLoginReturnPath),
      state: input.state,
      nonce: input.nonce,
      codeChallenge: input.codeChallenge,
      codeChallengeMethod: input.codeChallengeMethod,
      scopes: input.scopes,
      resource: input.resource,
      currentStep: input.currentStep,
      channel: input.channel,
      failedAttempts: 0,
      sessionId: null,
      startedAt: now,
      consumedAt: null,
    } as never);
  }

  async findActive(_applicationId: string, opaqueId: string) {
    return this.active(opaqueId);
  }

  async rotate(_applicationId: string, opaqueId: string, input: { currentStep: string }) {
    const previous = this.active(opaqueId);
    if (!previous) {
      return null;
    }
    previous.consumedAt = this.now();
    const { id: _id, createdAt: _c, updatedAt: _u, expiresAt: _e, ...rest } = previous;
    return this.insert({ ...rest, currentStep: input.currentStep, consumedAt: null } as never);
  }

  async consume(_applicationId: string, opaqueId: string) {
    const row = this.active(opaqueId);
    if (!row) {
      return null;
    }
    row.consumedAt = this.now();
    return row;
  }

  async recordFailure(_applicationId: string, opaqueId: string, maxAttempts: number) {
    const row = this.active(opaqueId);
    if (!row) {
      return null;
    }
    row.failedAttempts += 1;
    if (row.failedAttempts >= maxAttempts) {
      row.consumedAt = this.now();
    }
    return { failedAttempts: row.failedAttempts, exhausted: row.failedAttempts >= maxAttempts };
  }
}

const codec = new OAuthClientSecretCodec();

const allMethods: EffectiveApplicationAuthPolicy = {
  realmEnabled: true,
  passwordSignInAllowed: true,
  passwordSignUpAllowed: true,
  passwordResetAllowed: false,
  emailOtpSignInAllowed: false,
  emailOtpSignUpAllowed: false,
  phoneOtpSignInAllowed: false,
  phoneOtpSignUpAllowed: false,
  socialProviders: [],
};

interface CallResult {
  status: number;
  body: Record<string, any>;
  headers: Record<string, unknown>;
}

interface Harness {
  controller: ApplicationAuthHeadlessController;
  contexts: MemoryContexts;
  audit: jest.Mock<(event: Record<string, unknown>) => Promise<void>>;
  runtime: ApplicationAuthFactoryRuntime;
  call(
    path: string,
    options?: {
      method?: string;
      body?: unknown;
      headers?: Record<string, string>;
      query?: string;
    },
  ): Promise<CallResult>;
}

/** Access tokens the token validation stub accepts: token → user session. */
type AccessTokens = Record<string, { userId: string; sessionId: string; clientId?: string }>;

function harness(
  options: {
    policy?: Partial<EffectiveApplicationAuthPolicy>;
    handler?: (request: Request) => Promise<Response>;
    emailVerificationRequired?: boolean;
    socialProviders?: ApplicationAuthProviderName[];
    accessTokens?: AccessTokens;
    /** Registered redirect URIs of the active client; null when the client is inactive. */
    clientRedirectUris?: () => string[] | null;
    /** Whether application users found by id have a verified email (default true). */
    userEmailVerified?: boolean;
  } = {},
): Harness {
  const policy = { ...allMethods, ...options.policy };
  const contexts = new MemoryContexts();
  const audit = jest.fn(async (_event: Record<string, unknown>) => undefined);
  const credentials = {
    applicationId,
    clientId,
    public: false,
    tokenEndpointAuthMethod: "client_secret_basic",
    clientSecretHash: codec.hash(clientSecret),
    previousClientSecretHash: null,
    previousClientSecretExpiresAt: null,
    skipConsent: true,
    headlessEnabled: true,
  } as unknown as ApplicationOAuthClientCredentials;
  const kernel = {
    repository: {
      applicationAuthorizationContext: contexts,
      applicationOAuthClient: {
        findCredentials: async (_applicationId: string, id: string) =>
          id === clientId ? credentials : null,
        findActiveHostedUiClient: async () => {
          const redirectUris = options.clientRedirectUris
            ? options.clientRedirectUris()
            : [redirectUri];
          return redirectUris ? { redirectUris, scopes } : null;
        },
      },
      applicationUser: {
        forApplication: () => ({
          findByEmail: async () => null,
          findByPhoneNumber: async () => null,
          find: async (id: string) => ({
            id,
            status: "active",
            emailVerified: options.userEmailVerified ?? true,
          }),
        }),
      },
    },
    applicationAuthSecrets: {
      deriveRealmSecret: () => realmSecret,
      derivePurposeSecret: () => "rate-limit-secret",
    },
    applicationAuthRateLimiter: new ApplicationAuthRateLimiter(
      new InMemoryApplicationAuthRateLimitAdapter(),
    ),
    applicationAuthAudit: { record: audit },
    applicationTokenValidation: {
      validateAccessToken: async ({ token }: { token: string }) => {
        const known = options.accessTokens?.[token];
        return known
          ? { active: true, clientId: known.clientId ?? clientId, ...known }
          : { active: false, reasonCategory: "malformed" };
      },
    },
  } as unknown as Kernel;
  const runtime = {
    auth: {
      handler: options.handler ?? ((request: Request) => auth.handler(request)),
      $context: auth.$context,
    },
    applicationId,
    organizationId: "018f8f6d-7980-7000-9000-000000000001",
    configurationRevision: 7,
    secretKeyVersion: 1,
    resource,
    issuer,
    policy,
    defaultLocale: "uk",
    emailVerificationRequired: options.emailVerificationRequired ?? false,
    trustedOrigins: [publicBaseUrl],
    routeManifest: createEffectiveApplicationAuthRouteManifest({
      policy,
      emailVerificationEnabled: options.emailVerificationRequired ?? false,
      enabledSocialProviders: options.socialProviders ?? [],
    }),
  } as unknown as ApplicationAuthFactoryRuntime;
  const controller = new ApplicationAuthHeadlessController(kernel);

  return {
    controller,
    contexts,
    audit,
    runtime,
    async call(path, callOptions = {}) {
      const method = callOptions.method ?? (callOptions.body === undefined ? "GET" : "POST");
      const result: CallResult = { status: 200, body: {}, headers: {} };
      const reply = {
        code(status: number) {
          result.status = status;
          return reply;
        },
        header(name: string, value: unknown) {
          result.headers[name.toLowerCase()] = value;
          return reply;
        },
        type() {
          return reply;
        },
        async send(payload?: string) {
          result.body = payload ? JSON.parse(payload) : {};
        },
      } as unknown as FastifyReply & { request: FastifyRequest };
      const request = {
        method,
        id: "request-1",
        ip: "198.51.100.7",
        headers: {
          authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
          "zaytra-end-user-ip": "203.0.113.10",
          ...(callOptions.body === undefined ? {} : { "content-type": "application/json" }),
          ...callOptions.headers,
        },
        log: { warn: () => undefined, error: () => undefined },
      } as unknown as FastifyRequest;
      reply.request = request;
      const body =
        callOptions.body === undefined ? undefined : Buffer.from(JSON.stringify(callOptions.body));
      await controller.handle({
        request,
        reply,
        raw: {
          rawUrl: callOptions.query ? `${path}?${callOptions.query}` : path,
          rawPath: path,
          rawQuery: callOptions.query ?? "",
          body,
          contentType: body ? "application/json" : null,
        },
        normalizedPath: path,
        runtime,
        publicBaseUrl,
      });
      return result;
    },
  };
}

function startBody(verifier: string) {
  return {
    redirect_uri: redirectUri,
    scope: scopes.join(" "),
    resource,
    state: randomBytes(16).toString("base64url"),
    nonce: randomBytes(16).toString("base64url"),
    code_challenge: hashValue(verifier),
    code_challenge_method: "S256",
  };
}

async function start(h: Harness) {
  const verifier = randomBytes(32).toString("base64url");
  const body = startBody(verifier);
  const started = await h.call("/headless/v1/transactions", { body });
  expect(started.status).toBe(201);
  return { transactionId: started.body.transaction_id as string, verifier, state: body.state };
}

function step(transactionId: string, name: string): string {
  return `/headless/v1/transactions/${transactionId}/${name}`;
}

beforeAll(seedHeadlessRealm);

describe("headless controller", () => {
  it("signs in with a password and returns a code the token endpoint accepts", async () => {
    const h = harness();
    const { transactionId, verifier, state } = await start(h);

    const signedIn = await h.call(step(transactionId, "password/sign-in"), {
      body: { email, password },
    });

    expect(signedIn.status).toBe(200);
    expect(signedIn.body).toEqual({
      status: "completed",
      code: expect.any(String),
      state,
      iss: issuer,
    });
    const token = await exchangeCode(signedIn.body.code, verifier);
    expect(token.status).toBe(200);
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "sign_in",
        outcome: "success",
        channel: "headless",
        method: "password",
      }),
    );
  });

  it("refuses password sign-in when the policy only allows password sign-up", async () => {
    const h = harness({ policy: { passwordSignInAllowed: false } });
    const { transactionId } = await start(h);

    const signedIn = await h.call(step(transactionId, "password/sign-in"), {
      body: { email, password },
    });

    expect(signedIn.status).toBe(404);
    expect(signedIn.body.error).toBe("not_found");
  });

  it("rejects browser calls and unauthenticated clients", async () => {
    const h = harness();

    const browser = await h.call("/headless/v1/configuration", {
      headers: { origin: "https://app.example.test" },
    });
    const anonymous = await h.call("/headless/v1/configuration", {
      headers: { authorization: `Basic ${Buffer.from(`${clientId}:wrong`).toString("base64")}` },
    });

    expect(browser.status).toBe(403);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error).toBe("invalid_client");
  });

  it("rotates the transaction and rejects a duplicate of the same step", async () => {
    const h = harness();
    const { transactionId } = await start(h);

    const [first, second] = await Promise.all([
      h.call(step(transactionId, "password/sign-in"), {
        body: { email, password: "wrong-password-1" },
      }),
      h.call(step(transactionId, "password/sign-in"), {
        body: { email, password: "wrong-password-2" },
      }),
    ]);

    const statuses = [first.body.error, second.body.error].sort();
    expect(statuses).toEqual(["invalid_grant", "transaction_expired"]);
    const rotated = [first, second].find((result) => result.body.error === "invalid_grant")!;
    expect(rotated.body.transaction_id).toEqual(expect.any(String));
    expect(rotated.body.transaction_id).not.toBe(transactionId);
  });

  it("answers an unknown email and a wrong password identically", async () => {
    const h = harness();
    const first = await start(h);
    const second = await start(h);

    const unknown = await h.call(step(first.transactionId, "password/sign-in"), {
      body: { email: "nobody@example.test", password: "some-password-1" },
    });
    const wrong = await h.call(step(second.transactionId, "password/sign-in"), {
      body: { email, password: "some-password-1" },
    });

    expect(unknown.status).toBe(wrong.status);
    expect(unknown.body.error).toBe("invalid_grant");
    expect(unknown.body.error_description).toBe(wrong.body.error_description);
  });

  it("expires the transaction after five failed attempts", async () => {
    const h = harness();
    let { transactionId } = await start(h);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const failed = await h.call(step(transactionId, "password/sign-in"), {
        body: { email, password: `wrong-password-${attempt}` },
      });
      expect(failed.body.error).toBe("invalid_grant");
      transactionId = failed.body.transaction_id;
    }
    const fifth = await h.call(step(transactionId, "password/sign-in"), {
      body: { email, password: "wrong-password-5" },
    });

    expect(fifth.body.error).toBe("transaction_expired");
    // Another end-user IP, so the per-identity-and-IP bucket does not answer first.
    const after = await h.call(step(transactionId, "password/sign-in"), {
      body: { email, password },
      headers: { "zaytra-end-user-ip": "203.0.113.11" },
    });
    expect(after.body.error).toBe("transaction_expired");
  });

  it("does not count a Better Auth outage as a wrong password", async () => {
    const h = harness({
      handler: async () => new Response(JSON.stringify({ message: "down" }), { status: 500 }),
    });
    const { transactionId } = await start(h);

    const failed = await h.call(step(transactionId, "password/sign-in"), {
      body: { email, password },
    });

    expect(failed.status).toBe(503);
    expect(failed.body.error).toBe("temporarily_unavailable");
    const row = [...h.contexts.rows.values()].find((context) => !context.consumedAt)!;
    expect(row.failedAttempts).toBe(0);
  });

  it("stops accepting a transaction older than the absolute lifetime", async () => {
    const h = harness();
    const { transactionId } = await start(h);
    for (const row of h.contexts.rows.values()) {
      row.startedAt = new Date(Date.now() - 31 * 60 * 1_000);
    }

    const late = await h.call(step(transactionId, "password/sign-in"), {
      body: { email, password },
    });

    expect(late.body.error).toBe("transaction_expired");
  });

  it("signs the new session out when the transaction expires after the code was issued", async () => {
    const h = harness();
    const { transactionId } = await start(h);
    h.contexts.consume = async () => null;
    const sessionsBefore = db.session.length;

    const late = await h.call(step(transactionId, "password/sign-in"), {
      body: { email, password },
    });

    expect(late.body.error).toBe("transaction_expired");
    expect(db.session.length).toBe(sessionsBefore);
  });

  it("serves the configuration with an ETag", async () => {
    const h = harness();

    const configuration = await h.call("/headless/v1/configuration");
    const notModified = await h.call("/headless/v1/configuration", {
      headers: { "if-none-match": '"7"' },
    });

    expect(configuration.body).toMatchObject({
      methods: { password: { signIn: true, signUp: true } },
      revision: 7,
    });
    expect(notModified.status).toBe(304);
  });
});

const clientOrigin = new URL(redirectUri).origin;

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("headless password reset and verification", () => {
  it("sends a reset link that forwards the browser to the client application page", async () => {
    let redirectTo = "";
    const h = harness({
      policy: { passwordResetAllowed: true },
      handler: async (request) => {
        const body = (await request.json()) as { redirectTo: string };
        redirectTo = body.redirectTo;
        return jsonResponse(200, { status: true });
      },
    });
    const { transactionId } = await start(h);

    const sent = await h.call(step(transactionId, "password/forgot"), {
      body: { email, reset_uri: `${clientOrigin}/account/reset-password?lang=uk` },
    });

    expect(sent.body).toEqual({ status: "reset_link_sent", transaction_id: expect.any(String) });
    expect(redirectTo.startsWith(`${issuer}/headless/v1/password/reset-link?ref=`)).toBe(true);
    // Better Auth appends the checked token to the link from the email.
    const link = new URL(redirectTo);
    link.searchParams.set("token", "reset-token-0123456789");
    const opened = await h.call("/headless/v1/password/reset-link", {
      query: link.search.slice(1),
    });
    expect(opened.status).toBe(303);
    expect(opened.headers.location).toBe(
      `${clientOrigin}/account/reset-password?lang=uk&token=reset-token-0123456789`,
    );

    link.searchParams.delete("token");
    link.searchParams.set("error", "INVALID_TOKEN");
    const expired = await h.call("/headless/v1/password/reset-link", {
      query: link.search.slice(1),
    });
    expect(expired.headers.location).toBe(
      `${clientOrigin}/account/reset-password?lang=uk&error=invalid_token`,
    );
  });

  it("refuses a forged reset link and a reset page of another origin", async () => {
    const h = harness({
      policy: { passwordResetAllowed: true },
      handler: async () => jsonResponse(200, { status: true }),
    });
    const { transactionId } = await start(h);

    const foreign = await h.call(step(transactionId, "password/forgot"), {
      body: { email, reset_uri: "https://attacker.example.test/reset" },
    });
    const forged = h.call("/headless/v1/password/reset-link", {
      query: `ref=${Buffer.from(JSON.stringify({ u: "https://attacker.example.test", e: 9e9 })).toString("base64url")}.signature&token=abc`,
    });

    expect(foreign.status).toBe(400);
    expect(foreign.body).toMatchObject({
      error: "invalid_request",
      transaction_id: expect.any(String),
    });
    await expect(forged).rejects.toMatchObject({ statusCode: 400 });
  });

  it("is not served when the policy disables password reset", async () => {
    const h = harness();
    const { transactionId } = await start(h);

    const sent = h.call(step(transactionId, "password/forgot"), {
      body: { email, reset_uri: `${clientOrigin}/reset` },
    });
    const reset = h.call("/headless/v1/password/reset", {
      body: { token: "reset-token-0123456789", password: "new-password-123" },
    });

    // Outside the route manifest: the plugin answers these as unknown routes.
    await expect(sent).rejects.toMatchObject({ statusCode: 404, oauthError: "not_found" });
    await expect(reset).rejects.toMatchObject({ statusCode: 404, oauthError: "not_found" });
  });

  it("sets a new password with the token or rejects an expired one", async () => {
    const answers = [
      jsonResponse(200, { status: true }),
      jsonResponse(400, { code: "INVALID_TOKEN", message: "Invalid token" }),
    ];
    const bodies: unknown[] = [];
    const h = harness({
      policy: { passwordResetAllowed: true },
      handler: async (request) => {
        bodies.push(await request.json());
        return answers.shift()!;
      },
    });

    const reset = await h.call("/headless/v1/password/reset", {
      body: { token: "reset-token-0123456789", password: "new-password-123" },
    });
    const expired = await h.call("/headless/v1/password/reset", {
      body: { token: "reset-token-0123456789", password: "new-password-123" },
    });

    expect(bodies[0]).toEqual({ token: "reset-token-0123456789", newPassword: "new-password-123" });
    expect(reset.body).toEqual({ status: "password_reset" });
    expect(expired.status).toBe(400);
    expect(expired.body.error).toBe("invalid_grant");
  });

  it("sends the verification email again without telling whether the email exists", async () => {
    // Better Auth answers an unknown, unverified and verified email alike.
    const answers = [jsonResponse(200, { status: true }), jsonResponse(200, { status: true })];
    const h = harness({
      emailVerificationRequired: true,
      handler: async () => answers.shift()!,
    });
    const first = await start(h);
    const second = await start(h);

    const unverified = await h.call(step(first.transactionId, "email-verification/resend"), {
      body: { email },
    });
    const verified = await h.call(step(second.transactionId, "email-verification/resend"), {
      body: { email: "verified@example.test" },
    });

    expect(unverified.body).toEqual({
      status: "verification_sent",
      transaction_id: expect.any(String),
    });
    expect(verified.status).toBe(200);
    expect(verified.body.status).toBe("verification_sent");
  });

  it("leads the verification email to the client application page through a signed link", async () => {
    const unverified = "verify-link@example.test";
    await auth.api.signUpEmail({ body: { email: unverified, password, name: "User" } });
    const callbacks: string[] = [];
    const h = harness({
      emailVerificationRequired: true,
      handler: async (request) => {
        // The signed link verifies the token with Better Auth's own endpoint.
        if (request.method === "GET") {
          return auth.handler(request);
        }
        const body = (await request.json()) as { callbackURL: string };
        callbacks.push(body.callbackURL);
        return jsonResponse(200, { status: true });
      },
    });
    const first = await start(h);
    const second = await start(h);

    await h.call(step(first.transactionId, "email-verification/resend"), {
      body: { email: unverified, verify_uri: `${clientOrigin}/account/verify-email?lang=uk` },
    });
    await h.call(step(second.transactionId, "email-verification/resend"), {
      body: { email: unverified },
    });

    const [clientCallback, hostedCallback] = callbacks;
    expect(clientCallback!.startsWith(`${issuer}/headless/v1/email-verification/link?ref=`)).toBe(
      true,
    );
    expect(hostedCallback).toBe(`${issuer}/verified`);
    // The email leads straight to the signed link with Better Auth's token.
    const token = await createEmailVerificationToken(realmSecret, unverified);
    const emailLink = new URL(
      verificationEmailUrl(
        issuer,
        `${issuer}/verify-email?token=${token}&callbackURL=${encodeURIComponent(clientCallback!)}`,
        token,
      ),
    );
    expect(emailLink.searchParams.get("token")).toBe(token);
    const opened = await h.call("/headless/v1/email-verification/link", {
      query: emailLink.search.slice(1),
    });
    expect(opened.status).toBe(303);
    expect(opened.headers.location).toBe(
      `${clientOrigin}/account/verify-email?lang=uk&email_verified=true`,
    );

    // Better Auth's token is stateless: a second opening is a spent link.
    const reopened = await h.call("/headless/v1/email-verification/link", {
      query: emailLink.search.slice(1),
    });
    expect(reopened.headers.location).toBe(
      `${clientOrigin}/account/verify-email?lang=uk&error=invalid_token`,
    );

    // The signed link without a token verifies nothing.
    const bare = await h.call("/headless/v1/email-verification/link", {
      query: new URL(clientCallback!).search.slice(1),
    });
    expect(bare.headers.location).toBe(
      `${clientOrigin}/account/verify-email?lang=uk&error=invalid_token`,
    );
  });

  it("keeps Better Auth's link for a verification email of the hosted page", () => {
    const url = `${issuer}/verify-email?token=t&callbackURL=${encodeURIComponent(`${issuer}/verified`)}`;

    expect(verificationEmailUrl(issuer, url, "t")).toBe(url);
  });

  it("refuses a forged verification link and a verify page of another origin", async () => {
    let resetLink = "";
    const h = harness({
      policy: { passwordResetAllowed: true },
      emailVerificationRequired: true,
      handler: async (request) => {
        const body = (await request.json()) as { redirectTo?: string };
        resetLink = body.redirectTo ?? resetLink;
        return jsonResponse(200, { status: true });
      },
    });
    const { transactionId } = await start(h);
    const resetStart = await start(h);
    await h.call(step(resetStart.transactionId, "password/forgot"), {
      body: { email, reset_uri: `${clientOrigin}/reset` },
    });

    const foreign = await h.call(step(transactionId, "email-verification/resend"), {
      body: { email, verify_uri: "https://attacker.example.test/verify" },
    });
    // A reset link is signed for another purpose and does not open the verification link.
    const crossPurpose = h.call("/headless/v1/email-verification/link", {
      query: new URL(resetLink).search.slice(1),
    });

    expect(foreign.status).toBe(400);
    expect(foreign.body).toMatchObject({
      error: "invalid_request",
      transaction_id: expect.any(String),
    });
    await expect(crossPurpose).rejects.toMatchObject({ statusCode: 400 });
  });

  it("answers a failed delivery like a sent email and audits it", async () => {
    const h = harness({
      policy: { passwordResetAllowed: true },
      emailVerificationRequired: true,
      handler: async () => jsonResponse(500, { code: "FAILED_TO_SEND" }),
    });
    const first = await start(h);
    const second = await start(h);

    const reset = await h.call(step(first.transactionId, "password/forgot"), {
      body: { email, reset_uri: `${clientOrigin}/reset` },
    });
    const resend = await h.call(step(second.transactionId, "email-verification/resend"), {
      body: { email },
    });

    // Better Auth sends only to existing users, so a refusal must not tell them apart.
    expect(reset.body).toEqual({ status: "reset_link_sent", transaction_id: expect.any(String) });
    expect(resend.body).toEqual({
      status: "verification_sent",
      transaction_id: expect.any(String),
    });
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "password_reset_request",
        outcome: "failure",
        reasonCategory: "delivery_unavailable",
      }),
    );
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "email_verification_resend",
        outcome: "failure",
        reasonCategory: "delivery_unavailable",
      }),
    );
  });

  it("limits verification resends apart from password reset", async () => {
    const h = harness({
      policy: { passwordResetAllowed: true },
      emailVerificationRequired: true,
      handler: async () => jsonResponse(200, { status: true }),
    });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { transactionId } = await start(h);
      await h.call(step(transactionId, "email-verification/resend"), { body: { email } });
    }
    const { transactionId } = await start(h);

    const reset = await h.call(step(transactionId, "password/forgot"), {
      body: { email, reset_uri: `${clientOrigin}/reset` },
    });

    expect(reset.body.status).toBe("reset_link_sent");
  });

  it("announces password reset in the configuration", async () => {
    const h = harness({ policy: { passwordResetAllowed: true } });

    const configuration = await h.call("/headless/v1/configuration");

    expect(configuration.body.methods.password.reset).toBe(true);
  });
});

describe("headless account connections", () => {
  const token = "access-token-of-the-user";

  function session(createdAt = new Date()): ApplicationHeadlessSession {
    return {
      id: "session-1",
      userId: "user-1",
      token: "better-auth-session-token",
      createdAt,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1_000),
    };
  }

  function connections(
    handler: (request: Request) => Promise<Response>,
    options: { createdAt?: Date; userEmailVerified?: boolean } = {},
  ) {
    const h = harness({
      handler,
      socialProviders: ["google"],
      accessTokens: { [token]: { userId: "user-1", sessionId: "session-1" } },
      ...(options.userEmailVerified !== undefined
        ? { userEmailVerified: options.userEmailVerified }
        : {}),
    });
    h.contexts.sessions.set("session-1", session(options.createdAt));
    return h;
  }

  const userHeaders = { "zaytra-end-user-access-token": token };

  it("reads the connections through Better Auth with the user's session", async () => {
    await auth.api.signInEmail({ body: { email, password } });
    const live = db.session.at(-1)! as { id: string; userId: string; token: string };
    const h = harness({
      socialProviders: ["google"],
      accessTokens: { [token]: { userId: live.userId, sessionId: live.id } },
    });
    h.contexts.sessions.set(live.id, {
      id: live.id,
      userId: live.userId,
      token: live.token,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000),
    });

    const listed = await h.call("/headless/v1/account/connections", { headers: userHeaders });

    expect(listed.status).toBe(200);
    expect(listed.body).toEqual({
      providers: [{ provider: "google", enabled: true, status: "not_connected" }],
      reauthentication_required: false,
    });
  });

  it("signs the session cookie the way Better Auth verifies it", async () => {
    const context = await auth.$context;
    let cookie = "";
    const h = connections(async (request) => {
      cookie = request.headers.get("cookie") ?? "";
      return jsonResponse(200, []);
    });

    await h.call("/headless/v1/account/connections", { headers: userHeaders });

    // Read back by better-call itself, as Better Auth reads its session cookie.
    const readSessionToken = createEndpoint("/probe", { method: "GET" }, async (ctx) =>
      ctx.getSignedCookie(context.authCookies.sessionToken.name, realmSecret),
    );
    expect(await readSessionToken({ headers: new Headers({ cookie }) })).toBe(
      "better-auth-session-token",
    );
  });

  it("does not extend the session when reading the connections", async () => {
    await auth.api.signInEmail({ body: { email, password } });
    const live = db.session.at(-1)! as {
      id: string;
      userId: string;
      token: string;
      expiresAt: Date;
    };
    // Last refreshed two days ago: Better Auth would extend it on a plain read.
    const expiresAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1_000);
    live.expiresAt = expiresAt;
    const h = harness({
      socialProviders: ["google"],
      accessTokens: { [token]: { userId: live.userId, sessionId: live.id } },
    });
    h.contexts.sessions.set(live.id, {
      id: live.id,
      userId: live.userId,
      token: live.token,
      createdAt: new Date(),
      expiresAt,
    });

    const listed = await h.call("/headless/v1/account/connections", { headers: userHeaders });

    expect(listed.status).toBe(200);
    expect(new Date(live.expiresAt).getTime()).toBe(expiresAt.getTime());
  });

  it("rejects a missing, foreign or unknown access token", async () => {
    const h = harness({
      socialProviders: ["google"],
      accessTokens: { foreign: { userId: "user-1", sessionId: "session-1", clientId: "other" } },
    });
    h.contexts.sessions.set("session-1", session());

    const missing = await h.call("/headless/v1/account/connections");
    const foreign = await h.call("/headless/v1/account/connections", {
      headers: { "zaytra-end-user-access-token": "foreign" },
    });
    const unknown = await h.call("/headless/v1/account/connections", {
      headers: { "zaytra-end-user-access-token": "unknown" },
    });

    expect([missing.status, foreign.status, unknown.status]).toEqual([401, 401, 401]);
    expect(unknown.body.error).toBe("invalid_token");
  });

  it("links a provider through a one-time launch and returns to the client application page", async () => {
    const calls: Request[] = [];
    const h = connections(async (request) => {
      calls.push(request.clone());
      return new Response(null, {
        status: 302,
        headers: [
          ["location", "https://accounts.google.com/o/oauth2/auth?state=s"],
          ["set-cookie", `__Secure-zaytra_application_${applicationId}.state=s; Path=/`],
          ["set-cookie", `__Secure-zaytra_application_${applicationId}.session_token=x; Path=/`],
        ],
      });
    });

    const started = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: `${clientOrigin}/account` },
      headers: userHeaders,
    });
    expect(started.body).toEqual({ status: "redirect", url: expect.any(String) });
    const launchQuery = new URL(started.body.url).search.slice(1);

    const launched = await h.call("/headless/v1/account/connections/launch", {
      query: launchQuery,
    });
    expect(launched.status).toBe(303);
    expect(launched.headers.location).toBe("https://accounts.google.com/o/oauth2/auth?state=s");
    expect(launched.headers["set-cookie"]).toEqual([
      `__Secure-zaytra_application_${applicationId}.state=s; Path=/`,
      expect.stringMatching(
        new RegExp(`^zaytra_application_${applicationId}\\.account_link_return=[^;]+; Path=`),
      ),
    ]);
    const linkBody = (await calls[0]!.json()) as { provider: string; callbackURL: string };
    expect(new URL(calls[0]!.url).pathname.endsWith("/link-social")).toBe(true);
    expect(linkBody.provider).toBe("google");

    const replayed = h.call("/headless/v1/account/connections/launch", { query: launchQuery });
    await expect(replayed).rejects.toMatchObject({ statusCode: 400 });

    // Better Auth's callback stored the provider account for the user.
    const context = await auth.$context;
    await context.adapter.create({
      model: "account",
      data: {
        userId: "user-1",
        providerId: "google",
        accountId: "google-account-1",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    const returned = await h.call("/headless/v1/account/connections/return", {
      query: new URL(linkBody.callbackURL).search.slice(1),
    });
    expect(returned.headers.location).toBe(
      `${clientOrigin}/account?provider=google&connection=linked`,
    );
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "account_link", outcome: "success", provider: "google" }),
    );
    db.account.splice(
      db.account.findIndex((account) => account.userId === "user-1"),
      1,
    );
  });

  it("refuses to link a provider to a user without a verified email", async () => {
    const calls: Request[] = [];
    const h = connections(
      async (request) => {
        calls.push(request);
        return jsonResponse(200, {});
      },
      { userEmailVerified: false },
    );

    const started = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: `${clientOrigin}/account` },
      headers: userHeaders,
    });

    expect(started.status).toBe(403);
    expect(started.body.error).toBe("verification_required");
    expect(h.contexts.accountTickets.size).toBe(0);
    expect(calls).toHaveLength(0);
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "account_link",
        outcome: "failure",
        reasonCategory: "verification_required",
      }),
    );
  });

  it("reports a link Better Auth did not store as failed", async () => {
    let callbackURL = "";
    const h = connections(async (request) => {
      callbackURL = ((await request.json()) as { callbackURL: string }).callbackURL;
      return jsonResponse(200, { url: "https://accounts.google.com/", redirect: true });
    });
    const started = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: `${clientOrigin}/account` },
      headers: userHeaders,
    });
    await h.call("/headless/v1/account/connections/launch", {
      query: new URL(started.body.url).search.slice(1),
    });

    // No error from Better Auth, but no google account stored for the user either.
    const returned = await h.call("/headless/v1/account/connections/return", {
      query: new URL(callbackURL).search.slice(1),
    });

    expect(returned.headers.location).toBe(
      `${clientOrigin}/account?provider=google&connection_error=linking_failed`,
    );
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "account_link",
        outcome: "failure",
        reasonCategory: "linking_failed",
      }),
    );
  });

  it("returns a provider error to the client application page as a public code", async () => {
    let callbackURL = "";
    const h = connections(async (request) => {
      callbackURL = ((await request.json()) as { callbackURL: string }).callbackURL;
      return jsonResponse(200, { url: "https://accounts.google.com/", redirect: true });
    });
    const started = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: `${clientOrigin}/account` },
      headers: userHeaders,
    });
    await h.call("/headless/v1/account/connections/launch", {
      query: new URL(started.body.url).search.slice(1),
    });

    const returned = await h.call("/headless/v1/account/connections/return", {
      query: `${new URL(callbackURL).search.slice(1)}&error=account_already_linked_to_different_user`,
    });

    expect(returned.headers.location).toBe(
      `${clientOrigin}/account?provider=google&connection_error=account_conflict`,
    );
  });

  it("asks to sign in again before changing connections of an old session", async () => {
    const h = connections(async () => jsonResponse(200, []), {
      createdAt: new Date(Date.now() - 11 * 60 * 1_000),
    });

    const listed = await h.call("/headless/v1/account/connections", { headers: userHeaders });
    const link = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: `${clientOrigin}/account` },
      headers: userHeaders,
    });
    const unlink = await h.call("/headless/v1/account/connections/unlink", {
      body: { provider: "google" },
      headers: userHeaders,
    });

    expect(listed.body.reauthentication_required).toBe(true);
    expect(link.status).toBe(403);
    expect(unlink.status).toBe(403);
    expect(unlink.body.error).toBe("reauthentication_required");
  });

  it("refuses a return page outside the client's redirect origins", async () => {
    const h = connections(async () => jsonResponse(200, []));

    const link = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: "https://attacker.example.test/account" },
      headers: userHeaders,
    });

    expect(link.status).toBe(400);
    expect(link.body.error).toBe("invalid_request");
  });

  it("refuses a return page that grows past the limit once normalized", async () => {
    const h = connections(async () => jsonResponse(200, []));

    // 1 000 characters, each percent-encoded into six.
    const link = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: `${clientOrigin}/${"é".repeat(1_000)}` },
      headers: userHeaders,
    });

    expect(link.status).toBe(400);
    expect(link.body.error).toBe("invalid_request");
  });

  it("refuses the launch once the client no longer accepts the return page", async () => {
    let redirectUris: string[] | null = [redirectUri];
    const handler = jest.fn(async () =>
      jsonResponse(200, { url: "https://accounts.google.com/", redirect: true }),
    );
    const h = harness({
      handler,
      socialProviders: ["google"],
      accessTokens: { [token]: { userId: "user-1", sessionId: "session-1" } },
      clientRedirectUris: () => redirectUris,
    });
    h.contexts.sessions.set("session-1", session());
    const started = await h.call("/headless/v1/account/connections/link", {
      body: { provider: "google", return_uri: `${clientOrigin}/account` },
      headers: userHeaders,
    });

    redirectUris = null;
    const launched = h.call("/headless/v1/account/connections/launch", {
      query: new URL(started.body.url).search.slice(1),
    });

    await expect(launched).rejects.toMatchObject({ statusCode: 400 });
    expect(handler).not.toHaveBeenCalled();
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "account_link",
        outcome: "failure",
        reasonCategory: "invalid_request",
      }),
    );
  });

  it("unlinks a provider but keeps the last way to sign in", async () => {
    const answers = [
      jsonResponse(200, [{ providerId: "credential" }, { providerId: "google" }]),
      jsonResponse(200, { status: true }),
      jsonResponse(200, [{ providerId: "google" }]),
      jsonResponse(400, { code: "FAILED_TO_UNLINK_LAST_ACCOUNT" }),
    ];
    const h = connections(async () => answers.shift()!);

    const unlinked = await h.call("/headless/v1/account/connections/unlink", {
      body: { provider: "google" },
      headers: userHeaders,
    });
    const last = await h.call("/headless/v1/account/connections/unlink", {
      body: { provider: "google" },
      headers: userHeaders,
    });

    expect(unlinked.body).toEqual({ status: "unlinked" });
    expect(last.status).toBe(400);
    expect(last.body.error).toBe("last_login_method");
  });

  it("does not serve an unknown provider for unlinking", async () => {
    const h = connections(async () => jsonResponse(200, []));

    const unknown = await h.call("/headless/v1/account/connections/unlink", {
      body: { provider: "myspace" },
      headers: userHeaders,
    });

    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("not_found");
  });
});
