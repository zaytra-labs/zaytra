import { epochMicroseconds } from "@zaytra/drizzle-query/time";
import { auditIntent, installSecurityAudit } from "./securityAudit.js";
import {
  identifyAuthClient,
  identifyAuthActor,
  selectAuditAction,
  rejectAuthAttempt,
} from "../../../services/ApplicationAuthAuditService.js";
import { accountLinkReturnUrlFromCookie } from "./headless/accountLinkReturnCookie.js";
import {
  ALL_APPLICATION_AUTH_ROUTES,
  ALL_PLATFORM_AUTH_ROUTES,
  HEADLESS_BASE_PATH,
} from "../../../auth/applicationAuthRouteManifest.js";
import { realmBasePath, type RealmLocator } from "../../../auth/AuthScope.js";
import { InactiveRealmError, RealmChangedError } from "../../../auth/AuthRealmFactory.js";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthRealmRuntime } from "../../../auth/AuthRealmFactory.js";
import type { ApplicationAuthProviderName } from "../../../auth/applicationSocialProviders.js";
import type { Kernel } from "../../../kernel/Kernel.js";
import type { ApplicationAuthAuditReasonCategory } from "../../../services/ApplicationAuthAuditService.js";
import { ApplicationAuthRateLimitError } from "../../../services/ApplicationAuthRateLimiter.js";
import {
  ApplicationOAuthClientAuthenticator,
  type ProtocolClient,
} from "../../../services/ApplicationOAuthClientAuthenticator.js";
import {
  ApplicationAuthHeadlessController,
  ApplicationHeadlessError,
  readEndUser,
} from "./headless/ApplicationAuthHeadlessController.js";
import {
  ApplicationOAuthResourcePolicyError,
  ApplicationOAuthResourcePolicyGuard,
} from "./ApplicationOAuthResourcePolicyGuard.js";
import { enforceApplicationOAuthMetadata } from "./oauthMetadata.js";
import {
  APPLICATION_AUTH_BODY_LIMIT,
  ApplicationAuthRequestError,
  createApplicationAuthFetchRequest,
  parseRawSearchParams,
  readRawApplicationAuthRequest,
  sendApplicationAuthFetchResponse,
  validateApplicationAuthRequestBody,
  type RawApplicationAuthRequest,
} from "./rawRequestBridge.js";
import {
  ApplicationAuthPathError,
  assertApplicationAuthPreflightMethod,
  isApplicationAuthRouteAllowed,
  isHeadlessPath,
  normalizeApplicationAuthRelativePath,
  resolveAllowedSocialCallbackProvider,
} from "./routeManifest.js";

interface ApplicationAuthHttpPluginOptions {
  kernel: Kernel;
  publicBaseUrl: string;
}

interface ApplicationAuthRouteParams {
  applicationId: string;
  "*": string;
}

const ALLOWED_CORS_REQUEST_HEADERS = new Set(["authorization", "content-type", "x-request-id"]);
/** IAM verifies client authentication before processing any credential on these routes. */
const CLIENT_AUTHENTICATED_PROTOCOL_PATHS = new Set([
  "/oauth2/token",
  "/oauth2/introspect",
  "/oauth2/revoke",
]);

// These endpoints use public metadata, explicit client credentials or a bearer token.
// A trusted redirect origin never acquires access to the browser's IAM session.
const BROWSER_PROTOCOL_PATHS = new Set([
  "/.well-known/openid-configuration",
  "/.well-known/oauth-authorization-server",
  "/jwks",
  "/oauth2/token",
  "/oauth2/userinfo",
]);

class ApplicationAuthBoundaryError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly oauthError: string,
    message: string,
  ) {
    super(message);
    this.name = "ApplicationAuthBoundaryError";
  }
}

export const applicationAuthHttpPlugin: FastifyPluginAsync<
  ApplicationAuthHttpPluginOptions
> = async (instance, options) => {
  const audited = installSecurityAudit(instance, options.kernel.applicationAuthAudit);
  const resourceGuard = new ApplicationOAuthResourcePolicyGuard(
    options.kernel.repository.applicationOAuthClient,
  );
  const headless = new ApplicationAuthHeadlessController(options.kernel);
  const clientAuthenticator = new ApplicationOAuthClientAuthenticator(
    options.kernel.repository.applicationOAuthClient,
  );

  instance.removeContentTypeParser("application/json");
  const rawParser = (
    _request: FastifyRequest,
    body: Buffer,
    done: (error: Error | null, body?: Buffer) => void,
  ) => done(null, body);
  instance.addContentTypeParser(
    "application/json",
    { parseAs: "buffer", bodyLimit: APPLICATION_AUTH_BODY_LIMIT },
    rawParser,
  );
  instance.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "buffer", bodyLimit: APPLICATION_AUTH_BODY_LIMIT },
    rawParser,
  );
  instance.addContentTypeParser(
    "*",
    { parseAs: "buffer", bodyLimit: APPLICATION_AUTH_BODY_LIMIT },
    rawParser,
  );

  instance.setErrorHandler<Error>(async (error, request, reply) => {
    const known = classifyBoundaryError(error);
    const requestId = String(request.id);
    const logContext = {
      requestId,
      method: request.method,
      path: request.routeOptions?.url,
      statusCode: known.statusCode,
      reason: known.reason,
    };
    if (known.statusCode >= 500) {
      request.log.error(logContext, "Application auth request failed");
    } else {
      request.log.warn(logContext, "Application auth request rejected");
    }
    reply
      .code(known.statusCode)
      .header("cache-control", "no-store")
      .header("pragma", "no-cache")
      .header("x-request-id", requestId)
      .type("application/json; charset=utf-8");
    if (known.retryAfterSeconds !== undefined) {
      reply.header("retry-after", String(known.retryAfterSeconds));
    }
    await reply.send({
      error: known.oauthError,
      error_description: known.publicMessage,
      ...(known.reason === "ApplicationAuthRateLimitError" ? {} : { request_id: requestId }),
    });
  });

  for (const route of ["platform", "ops", "application"] as const) {
    const kind = route === "ops" ? "platform" : route;
    const pattern = {
      ops: "/auth/ops",
      platform: "/auth/platform",
      application: "/auth/applications/:applicationId",
    }[route];
    const locate = (params: Pick<ApplicationAuthRouteParams, "applicationId">): RealmLocator => {
      if (kind === "application") {
        return { kind, applicationId: parseCanonicalApplicationId(params.applicationId) };
      }
      return route === "ops" ? { kind, mode: "OPERATOR" } : { kind };
    };
    instance.route<{ Params: ApplicationAuthRouteParams }>({
      method: ["GET", "POST", "OPTIONS"],
      url: `${pattern}/*`,
      exposeHeadRoute: false,
      bodyLimit: APPLICATION_AUTH_BODY_LIMIT,
      handler: async (request, reply) => {
        const raw = readRawApplicationAuthRequest(request);
        const locator = locate(request.params);
        const prefix = realmBasePath(locator);
        if (!raw.rawPath.startsWith(`${prefix}/`) || raw.rawPath.length <= prefix.length) {
          throw notFound();
        }
        const normalizedPath = normalizeApplicationAuthRelativePath(
          raw.rawPath.slice(prefix.length),
        );
        const browserProtocol =
          BROWSER_PROTOCOL_PATHS.has(normalizedPath) &&
          (kind === "platform" || !normalizedPath.startsWith("/.well-known/"));
        if (
          request.method === "OPTIONS"
            ? !browserProtocol
            : !isApplicationAuthRouteAllowed(
                kind === "platform" ? ALL_PLATFORM_AUTH_ROUTES : ALL_APPLICATION_AUTH_ROUTES,
                request.method,
                normalizedPath,
              )
        ) {
          throw notFound();
        }
        const protocol =
          browserProtocol ||
          normalizedPath === HEADLESS_BASE_PATH + "/logout" ||
          CLIENT_AUTHENTICATED_PROTOCOL_PATHS.has(normalizedPath);
        // These routes only invalidate credentials or consult the live token reader.
        // Never reuse this resolution for an exchange, login or account request.
        const tokenManagement =
          normalizedPath === "/oauth2/revoke" ||
          normalizedPath === "/oauth2/introspect" ||
          normalizedPath === HEADLESS_BASE_PATH + "/logout";
        const runtime = await loadActiveRuntime(options.kernel, locator, protocol, tokenManagement);

        const intent = request.method === "OPTIONS" ? undefined : auditIntent(normalizedPath);
        return audited(request, runtime, intent, async () => {
          // Server-to-server headless API (and its two browser navigations) is
          // handled before preflight, origin checks and CORS: it never serves CORS.
          if (isHeadlessPath(normalizedPath)) {
            await headless.handle({
              request,
              reply,
              raw,
              normalizedPath,
              runtime,
              publicBaseUrl: options.publicBaseUrl,
            });
            return;
          }

          if (request.method === "OPTIONS") {
            validateApplicationAuthRequestBody({
              method: "GET",
              normalizedPath,
              socialCallback: false,
              raw,
              contentEncoding: request.headers["content-encoding"],
            });
            await handlePreflight(request, reply, runtime, normalizedPath, options.publicBaseUrl);
            return;
          }
          if (
            !isApplicationAuthRouteAllowed(runtime.routeManifest, request.method, normalizedPath)
          ) {
            throw notFound();
          }
          const socialCallbackProvider = resolveAllowedSocialCallbackProvider({
            method: request.method,
            normalizedPath,
            manifest: runtime.routeManifest,
          });

          const allowedOrigin = assertAllowedOrigin(
            request,
            runtime,
            options.publicBaseUrl,
            socialCallbackProvider !== null,
          );
          if (browserProtocol) {
            applyCorsResponseHeaders(reply, allowedOrigin);
          }
          reply.header("x-request-id", String(request.id));
          validateApplicationAuthRequestBody({
            method: request.method,
            normalizedPath,
            socialCallback: socialCallbackProvider !== null,
            raw,
            contentEncoding: request.headers["content-encoding"],
          });
          const clientRequest = { kernel: options.kernel, request, reply, runtime };
          let protocolClient: ProtocolClient | undefined;
          if (CLIENT_AUTHENTICATED_PROTOCOL_PATHS.has(normalizedPath)) {
            const client = await clientAuthenticator.authenticateProtocol(
              runtime.realm,
              request.headers.authorization,
              requireOAuthProtocolForm(raw),
            );
            if (!client) {
              return rejectProtocolClient(clientRequest);
            }
            identifyAuthClient(client.clientId);
            protocolClient = client;
          }
          const authenticatedEndUserIp = await assertApplicationAuthRateLimit({
            kernel: options.kernel,
            request,
            runtime,
            normalizedPath,
            raw,
            protocolClient,
          });
          if (normalizedPath === "/oauth2/introspect" || normalizedPath === "/oauth2/revoke") {
            const form = requireOAuthProtocolForm(raw);
            const token = requireSingleParameter(form, "token", 16 * 1024);
            optionalSingleParameter(form, "token_type_hint", 64);
            if (!protocolClient) {
              return rejectProtocolClient(clientRequest);
            }
            if (normalizedPath === "/oauth2/introspect") {
              const result = await options.kernel.applicationTokenValidation.introspect({
                token,
                realm: runtime.realm,
                expectedAudience: runtime.resource,
                expectedClientId: protocolClient.clientId,
              });
              if (result.status === "unavailable") {
                throw new ApplicationAuthBoundaryError(
                  503,
                  "temporarily_unavailable",
                  "Introspection unavailable",
                );
              }
              reply.header("cache-control", "no-store").header("pragma", "no-cache");
              if (result.status !== "active" || result.clientId !== protocolClient.clientId) {
                return reply.code(200).send({ active: false });
              }
              identifyAuthActor(runtime.realm.id, result.userId);
              return reply.code(200).send({
                active: true,
                client_id: result.clientId,
                sub: result.userId,
                sid: result.sessionId,
                scope: result.scopes.join(" "),
                exp: Math.floor(Number(epochMicroseconds(result.expiresAt) / 1000n) / 1000),
                iat: Math.floor(Number(epochMicroseconds(result.issuedAt) / 1000n) / 1000),
                iss: result.issuer,
                aud: result.audience,
                ...(result.realm.kind === "application"
                  ? { application_id: result.realm.applicationId }
                  : {}),
                actor_type: result.actorType,
              });
            }
            if (normalizedPath === "/oauth2/revoke") {
              // Both rate limits and client authentication have completed. IAM handles all
              // credential types here so the provider cannot revoke a predecessor separately.
              const status = await options.kernel.applicationTokenValidation.revoke({
                token,
                realm: runtime.realm,
                expectedAudience: runtime.resource,
                expectedClientId: protocolClient.clientId,
              });
              if (status === "unavailable") {
                throw new ApplicationAuthBoundaryError(
                  503,
                  "temporarily_unavailable",
                  "Revocation unavailable",
                );
              }
              reply.header("cache-control", "no-store").header("pragma", "no-cache");
              return status === "unsupported_token_type"
                ? reply.code(400).send({ error: status })
                : reply.code(200).send({});
            }
          }
          assertSupportedOAuthGrantType(normalizedPath, raw);
          if (
            normalizedPath === "/oauth2/token" &&
            requireOAuthProtocolForm(raw).get("grant_type") === "refresh_token"
          ) {
            selectAuditAction("oauth_refresh");
          }
          await resourceGuard.assertRequest({
            realm: runtime.realm,
            resource: runtime.resource,
            method: request.method,
            normalizedPath,
            rawQuery: raw.rawQuery,
            rawBody: raw.body,
            protocolClientId: protocolClient?.clientId,
          });
          let userinfoScopes: readonly string[] | undefined;
          if (normalizedPath === "/oauth2/userinfo") {
            userinfoScopes = await assertUserInfoLiveState({
              kernel: options.kernel,
              runtime,
              authorizationHeader: request.headers.authorization,
            });
          }

          const fetchRequest = createApplicationAuthFetchRequest({
            request,
            raw,
            canonicalPath: prefix + normalizedPath,
            omitCookies: browserProtocol || CLIENT_AUTHENTICATED_PROTOCOL_PATHS.has(normalizedPath),
            publicBaseUrl: options.publicBaseUrl,
          });
          // The provider has a second token endpoint limit. Only an authenticated
          // headless client may identify the end user for that same limit. The
          // independent whole-client ceiling has already been checked above.
          if (authenticatedEndUserIp) {
            fetchRequest.headers.set("x-forwarded-for", authenticatedEndUserIp);
          }
          let response: Response;
          const authentication = protocolClient?.authentication;
          try {
            if (normalizedPath === "/oauth2/token") {
              if (!authentication) {
                return rejectProtocolClient(clientRequest);
              }
              response = await runtime.auth.exchange(
                fetchRequest,
                authentication,
                requireOAuthProtocolForm(raw),
              );
            } else {
              response = await runtime.auth.proofs.handle(normalizedPath, fetchRequest, () =>
                runtime.auth.handler(fetchRequest),
              );
            }
          } catch (error) {
            if (socialCallbackProvider) {
              await options.kernel.applicationAuthAudit.record({
                action: "provider_callback",
                outcome: "failure",
                reasonCategory: "provider_error",
                realm: runtime.realm,
                secretKeyVersion: runtime.secretKeyVersion,
                requestId: String(request.id),
                provider: socialCallbackProvider,
              });
            }
            throw error;
          }
          if (response.status === 429) {
            const interval =
              response.headers.get("retry-after") ?? response.headers.get("x-retry-after");
            const seconds = interval && /^\d{1,9}$/u.test(interval) ? Number(interval) : 1;
            throw new ApplicationAuthRateLimitError(429, Math.max(1, seconds), "slow_down");
          }
          if (response.status >= 500 && (protocolClient || normalizedPath === "/oauth2/userinfo")) {
            throw new ApplicationAuthBoundaryError(
              503,
              "temporarily_unavailable",
              "Authentication unavailable",
            );
          }
          if (protocolClient && (response.status === 400 || response.status === 401)) {
            const failure = await response
              .clone()
              .json()
              .catch(() => null);
            if (failure?.error === "invalid_client") {
              return rejectProtocolClient(clientRequest);
            }
          }
          if (socialCallbackProvider) {
            response = await auditSocialProviderCallback({
              cookie: request.headers.cookie,
              kernel: options.kernel,
              runtime,
              provider: socialCallbackProvider,
              requestId: String(request.id),
              response,
            });
          }
          if (
            normalizedPath === "/.well-known/openid-configuration" ||
            normalizedPath === "/.well-known/oauth-authorization-server"
          ) {
            response = await enforceApplicationOAuthMetadata(response, {
              kind,
              issuer: runtime.issuer,
              oidc: normalizedPath === "/.well-known/openid-configuration",
            });
          }
          await sendApplicationAuthFetchResponse(
            await publicProtocolResponse(response, normalizedPath, userinfoScopes),
            reply,
          );
        });
      },
    });

    if (kind !== "platform") {
      continue;
    }
    instance.route<{ Params: Pick<ApplicationAuthRouteParams, "applicationId"> }>({
      method: ["GET", "OPTIONS"],
      url: `/.well-known/oauth-authorization-server${pattern}`,
      exposeHeadRoute: false,
      handler: async (request, reply) => {
        const raw = readRawApplicationAuthRequest(request);
        const locator = locate(request.params);
        const expectedPath = `/.well-known/oauth-authorization-server${realmBasePath(locator)}`;
        if (raw.rawPath !== expectedPath) {
          throw notFound();
        }
        validateApplicationAuthRequestBody({
          method: "GET",
          normalizedPath: "/.well-known/oauth-authorization-server",
          socialCallback: false,
          raw,
          contentEncoding: request.headers["content-encoding"],
        });
        const runtime = await loadActiveRuntime(options.kernel, locator, true);
        if (request.method === "OPTIONS") {
          await handlePreflight(
            request,
            reply,
            runtime,
            "/.well-known/oauth-authorization-server",
            options.publicBaseUrl,
          );
          return;
        }
        const allowedOrigin = assertAllowedOrigin(request, runtime, options.publicBaseUrl);
        applyCorsResponseHeaders(reply, allowedOrigin);
        reply.header("x-request-id", String(request.id));

        const fetchRequest = createApplicationAuthFetchRequest({
          request,
          raw,
          canonicalPath: expectedPath,
          omitCookies: true,
          publicBaseUrl: options.publicBaseUrl,
        });
        const pluginResponse = await runtime.auth.handler(fetchRequest);
        const response = await enforceApplicationOAuthMetadata(pluginResponse, {
          kind,
          issuer: runtime.issuer,
          oidc: false,
        });
        await sendApplicationAuthFetchResponse(
          await publicProtocolResponse(response, "/.well-known/oauth-authorization-server"),
          reply,
        );
      },
    });
  }
};

async function loadActiveRuntime(
  kernel: Kernel,
  locator: RealmLocator,
  protocol: boolean,
  tokenManagement = false,
): Promise<AuthRealmRuntime> {
  try {
    return protocol
      ? await kernel.authRealms.resolveProtocol(
          locator,
          tokenManagement ? "token-management" : "access",
        )
      : await kernel.authRealms.resolve(locator);
  } catch (error) {
    if (error instanceof RealmChangedError) {
      throw new ApplicationAuthBoundaryError(
        503,
        "temporarily_unavailable",
        "Authentication policy is changing",
      );
    }
    if (error instanceof InactiveRealmError) {
      throw notFound();
    }
    throw error;
  }
}

async function handlePreflight(
  request: FastifyRequest,
  reply: FastifyReply,
  runtime: AuthRealmRuntime,
  normalizedPath: string,
  publicBaseUrl: string,
): Promise<void> {
  const origin = assertAllowedOrigin(request, runtime, publicBaseUrl, false, true);
  const requestedMethod = request.headers["access-control-request-method"];
  if (
    typeof requestedMethod !== "string" ||
    !assertApplicationAuthPreflightMethod(runtime.routeManifest, requestedMethod, normalizedPath)
  ) {
    throw notFound();
  }

  const requestedHeaders = parseRequestedCorsHeaders(
    request.headers["access-control-request-headers"],
  );
  applyCorsResponseHeaders(reply, origin);
  reply
    .code(204)
    .header("access-control-allow-methods", requestedMethod.toUpperCase())
    .header("access-control-max-age", "600")
    .header("x-request-id", String(request.id));
  if (requestedHeaders.length > 0) {
    reply.header("access-control-allow-headers", requestedHeaders.join(", "));
  }
  await reply.send();
}

function assertAllowedOrigin(
  request: FastifyRequest,
  runtime: AuthRealmRuntime,
  publicBaseUrl: string,
  allowCrossSiteNavigation = false,
  required = false,
): string | undefined {
  const origin = request.headers.origin;
  if (origin === undefined && !required) {
    return undefined;
  }
  if (
    typeof origin === "string" &&
    (origin === publicBaseUrl || runtime.trustedOrigins.includes(origin))
  ) {
    return origin;
  }
  if (typeof origin === "string" && allowCrossSiteNavigation && !required) {
    return undefined;
  }
  throw new ApplicationAuthBoundaryError(403, "access_denied", "Request origin is not allowed");
}

function applyCorsResponseHeaders(reply: FastifyReply, origin: string | undefined): void {
  reply.header("vary", "Origin");
  if (origin) {
    reply.header("access-control-allow-origin", origin);
  }
}

function parseRequestedCorsHeaders(value: string | string[] | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    throw new ApplicationAuthBoundaryError(
      400,
      "invalid_request",
      "Duplicate CORS request header is invalid",
    );
  }
  const headers = value
    .split(",")
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean);
  if (
    new Set(headers).size !== headers.length ||
    headers.some((header) => !ALLOWED_CORS_REQUEST_HEADERS.has(header))
  ) {
    throw new ApplicationAuthBoundaryError(
      403,
      "access_denied",
      "CORS request headers are not allowed",
    );
  }
  return headers;
}

async function auditSocialProviderCallback(input: {
  cookie: string | undefined;
  kernel: Kernel;
  runtime: AuthRealmRuntime;
  provider: ApplicationAuthProviderName;
  requestId: string;
  response: Response;
}): Promise<Response> {
  const location = input.response.headers.get("location");
  let target: URL | null = null;
  try {
    target = location ? new URL(location, input.runtime.issuer) : null;
  } catch {
    target = null;
  }
  const errorCode = target?.searchParams.get("error") ?? null;
  const callbackSucceeded =
    input.response.status >= 300 &&
    input.response.status < 400 &&
    target !== null &&
    errorCode === null;
  const reasonCategory = callbackSucceeded ? "success" : mapSocialCallbackAuditReason(errorCode);
  await input.kernel.applicationAuthAudit.record({
    action: "provider_callback",
    outcome: callbackSucceeded ? "success" : "failure",
    reasonCategory,
    realm: input.runtime.realm,
    secretKeyVersion: input.runtime.secretKeyVersion,
    requestId: input.requestId,
    provider: input.provider,
  });

  // Audit the original provider result before translating its internal error targets.
  const issuer = new URL(input.runtime.issuer);
  if (target?.origin === issuer.origin) {
    const socialPath = issuer.pathname + HEADLESS_BASE_PATH + "/social";
    if (target.pathname === socialPath + "/failure") {
      const accountReturn = accountLinkReturnUrlFromCookie(input.runtime, input.cookie);
      if (accountReturn) {
        return Response.redirect(accountReturn, 302);
      }
      throw new ApplicationAuthRequestError("Social authentication failed");
    }
    if (target.pathname === socialPath + "/error" && reasonCategory === "callback_state_invalid") {
      throw new ApplicationAuthRequestError("Social authentication failed");
    }
  }
  return input.response;
}

function mapSocialCallbackAuditReason(
  errorCode: string | null,
): ApplicationAuthAuditReasonCategory {
  switch (errorCode) {
    case "email_not_found":
      return "provider_email_missing";
    case "signup_disabled":
      return "registration_disabled";
    case "account_not_linked":
      return "implicit_linking_blocked";
    case "email_doesn't_match":
      return "email_mismatch";
    case "account_already_linked_to_different_user":
      return "account_conflict";
    case "unable_to_link_account":
      return "linking_failed";
    case "state_mismatch":
    case "state_not_found":
    case "state_invalid":
      return "callback_state_invalid";
    default:
      return errorCode ? "provider_error" : "unknown";
  }
}

function parseCanonicalApplicationId(value: string): string {
  const result = z.string().uuid().safeParse(value);
  if (!result.success || result.data !== result.data.toLowerCase()) {
    throw notFound();
  }
  return result.data;
}

function notFound(): ApplicationAuthBoundaryError {
  return new ApplicationAuthBoundaryError(
    404,
    "not_found",
    "Application auth endpoint was not found",
  );
}

function classifyBoundaryError(error: Error): {
  statusCode: number;
  oauthError: string;
  publicMessage: string;
  reason: string;
  retryAfterSeconds?: number;
} {
  if (
    error instanceof ApplicationAuthBoundaryError ||
    error instanceof ApplicationHeadlessError ||
    error instanceof ApplicationAuthRequestError ||
    error instanceof ApplicationOAuthResourcePolicyError ||
    error instanceof ApplicationAuthRateLimitError
  ) {
    return {
      statusCode: error.statusCode,
      oauthError: error.oauthError,
      publicMessage: error.message,
      reason: error.name,
      ...(error.statusCode === 503 ? { retryAfterSeconds: 1 } : {}),
      ...(error instanceof ApplicationAuthRateLimitError
        ? { retryAfterSeconds: error.retryAfterSeconds }
        : {}),
    };
  }
  if (error instanceof ApplicationAuthPathError) {
    return {
      statusCode: 400,
      oauthError: "invalid_request",
      publicMessage: error.message,
      reason: error.name,
    };
  }
  const fastifyError = error as Error & {
    code?: string;
    statusCode?: number;
  };
  if (fastifyError.code === "FST_ERR_CTP_BODY_TOO_LARGE") {
    return {
      statusCode: 413,
      oauthError: "invalid_request",
      publicMessage: "Request body is too large",
      reason: fastifyError.code,
    };
  }
  if (
    fastifyError.statusCode !== undefined &&
    fastifyError.statusCode >= 400 &&
    fastifyError.statusCode < 500
  ) {
    return {
      statusCode: 400,
      oauthError: "invalid_request",
      publicMessage: "Application auth request is malformed or unsupported",
      reason: fastifyError.code ?? error.name,
    };
  }
  return {
    statusCode: 503,
    oauthError: "temporarily_unavailable",
    publicMessage: "Application auth request could not be completed",
    retryAfterSeconds: 1,
    reason: error.name || "Error",
  };
}

async function rejectProtocolClient(input: {
  kernel: Kernel;
  request: FastifyRequest;
  reply: FastifyReply;
  runtime: AuthRealmRuntime;
}): Promise<never> {
  const { kernel, runtime, request, reply } = input;
  await kernel.applicationAuthRateLimiter.assertClientAuthenticationFailure({
    realmId: runtime.realm.id,
    ip: request.ip,
    secret: kernel.applicationAuthSecrets.derivePurposeSecret(
      runtime.realm,
      runtime.secretKeyVersion,
      "rate-limit",
    ),
  });
  rejectAuthAttempt("invalid_client");
  reply.header("www-authenticate", 'Basic realm="zaytra-application-auth"');
  throw new ApplicationAuthBoundaryError(
    401,
    "invalid_client",
    "OAuth client authentication is invalid",
  );
}

async function assertApplicationAuthRateLimit(input: {
  kernel: Kernel;
  request: FastifyRequest;
  runtime: AuthRealmRuntime;
  normalizedPath: string;
  raw: RawApplicationAuthRequest;
  protocolClient: ProtocolClient | undefined;
}): Promise<string | undefined> {
  const secret = input.kernel.applicationAuthSecrets.derivePurposeSecret(
    input.runtime.realm,
    input.runtime.secretKeyVersion,
    "rate-limit",
  );
  if (!input.protocolClient) {
    return;
  }
  const { clientId, authentication } = input.protocolClient;
  if (input.normalizedPath === "/oauth2/introspect" || input.normalizedPath === "/oauth2/revoke") {
    await input.kernel.applicationAuthRateLimiter.assertTokenManagement({
      realmId: input.runtime.realm.id,
      operation: input.normalizedPath === "/oauth2/introspect" ? "introspect" : "revoke",
      clientId,
      ip: input.request.ip,
      secret,
    });
    return;
  }
  if (input.normalizedPath === "/oauth2/token") {
    if (authentication) {
      // The first-party client application server makes every exchange from its own
      // IP. Per-user buckets use the forwarded end-user IP; without it only the
      // whole-client ceiling applies. Other confidential clients are not
      // trusted with the end-user IP and keep the per-IP bucket.
      await input.kernel.applicationAuthRateLimiter.assertTokenClient({
        realmId: input.runtime.realm.id,
        clientId,
        secret,
      });
      if (input.request.headers["zaytra-end-user-ip"] !== undefined) {
        const { ip } = readEndUser(input.request);
        await input.kernel.applicationAuthRateLimiter.assertToken({
          realmId: input.runtime.realm.id,
          clientId,
          ip,
          secret,
        });
        return ip;
      }
      return;
    }
    await input.kernel.applicationAuthRateLimiter.assertToken({
      realmId: input.runtime.realm.id,
      clientId,
      ip: input.request.ip,
      secret,
    });
    return;
  }
}

async function assertUserInfoLiveState(input: {
  kernel: Kernel;
  runtime: AuthRealmRuntime;
  authorizationHeader: string | undefined;
}): Promise<readonly string[]> {
  const match = /^Bearer ([^\s]+)$/iu.exec(input.authorizationHeader ?? "");
  if (!match) {
    throw new ApplicationAuthBoundaryError(
      401,
      "invalid_token",
      "Access token is invalid or inactive",
    );
  }
  const result = await input.kernel.applicationTokenValidation.validateAccessToken({
    token: match[1]!,
    realm: input.runtime.realm,
    expectedAudience: input.runtime.resource,
  });
  if (result.status === "unavailable") {
    throw new ApplicationAuthBoundaryError(503, "temporarily_unavailable", "UserInfo unavailable");
  }
  if (result.status !== "active" || !result.scopes.includes("openid")) {
    throw new ApplicationAuthBoundaryError(
      401,
      "invalid_token",
      "Access token is invalid or inactive",
    );
  }
  identifyAuthActor(input.runtime.realm.id, result.userId);
  return result.scopes;
}

function assertSupportedOAuthGrantType(
  normalizedPath: string,
  raw: RawApplicationAuthRequest,
): void {
  if (normalizedPath !== "/oauth2/token" || !raw.body) {
    return;
  }
  const form = requireOAuthProtocolForm(raw);
  const grantType = optionalSingleParameter(form, "grant_type", 64);
  if (grantType && grantType !== "authorization_code" && grantType !== "refresh_token") {
    throw new ApplicationAuthBoundaryError(
      400,
      "unsupported_grant_type",
      "OAuth grant type is unsupported",
    );
  }
}

function requireOAuthProtocolForm(raw: RawApplicationAuthRequest): URLSearchParams {
  if (!raw.body) {
    throw new ApplicationAuthRequestError("OAuth protocol body is required");
  }
  return parseRawSearchParams(raw.body.toString("utf8"));
}

function requireSingleParameter(params: URLSearchParams, name: string, maxLength: number): string {
  const value = optionalSingleParameter(params, name, maxLength);
  if (!value) {
    throw new ApplicationAuthRequestError(`${name} is required`);
  }
  return value;
}

function optionalSingleParameter(
  params: URLSearchParams,
  name: string,
  maxLength: number,
): string | null {
  const values = params.getAll(name);
  if (values.length === 0) {
    return null;
  }
  if (values.length !== 1 || !values[0] || values[0].length > maxLength) {
    throw new ApplicationAuthRequestError(`${name} is invalid`);
  }
  return values[0];
}

// Better Auth may include a native session, user or debug description. Only OAuth representations
// cross this boundary. A browser redirect never needs a response body.
const protocolFields: Record<string, readonly string[]> = {
  "/oauth2/token": [
    "access_token",
    "token_type",
    "expires_in",
    "expires_at",
    "refresh_token",
    "refresh_token_expires_in",
    "id_token",
    "scope",
    "resource",
  ],
  "/oauth2/userinfo": [
    "sub",
    "name",
    "given_name",
    "family_name",
    "preferred_username",
    "picture",
    "email",
    "email_verified",
    "phone_number",
    "phone_number_verified",
    "updated_at",
    "locale",
  ],
};

async function publicProtocolResponse(
  response: Response,
  path: string,
  scopes?: readonly string[],
): Promise<Response> {
  const headers = new Headers(response.headers);
  headers.delete("set-auth-token");
  headers.delete("set-auth-jwt");
  if (response.status >= 300 && response.status < 400) {
    headers.set("referrer-policy", "no-referrer");
    headers.set("cache-control", "no-store");
    return new Response(null, { status: response.status, headers });
  }
  if (path === "/oauth2/token" || path === "/oauth2/userinfo") {
    headers.delete("set-cookie");
  }
  const fields = protocolFields[path];
  if (
    response.ok &&
    (path === "/.well-known/openid-configuration" ||
      path === "/.well-known/oauth-authorization-server")
  ) {
    headers.delete("set-cookie");
    return new Response(response.body, { status: response.status, headers });
  }
  if (response.status === 204) {
    return new Response(null, { status: 204, headers });
  }
  const data = await response.json().catch(() => null);
  const output: Record<string, unknown> = {};
  if (!response.ok) {
    const fallback = response.status >= 500 ? "temporarily_unavailable" : "invalid_request";
    output.error =
      typeof data?.error === "string" && /^[a-z_]{1,64}$/.test(data.error) ? data.error : fallback;
  } else if (path === "/jwks") {
    headers.delete("set-cookie");
    const publicKey = z.object({
      kid: z.string(),
      kty: z.string(),
      alg: z.string().optional(),
      use: z.string().optional(),
      crv: z.string().optional(),
      x: z.string().optional(),
      y: z.string().optional(),
      n: z.string().optional(),
      e: z.string().optional(),
    });
    output.keys = z.array(publicKey).parse(data?.keys);
  } else {
    for (const key of fields ?? []) {
      if (
        path === "/oauth2/userinfo" &&
        key !== "sub" &&
        !scopes?.includes(key.startsWith("email") ? "email" : "profile")
      ) {
        continue;
      }
      const value = data?.[key];
      if (["string", "number", "boolean"].includes(typeof value)) {
        output[key] = value;
      }
    }
  }
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.delete("content-length");
  return new Response(JSON.stringify(output), { status: response.status, headers });
}
