import { OAuthInvariantError } from "./OAuthInvariantError.js";
import { createHash } from "node:crypto";
import { createAuthEndpoint } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { signJWT } from "better-auth/plugins/jwt";
import type { JWTPayload } from "jose";
import { z } from "zod";
import {
  SIGNING_KEY_ROTATION_SECONDS,
  SIGNING_KEY_GRACE_SECONDS,
} from "./applicationAuthSessionPolicy.js";

export function createJwtPlugin(issuer: string, audience: string): ReturnType<typeof jwt> {
  return jwt({
    disableSettingJwtHeader: true,
    jwt: { issuer, audience },
    jwks: {
      keyPairConfig: { alg: "EdDSA", crv: "Ed25519" },
      rotationInterval: SIGNING_KEY_ROTATION_SECONDS,
      gracePeriod: SIGNING_KEY_GRACE_SECONDS,
    },
  });
}

// OIDC Core 3.1.3.6 for this realm's Ed25519 keys.
export function accessHash(token: string) {
  return createHash("sha512").update(token, "ascii").digest().subarray(0, 32).toString("base64url");
}

export interface RealmTokens {
  access: JWTPayload;
  accessKey: string;
  identity?: JWTPayload;
  identityKey?: string;
}

export type SignRealmTokens = (
  input: RealmTokens,
) => Promise<{ access: string; identity?: string }>;

/** Server-only finalization uses the configured local key store and honors the provider's kid. */
export function realmSigner(plugin: ReturnType<typeof createJwtPlugin>) {
  return createAuthEndpoint.serverOnly(
    {
      method: "POST",
      body: z.object({
        access: z.record(z.string(), z.unknown()),
        accessKey: z.string().min(1),
        identity: z.record(z.string(), z.unknown()).optional(),
        identityKey: z.string().min(1).optional(),
      }),
    },
    async (ctx) => {
      const { access, accessKey, identity, identityKey } = ctx.body;
      if (!!identity !== !!identityKey) {
        throw new OAuthInvariantError("Missing identity key");
      }
      const options = plugin.options;
      const token = await signJWT(ctx, {
        options,
        header: { typ: "at+jwt" },
        signingKeyId: accessKey,
        payload: access,
      });
      if (!identity) {
        return { access: token };
      }
      const id = await signJWT(ctx, {
        options,
        signingKeyId: identityKey,
        payload: { ...identity, at_hash: accessHash(token) },
      });
      return { access: token, identity: id };
    },
  );
}
