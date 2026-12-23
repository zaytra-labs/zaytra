import {
  assertAuthEffectsRecorded,
  recordAuthEffect,
} from "../services/ApplicationAuthAuditService.js";
import { platformBinding } from "./platformBootstrap.js";
import { OAuthInvariantError } from "./OAuthInvariantError.js";
import { iamTags, InvalidationScope } from "@zaytra/cache";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import {
  createApplicationAuthLiveStateInvalidationEvent,
  type ApplicationAuthLiveStateInvalidationBus,
} from "../events/application-auth/index.js";
import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import { session, authRealm, authUser } from "../repositories/models/index.js";
import type { AuthenticatedApplicationOAuthClient } from "../services/ApplicationOAuthClientAuthenticator.js";
import { parseOAuthScope } from "./applicationOAuthPolicy.js";
import type { AuthRuntimeConfiguration } from "./auth.js";
import type { AuthRealm } from "./AuthScope.js";
import { runProvider } from "./exchangeContext.js";
import {
  closeReplayedGrant,
  InvalidClient,
  InvalidGrant,
  lockRealm,
  prepareExchange,
  type ExchangeRequest,
} from "./grantBinding.js";
import type { SignRealmTokens } from "./realmJwt.js";
import { tokenKey } from "./tokenKey.js";
import { tokenResponse } from "./tokenResponse.js";
import { MAX_TOKEN_BYTES } from "./verifyRealmJwt.js";

class RejectedExchange extends Error {
  constructor(readonly response: Response) {
    super("Token exchange rejected");
  }
}

function rejection(error: string, status = 400) {
  return Response.json(
    { error },
    { status, headers: { "cache-control": "no-store", pragma: "no-cache" } },
  );
}

/** Only an authenticated IAM protocol request can enter the native token handler. */
export async function exchangeTokens(
  db: Database,
  config: Pick<AuthRuntimeConfiguration, "realm" | "resource" | "issuer" | "revision">,
  authentication: AuthenticatedApplicationOAuthClient,
  form: URLSearchParams,
  issue: () => Promise<Response>,
  sign: SignRealmTokens,
  invalidation?: ApplicationAuthLiveStateInvalidationBus,
): Promise<Response> {
  const { realm, resource: audience, revision, issuer } = config;
  const { credentials, secretMatch } = authentication;
  const grantType = form.get("grant_type");
  if (grantType !== "authorization_code" && grantType !== "refresh_token") {
    return rejection("unsupported_grant_type");
  }
  const values = form.getAll(grantType === "authorization_code" ? "code" : "refresh_token");
  if (
    values.length !== 1 ||
    !values[0] ||
    values[0].length > MAX_TOKEN_BYTES ||
    form.getAll("grant_type").length !== 1 ||
    form.getAll("scope").length > 1 ||
    form.getAll("resource").length !== 1 ||
    form.get("resource") !== audience ||
    credentials.realmId !== realm.id ||
    (realm.kind === "platform" &&
      (credentials.clientId !== platformBinding(realm).clientId ||
        audience !== platformBinding(realm).resource)) ||
    credentials.resource !== audience
  ) {
    return rejection("invalid_request");
  }
  const requestedScopes = parseOAuthScope(form.get("scope"));
  if (requestedScopes === null) {
    return rejection("invalid_scope");
  }
  const request: ExchangeRequest = {
    realm,
    audience,
    revision,
    clientId: credentials.clientId,
    clientRevision: credentials.revision,
    previousSecret: secretMatch === "previous",
    grantType,
    requestedScopes,
    key: tokenKey(values[0], grantType),
  };
  const manager = iamTransactions(db);
  if (manager.isInTransaction()) {
    throw new OAuthInvariantError("OAuth exchange requires its own transaction");
  }
  try {
    const result = await manager.run(async () => {
      const tx = manager.getConnection();
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
      await lockRealm(tx, request);
      const prepared = await prepareExchange(tx, request);
      if (prepared.kind === "replay") {
        await closeReplayedGrant(tx, prepared.source);
        await recordAuthEffect(tx, realm.id, "replay_revoked", prepared.source.userId);
        return { response: rejection("invalid_grant"), replay: prepared.source };
      }
      const source = prepared.kind === "refresh" ? prepared.source : undefined;
      const { response, confirmed, candidates } = await runProvider(
        tx,
        request,
        source,
        issue,
        prepared.kind === "refresh" ? prepared.original : undefined,
      );
      assertAuthEffectsRecorded();
      if (!response.ok) {
        // Even a native invalid_grant can follow provider cleanup. Roll it back.
        throw new RejectedExchange(response);
      }
      if (!confirmed) {
        throw new OAuthInvariantError("Missing OAuth issuance confirmation");
      }
      const verified = await tokenResponse(
        tx,
        realm,
        issuer,
        confirmed,
        source,
        response,
        candidates,
        sign,
      );
      await recordAuthEffect(
        tx,
        realm.id,
        source ? "grant_refreshed" : "grant_issued",
        confirmed.userId,
      );
      InvalidationScope.touch(iamTags.grant(confirmed.grantId));
      return { response: verified, replay: undefined };
    });
    if (result.replay && realm.kind === "application") {
      const { grantId, clientId, userId, sessionId } = result.replay;
      await invalidation?.publishAfterCommit(
        createApplicationAuthLiveStateInvalidationEvent({
          kind: "token_family",
          applicationId: realm.applicationId,
          tokenFamilyId: grantId,
          clientId,
          userId,
          sessionId,
        }),
      );
    }
    return result.response;
  } catch (error) {
    if (error instanceof InvalidGrant) {
      return rejection("invalid_grant");
    }
    if (error instanceof InvalidClient) {
      return rejection("invalid_client", 401);
    }
    if (error instanceof RejectedExchange) {
      return error.response;
    }
    throw error;
  }
}

/** Better Auth removes private realm IDs from the session projection passed to consent hooks. */
export async function consentReference(
  db: Database,
  realm: AuthRealm,
  userId: string,
  sessionId: string,
) {
  const [owner] = await iamTransactions(db)
    .getConnection()
    .select({ realmId: session.realmId })
    .from(session)
    .innerJoin(
      authUser,
      and(eq(authUser.realmId, session.realmId), eq(authUser.id, session.userId)),
    )
    .innerJoin(authRealm, eq(authRealm.id, session.realmId))
    .where(
      and(
        eq(session.id, sessionId),
        eq(session.userId, userId),
        eq(session.realmId, realm.id),
        gt(session.expiresAt, sql`clock_timestamp()`),
        eq(authUser.status, "active"),
        eq(authRealm.enabled, true),
        eq(authRealm.kind, realm.kind),
        realm.kind === "application"
          ? eq(authRealm.applicationId, realm.applicationId)
          : isNull(authRealm.applicationId),
      ),
    );
  if (!owner) {
    throw new OAuthInvariantError("OAuth authorization is outside the current realm");
  }
  return owner.realmId;
}
