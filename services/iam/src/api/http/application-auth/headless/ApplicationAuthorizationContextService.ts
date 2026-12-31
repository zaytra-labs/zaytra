import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { APIError } from "better-auth/api";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { readBetterAuthRedirect } from "../../../../auth/AuthOperations.js";
import { createHash } from "node:crypto";
import type { AuthRealmRuntime } from "../../../../auth/AuthRealmFactory.js";
import type { ApplicationAuthSecretService } from "../../../../services/ApplicationAuthSecretService.js";
import type { ApplicationAuthorizationContextRepository } from "../../../../repositories/ApplicationAuthorizationContextRepository.js";
import type { ApplicationOAuthClientRepository } from "../../../../repositories/ApplicationOAuthClientRepository.js";
import type { ApplicationAuthorizationContext } from "../../../../repositories/models/application-auth.js";
import { ApplicationAuthRequestError } from "../rawRequestBridge.js";

import {
  AUTHORIZATION_CONTEXT_TTL_SECONDS as CONTEXT_TTL_SECONDS,
  HEADLESS_TRANSACTION_MAX_LIFETIME_SECONDS,
} from "../../../../auth/applicationAuthSessionPolicy.js";
export const HEADLESS_TRANSACTION_TTL_SECONDS = CONTEXT_TTL_SECONDS;
export const HEADLESS_TRANSACTION_MAX_FAILED_ATTEMPTS = 5;
const POST_LOGIN_RETURN_PATH = "/oauth2/continue";
export interface ActiveApplicationAuthorizationContext {
  opaqueId: string;
  context: ApplicationAuthorizationContext;
}

export interface CreateHeadlessTransactionInput {
  clientId: string;
  redirectUri: string;
  scope: string;
  resource?: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  codeChallengeMethod: string;
}

/** Raised when a headless transaction is unknown, consumed, expired or exhausted. */
export class ApplicationHeadlessTransactionExpiredError extends Error {
  constructor() {
    super("Authentication transaction is expired or already used");
    this.name = "ApplicationHeadlessTransactionExpiredError";
  }
}

export class ApplicationAuthorizationContextService {
  constructor(
    private readonly contexts: ApplicationAuthorizationContextRepository,
    private readonly clients: ApplicationOAuthClientRepository,
    private readonly secrets: ApplicationAuthSecretService,
  ) {}

  async createHeadless(
    runtime: AuthRealmRuntime,
    input: CreateHeadlessTransactionInput,
  ): Promise<ActiveApplicationAuthorizationContext> {
    const client = await this.clients.findActiveAuthorizationClient(runtime.realm, input.clientId);
    if (!client) {
      throw new ApplicationAuthRequestError("Authorization client is invalid");
    }
    if (!client.redirectUris.includes(input.redirectUri)) {
      throw new ApplicationAuthRequestError("Authorization redirect URI is invalid");
    }
    const scopes = input.scope.split(" ").filter(Boolean);
    if (
      scopes.length === 0 ||
      new Set(scopes).size !== scopes.length ||
      scopes.some((scope) => !client.scopes.includes(scope))
    ) {
      throw new ApplicationAuthRequestError("Authorization scopes are invalid");
    }
    if (input.resource !== undefined && input.resource !== runtime.resource) {
      throw new ApplicationAuthRequestError("Authorization resource is invalid");
    }
    if (input.codeChallengeMethod !== "S256") {
      throw new ApplicationAuthRequestError("PKCE method is invalid");
    }
    if (!/^[A-Za-z0-9_-]{43,128}$/u.test(input.codeChallenge)) {
      throw new ApplicationAuthRequestError("PKCE code challenge is invalid");
    }
    if (input.state.length < 16 || input.state.length > 2048) {
      throw new ApplicationAuthRequestError("Authorization state is invalid");
    }
    if (input.nonce.length < 16 || input.nonce.length > 2048) {
      throw new ApplicationAuthRequestError("Authorization nonce is invalid");
    }
    return this.contexts.create(runtime.realm, {
      clientId: input.clientId,
      secretKeyVersion: runtime.secretKeyVersion,
      redirectUri: input.redirectUri,
      postLoginReturnPath: POST_LOGIN_RETURN_PATH,
      state: input.state,
      nonce: input.nonce,
      codeChallenge: input.codeChallenge,
      codeChallengeMethod: "S256",
      scopes,
      resource: runtime.resource,
      channel: "headless",
    });
  }

  /**
   * Atomically claim a headless step: the presented transaction is consumed
   * and replaced by a fresh one. A concurrent duplicate of the same step finds
   * the old id consumed and fails with `transaction_expired`.
   */
  async rotateHeadless(
    runtime: AuthRealmRuntime,
    clientId: string,
    transactionId: string,
    preserveFactor = false,
  ): Promise<ActiveApplicationAuthorizationContext> {
    const context = await this.contexts.findActive(runtime.realm, transactionId);
    if (
      !context ||
      context.secretKeyVersion !== runtime.secretKeyVersion ||
      context.channel !== "headless" ||
      context.clientId !== clientId ||
      context.resource !== runtime.resource ||
      context.startedAt <=
        fromEpochMilliseconds(Date.now() - HEADLESS_TRANSACTION_MAX_LIFETIME_SECONDS * 1_000)
    ) {
      throw new ApplicationHeadlessTransactionExpiredError();
    }
    const rotated = await this.contexts.rotate(runtime.realm, transactionId, preserveFactor);
    if (!rotated) {
      throw new ApplicationHeadlessTransactionExpiredError();
    }
    return rotated;
  }

  /** Count a failed credential step; returns true when the transaction was exhausted. */
  async recordHeadlessFailure(
    runtime: AuthRealmRuntime,
    active: ActiveApplicationAuthorizationContext,
  ): Promise<boolean> {
    const result = await this.contexts.recordFailure(
      runtime.realm,
      active.opaqueId,
      HEADLESS_TRANSACTION_MAX_FAILED_ATTEMPTS,
    );
    return result === null || result.exhausted;
  }

  async consume(
    runtime: AuthRealmRuntime,
    active: ActiveApplicationAuthorizationContext,
  ): Promise<void> {
    const consumed = await this.contexts.consume(runtime.realm, active.opaqueId);
    if (!consumed) {
      throw new ApplicationAuthRequestError("Authorization context is unavailable or expired");
    }
  }

  buildSignedOAuthQuery(runtime: AuthRealmRuntime, active: ActiveApplicationAuthorizationContext) {
    return this.authorize(runtime, active);
  }

  private async authorize(
    runtime: AuthRealmRuntime,
    active: ActiveApplicationAuthorizationContext,
  ): Promise<string> {
    if (
      active.context.realmId !== runtime.realm.id ||
      active.context.resource !== runtime.resource
    ) {
      throw new ApplicationAuthRequestError("Authorization context client is unavailable");
    }
    const redirectUri = await this.resolveBoundRedirectUri(runtime, active);
    if (hashValue(POST_LOGIN_RETURN_PATH) !== active.context.postLoginReturnPathHash) {
      throw new ApplicationAuthRequestError("Authorization context redirect binding is invalid");
    }

    const context = active.context;
    const now = Date.now();
    if (
      context.secretKeyVersion !== runtime.secretKeyVersion ||
      context.expiresAt <= fromEpochMilliseconds(now) ||
      context.startedAt <=
        fromEpochMilliseconds(now - HEADLESS_TRANSACTION_MAX_LIFETIME_SECONDS * 1000)
    ) {
      throw new ApplicationAuthRequestError("Authorization context expired");
    }
    const params = new URLSearchParams();
    params.set("client_id", active.context.clientId);
    params.set("response_type", "code");
    params.set("redirect_uri", redirectUri);
    params.set("scope", active.context.scopes.join(" "));
    params.set("state", active.context.state);
    params.set("nonce", active.context.nonce);
    params.set("code_challenge", active.context.codeChallenge);
    params.set("code_challenge_method", "S256");
    params.set("resource", active.context.resource);
    const headers = new Headers({ accept: "application/json" });
    const response = await runtime.auth.handler(
      new Request(`${runtime.issuer}/oauth2/authorize?${params}`, { headers, redirect: "manual" }),
    );
    const location = await readBetterAuthRedirect(response);
    const target = location && new URL(location, runtime.issuer);
    if (
      !target ||
      target.origin !== new URL(runtime.issuer).origin ||
      target.pathname !== runtime.basePath + "/internal/authorization-query" ||
      target.hash ||
      target.username ||
      target.password
    ) {
      throw new ApplicationAuthRequestError("Unexpected authorization step");
    }
    const raw = target.search.slice(1);
    const signed = await this.verifySignedOAuthQuery(runtime, raw);
    if (
      signed.clientId !== context.clientId ||
      signed.redirectUri !== redirectUri ||
      signed.state !== context.state ||
      signed.nonce !== context.nonce ||
      signed.codeChallenge !== context.codeChallenge ||
      signed.scopes.join(" ") !== context.scopes.join(" ") ||
      context.expiresAt <= fromEpochMilliseconds(Date.now())
    ) {
      throw new ApplicationAuthRequestError("Authorization request changed");
    }
    return raw;
  }

  async resolveBoundRedirectUri(
    runtime: AuthRealmRuntime,
    active: ActiveApplicationAuthorizationContext,
  ): Promise<string> {
    if (
      active.context.realmId !== runtime.realm.id ||
      active.context.resource !== runtime.resource
    ) {
      throw new ApplicationAuthRequestError("Authorization context does not match the realm");
    }
    const client = await this.clients.findActiveAuthorizationClient(
      runtime.realm,
      active.context.clientId,
    );
    if (!client || active.context.scopes.some((scope) => !client.scopes.includes(scope))) {
      throw new ApplicationAuthRequestError("Authorization scopes are unavailable");
    }
    const redirectUri = client.redirectUris.find(
      (candidate) => hashValue(candidate) === active.context.redirectUriHash,
    );
    if (!redirectUri) {
      throw new ApplicationAuthRequestError("Authorization context redirect binding is invalid");
    }
    return redirectUri;
  }

  async assertOAuthRedirectTarget(
    runtime: AuthRealmRuntime,
    active: ActiveApplicationAuthorizationContext,
    target: string,
  ): Promise<void> {
    const redirectUri = await this.resolveBoundRedirectUri(runtime, active);
    if (!isBoundOAuthRedirectTarget(target, redirectUri, runtime.issuer, active.context.state)) {
      throw new ApplicationAuthRequestError("Authorization redirect target is invalid");
    }
  }

  private async verifySignedOAuthQuery(
    runtime: AuthRealmRuntime,
    rawQuery: string,
  ): Promise<{
    clientId: string;
    redirectUri: string;
    state: string;
    nonce: string;
    codeChallenge: string;
    scopes: string[];
  }> {
    const params = new URLSearchParams(rawQuery);
    if (
      !(await verifyOAuthQueryParams(
        rawQuery,
        this.secrets.deriveRealmSecret(runtime.realm, runtime.secretKeyVersion),
      ))
    ) {
      throw new ApplicationAuthRequestError("Signed authorization query is invalid");
    }

    const expiresAt = Number(single(params, "exp", 1, 16)) * 1_000;
    const state = await runtime.auth.api
      .authorizationState({ body: { oauth_query: rawQuery } })
      .catch((error: unknown) => {
        if (
          error instanceof APIError &&
          error.statusCode === 400 &&
          (error.body?.error === "invalid_signature" || error.body?.error === "invalid_request")
        ) {
          throw new ApplicationAuthRequestError("Signed authorization query is invalid");
        }
        throw error;
      });
    const now = Date.now();
    const issuedAt = state.issuedAt;
    const authorized = new URLSearchParams(state.query);
    if (
      !Number.isSafeInteger(expiresAt) ||
      !Number.isSafeInteger(issuedAt) ||
      expiresAt <= now ||
      expiresAt > now + CONTEXT_TTL_SECONDS * 1_000 ||
      issuedAt > now + 60_000 ||
      expiresAt - issuedAt > CONTEXT_TTL_SECONDS * 1_000 ||
      issuedAt >= expiresAt
    ) {
      throw new ApplicationAuthRequestError("Signed authorization query is expired or invalid");
    }
    if (single(authorized, "response_type", 1, 16) !== "code") {
      throw new ApplicationAuthRequestError("Authorization response type is invalid");
    }
    if (authorized.has("prompt") || state.sessionId !== undefined) {
      throw new ApplicationAuthRequestError("Unexpected interactive authorization step");
    }
    if (single(authorized, "code_challenge_method", 1, 16) !== "S256") {
      throw new ApplicationAuthRequestError("PKCE method is invalid");
    }
    const resources = authorized.getAll("resource");
    if (resources.length !== 1 || resources[0] !== runtime.resource) {
      throw new ApplicationAuthRequestError("Authorization resource is invalid");
    }
    const scope = single(authorized, "scope", 1, 2048).split(" ").filter(Boolean);
    if (scope.length === 0 || new Set(scope).size !== scope.length) {
      throw new ApplicationAuthRequestError("Authorization scopes are invalid");
    }
    return {
      clientId: single(authorized, "client_id", 1, 512),
      redirectUri: single(authorized, "redirect_uri", 1, 2048),
      state: single(authorized, "state", 16, 2048),
      nonce: single(authorized, "nonce", 16, 2048),
      codeChallenge: single(authorized, "code_challenge", 43, 128),
      scopes: scope,
    };
  }
}

function single(
  params: URLSearchParams,
  name: string,
  minLength: number,
  maxLength: number,
): string {
  const values = params.getAll(name);
  const value = values[0];
  if (
    values.length !== 1 ||
    value === undefined ||
    value.length < minLength ||
    value.length > maxLength
  ) {
    throw new ApplicationAuthRequestError(`Authorization query parameter ${name} is invalid`);
  }
  return value;
}

function hashValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}

function isBoundOAuthRedirectTarget(
  targetValue: string,
  registeredValue: string,
  issuer: string,
  state: string,
): boolean {
  if (targetValue.length > 16_384) {
    return false;
  }
  let target: URL;
  let registered: URL;
  try {
    target = new URL(targetValue);
    registered = new URL(registeredValue);
  } catch {
    return false;
  }
  if (
    target.protocol !== registered.protocol ||
    target.username !== registered.username ||
    target.password !== registered.password ||
    target.host !== registered.host ||
    target.pathname !== registered.pathname ||
    target.hash !== registered.hash
  ) {
    return false;
  }
  const params = target.searchParams;
  if (
    params.getAll("iss").length !== 1 ||
    params.get("iss") !== issuer ||
    params.getAll("state").length !== 1 ||
    params.get("state") !== state ||
    params.getAll("code").length + params.getAll("error").length !== 1 ||
    !(params.get("code") || params.get("error"))
  ) {
    return false;
  }
  const targetEntries = [...params.entries()];
  return [...registered.searchParams.entries()].every(([registeredName, registeredValue]) =>
    targetEntries.some(
      ([targetName, targetValue]) =>
        targetName === registeredName && targetValue === registeredValue,
    ),
  );
}
