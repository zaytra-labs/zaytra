import { instantParam } from "@zaytra/drizzle-query";
import { OAuthInvariantError } from "./OAuthInvariantError.js";
import type { RefreshCandidate } from "./exchangeContext.js";
import { decodeProtectedHeader } from "jose";
import { isDeepStrictEqual } from "node:util";
import { accessHash, type SignRealmTokens } from "./realmJwt.js";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../infrastructure/db/database.js";
import { findSigningKey } from "../repositories/ApplicationTokenValidationRepository.js";
import { applicationOauthRefreshToken as refresh } from "../repositories/models/index.js";
import { hasExactStringValues } from "./applicationOAuthPolicy.js";
import type { AuthRealm } from "./AuthScope.js";
import {
  InvalidGrant,
  livePredecessor,
  requireLiveGrant,
  type GrantBinding,
} from "./grantBinding.js";
import { tokenKey } from "./tokenKey.js";
import { accessClaims, MAX_TOKEN_BYTES, verifyRealmJwt } from "./verifyRealmJwt.js";

const token = z.string().min(1).max(MAX_TOKEN_BYTES);
const responseFields = z.object({
  access_token: token,
  token_type: z.literal("Bearer"),
  expires_at: z.number().int().positive(),
  scope: z.string().min(1),
  id_token: token.optional(),
  refresh_token: token.optional(),
  resource: z.string().optional(),
});

// Dropping offline access may yield a narrowed, one-use successor or end
// the chain immediately. A terminal token can never renew itself.
export function refreshDisposition(
  grant: GrantBinding,
  source: GrantBinding | undefined,
  issued: string | undefined,
  candidates: readonly RefreshCandidate[],
) {
  const offline = grant.scopes.includes("offline_access");
  const eligible = source ? source.scopes.includes("offline_access") : offline;
  if ((offline && !issued) || (!eligible && issued) || candidates.length !== Number(!!issued)) {
    throw new OAuthInvariantError("Unexpected OAuth refresh response");
  }
  if (!issued) {
    return null;
  }
  const [row] = candidates;
  if (
    !row ||
    !row.id ||
    row.id === grant.predecessorId ||
    row.revoked ||
    row.token !== tokenKey(issued, "refresh_token") ||
    row.authorizationCodeId !== grant.codeId ||
    row.clientId !== grant.clientId ||
    row.userId !== grant.userId ||
    row.sessionId !== grant.sessionId ||
    row.referenceId !== grant.realmId ||
    !hasExactStringValues(row.resources, [grant.audience]) ||
    !hasExactStringValues(row.scopes, grant.scopes) ||
    typeof row.expiresAt !== "string" ||
    typeof row.createdAt !== "string"
  ) {
    throw new OAuthInvariantError("Unbound OAuth refresh token");
  }
  return row;
}

async function finishRefresh(
  db: Database,
  grant: GrantBinding,
  source: GrantBinding | undefined,
  issued: string | undefined,
  candidates: readonly RefreshCandidate[],
) {
  const next = refreshDisposition(grant, source, issued, candidates);
  const { realmId, grantId, predecessorId } = grant;
  if (source) {
    const consumed = await db
      .update(refresh)
      .set({
        revoked: sql`clock_timestamp()`,
        rotatedAt: next ? sql`clock_timestamp()` : null,
        endReason: next ? "rotated" : "consumed",
      })
      .where(livePredecessor(source))
      .returning({ id: refresh.id });
    if (consumed.length !== 1) {
      throw new InvalidGrant();
    }
  }
  if (next) {
    await db.insert(refresh).values({
      realmId,
      grantId,
      predecessorId: predecessorId ?? null,
      id: next.id,
      userId: grant.userId,
      clientId: grant.clientId,
      sessionId: grant.sessionId,
      authorizationCodeId: grant.codeId,
      referenceId: realmId,
      token: next.token,
      resources: [grant.audience],
      scopes: [...grant.scopes],
      createdAt: next.createdAt,
      authTime: next.authTime,
      requestedUserInfoClaims: next.requestedUserInfoClaims,
      confirmation: next.confirmation,
      expiresAt: sql`least(${instantParam(next.expiresAt)}, ${instantParam(grant.deadline)})`,
    });
  }
  const rows = await db
    .select({
      id: refresh.id,
      token: refresh.token,
      userId: refresh.userId,
      clientId: refresh.clientId,
      sessionId: refresh.sessionId,
      referenceId: refresh.referenceId,
      codeId: refresh.authorizationCodeId,
      scopes: refresh.scopes,
      resources: refresh.resources,
      predecessorId: refresh.predecessorId,
      revoked: refresh.revoked,
      endReason: refresh.endReason,
      expiry: refresh.expiresAt,
      bounded: sql<boolean>`${refresh.expiresAt} <= ${instantParam(grant.deadline)}`,
    })
    .from(refresh)
    .where(
      and(
        eq(refresh.realmId, realmId),
        eq(refresh.grantId, grantId),
        predecessorId
          ? or(
              eq(refresh.id, predecessorId),
              eq(refresh.predecessorId, predecessorId),
              isNull(refresh.revoked),
            )
          : undefined,
      ),
    );
  if (rows.length !== Number(!!source) + Number(!!next)) {
    throw new OAuthInvariantError("Unexpected OAuth refresh lineage");
  }
  if (source) {
    const original = rows.find((row) => row.id === predecessorId);
    if (!original) {
      throw new OAuthInvariantError("Missing OAuth predecessor");
    }
    if (!original.revoked || original.endReason !== (next ? "rotated" : "consumed")) {
      throw new OAuthInvariantError("Unclaimed OAuth predecessor");
    }
  }
  if (!issued) {
    return null;
  }
  const row = rows.find((item) => item.token === tokenKey(issued, "refresh_token"));
  if (
    !row ||
    row.id !== next?.id ||
    row.revoked ||
    !row.bounded ||
    row.predecessorId !== (predecessorId ?? null) ||
    row.userId !== grant.userId ||
    row.clientId !== grant.clientId ||
    row.sessionId !== grant.sessionId ||
    row.referenceId !== realmId ||
    row.codeId !== grant.codeId ||
    !hasExactStringValues(row.scopes, grant.scopes) ||
    !hasExactStringValues(row.resources, [grant.audience])
  ) {
    throw new OAuthInvariantError("Unbound OAuth successor");
  }
  return row.expiry;
}

export async function tokenResponse(
  db: Database,
  realm: AuthRealm,
  issuer: string,
  grant: GrantBinding,
  source: GrantBinding | undefined,
  response: Response,
  candidates: readonly RefreshCandidate[],
  sign: SignRealmTokens,
) {
  const parsed = responseFields.safeParse(await response.json());
  if (!parsed.success) {
    throw new OAuthInvariantError("Invalid OAuth token response");
  }
  const body = parsed.data;
  // This map is private to one realm and one response. Never reuse keys across exchanges.
  const keyReads = new Map<string, ReturnType<typeof findSigningKey>>();
  const keys = {
    findSigningKey(owner: AuthRealm, kid: string) {
      if (owner.id !== realm.id) {
        throw new OAuthInvariantError("Signing realm changed");
      }
      let read = keyReads.get(kid);
      if (!read) {
        read = findSigningKey(db, realm, kid);
        keyReads.set(kid, read);
      }
      return read;
    },
  };
  const payload = await verifyRealmJwt(keys, realm, body.access_token, "access");
  if (
    !payload ||
    (payload.aud !== grant.audience &&
      !(
        grant.scopes.includes("openid") &&
        hasExactStringValues(payload.aud, [grant.audience, issuer + "/oauth2/userinfo"])
      ))
  ) {
    throw new OAuthInvariantError("Unexpected provider audience");
  }
  const verified = accessClaims.safeParse({ ...payload, aud: grant.audience });
  if (!verified.success || !Number.isSafeInteger(grant.deadlineSeconds)) {
    throw new OAuthInvariantError("Invalid OAuth access claims or deadline");
  }
  const claims = verified.data;
  const scope = grant.scopes.join(" ");
  if (
    typeof payload?.jti !== "string" ||
    !payload.jti ||
    claims.iss !== issuer ||
    claims.aud !== grant.audience ||
    claims.sub !== grant.userId ||
    claims.client_id !== grant.clientId ||
    claims.azp !== grant.clientId ||
    claims.sid !== grant.sessionId ||
    claims.token_family_id !== grant.grantId ||
    claims.scope !== scope ||
    body.scope !== scope ||
    (body.resource !== undefined && body.resource !== grant.audience) ||
    claims.exp !== body.expires_at ||
    (realm.kind === "platform"
      ? claims.actor_type !== "platform_user" || claims.application_id !== undefined
      : claims.actor_type !== "application_user" || claims.application_id !== realm.applicationId)
  ) {
    throw new OAuthInvariantError("Unbound OAuth access token");
  }
  if (grant.scopes.includes("openid") !== !!body.id_token) {
    throw new OAuthInvariantError("Unexpected OAuth ID token");
  }
  const id = body.id_token ? await verifyRealmJwt(keys, realm, body.id_token, "id") : undefined;
  if (body.id_token) {
    if (
      !id ||
      id.iss !== issuer ||
      id.sub !== grant.userId ||
      id.sid !== grant.sessionId ||
      id.aud !== grant.clientId ||
      id.at_hash !== accessHash(body.access_token) ||
      id.token_family_id !== undefined
    ) {
      throw new OAuthInvariantError("Unbound OAuth ID token");
    }
  }
  const refreshExpiry = await finishRefresh(db, grant, source, body.refresh_token, candidates);
  claims.exp = Math.min(grant.deadlineSeconds, claims.exp);
  const access = { ...payload, aud: grant.audience, exp: claims.exp };
  // The provider signatures and ID token binding were already checked above.
  // Reuse the exact bytes when neither the resource nor the lifetime changes.
  let signed: Awaited<ReturnType<SignRealmTokens>> = {
    access: body.access_token,
    identity: body.id_token,
  };
  if (payload.aud !== access.aud || payload.exp !== access.exp) {
    signed = await sign({
      access,
      accessKey: decodeProtectedHeader(body.access_token).kid!,
      identity: id ?? undefined,
      identityKey: body.id_token ? decodeProtectedHeader(body.id_token).kid : undefined,
    });
    const actual = await verifyRealmJwt(keys, realm, signed.access, "access");
    const identity = signed.identity
      ? await verifyRealmJwt(keys, realm, signed.identity, "id")
      : undefined;
    if (
      !isDeepStrictEqual(actual, access) ||
      !isDeepStrictEqual(identity, id ? { ...id, at_hash: accessHash(signed.access) } : undefined)
    ) {
      throw new OAuthInvariantError("Invalid final OAuth signature or claims");
    }
  }
  await requireLiveGrant(db, realm, grant);

  const remaining = await remainingLifetime(db, claims, refreshExpiry);
  return Response.json(
    {
      access_token: signed.access,
      token_type: body.token_type,
      scope,
      expires_at: claims.exp,
      expires_in: remaining.access,
      ...(body.resource ? { resource: body.resource } : {}),
      ...(signed.identity ? { id_token: signed.identity } : {}),
      ...(body.refresh_token
        ? {
            refresh_token: body.refresh_token,
            refresh_token_expires_in: Math.max(0, remaining.refresh!),
          }
        : {}),
    },
    { headers: { "cache-control": "no-store", pragma: "no-cache" } },
  );
}

/** The optional SQL clock lets boundary cases use exact PostgreSQL timestamps. */
export async function remainingLifetime(
  db: Database,
  claims: Pick<z.infer<typeof accessClaims>, "exp" | "iat" | "nbf">,
  refreshExpiry: string | null,
  clock = sql`clock_timestamp()`,
) {
  // One final PostgreSQL instant, with no Date truncation of fractional seconds.
  const {
    rows: [remaining],
  } = await db.execute<{
    access: number;
    refresh: number | null;
    valid: boolean;
  }>(sql`WITH instant AS MATERIALIZED (SELECT ${clock} AS t)
    SELECT floor(${claims.exp}::numeric - extract(epoch FROM t))::int AS access,
      floor(extract(epoch FROM (${instantParam(refreshExpiry)} - t)))::int AS refresh,
      (${claims.iat}::numeric <= extract(epoch FROM t) + 30
        AND ${claims.nbf ?? 0}::numeric <= extract(epoch FROM t)
        AND coalesce(${instantParam(refreshExpiry)} > t, true)) AS valid
    FROM instant`);
  if (!remaining.valid || remaining.access < 1 || claims.iat >= claims.exp) {
    throw new InvalidGrant();
  }
  return remaining;
}
