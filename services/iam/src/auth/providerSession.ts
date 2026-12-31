import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { getOAuthProviderState } from "@better-auth/oauth-provider";
import { setSessionCookie } from "better-auth/cookies";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { z } from "zod";
import type { ApplicationHeadlessSession } from "../repositories/ApplicationAuthorizationContextRepository.js";
import type { AuthRealmRuntime } from "./AuthRealmFactory.js";
import type { AuthRealm } from "./AuthScope.js";
import { realmSigner, type createJwtPlugin } from "./realmJwt.js";

// The provider's public oauth_query middleware verifies the entire signed query
// and populates request state before this server-only endpoint runs.
const authorizationState = createAuthEndpoint.serverOnly(
  { method: "POST", body: z.object({ oauth_query: z.string().min(1) }) },
  async () => {
    const state = await getOAuthProviderState();
    if (!state?.query || !state.signedQueryIssuedAt) {
      throw new APIError("BAD_REQUEST", { error: "invalid_request" });
    }
    return {
      query: state.query,
      issuedAt: state.signedQueryIssuedAt.getTime(),
      sessionId: state.postLoginClearedForSession,
    };
  },
);

export function realmEndpoints(realm: AuthRealm, plugin: ReturnType<typeof createJwtPlugin>) {
  return {
    id: "iam-realm" as const,
    endpoints: {
      authorizationState,
      signRealmTokens: realmSigner(plugin),
      providerSession: createAuthEndpoint.serverOnly(
        {
          method: "POST",
          body: z.object({
            realmId: z.string(),
            id: z.string(),
            userId: z.string(),
            token: z.string().min(1),
          }),
        },
        async (ctx) => {
          const { realmId, id, userId, token } = ctx.body;
          const owner = await ctx.context.internalAdapter.findSession(token);
          if (
            realmId !== realm.id ||
            !owner ||
            owner.session.id !== id ||
            owner.user.id !== userId ||
            owner.session.userId !== userId ||
            owner.session.expiresAt <= new Date()
          ) {
            throw new Error("Inactive provider session");
          }
          await setSessionCookie(ctx, owner, false);
          const name = ctx.context.authCookies.sessionToken.name;
          const header = ctx.responseHeaders
            .getSetCookie()
            .find((value) => value.startsWith(name + "="));
          if (!header) {
            throw new Error("Missing provider session");
          }
          return { cookie: header.split(";", 1)[0]! };
        },
      ),
    },
  };
}

export async function sessionCookie(
  runtime: AuthRealmRuntime,
  session: ApplicationHeadlessSession,
) {
  const { realmId, id, userId, token, expiresAt } = session;
  if (realmId !== runtime.realm.id || !userId || expiresAt <= fromEpochMilliseconds(Date.now())) {
    throw new Error("Inactive provider session");
  }
  const result = await runtime.auth.api.providerSession({ body: { realmId, id, userId, token } });
  return result.cookie;
}
