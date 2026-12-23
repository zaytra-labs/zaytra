import { ADMIN_SCOPES } from "./applicationOAuthPolicy.js";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../infrastructure/db/database.js";
import {
  authRealm,
  authConfiguration,
  applicationAuthOrigin as origin,
  applicationOauthClient as client,
  applicationOauthResource as resource,
  applicationOauthClientResource as link,
} from "../repositories/models/index.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";

export const ADMIN_CLIENT_ID = "zaytra-admin";
export const ADMIN_RESOURCE = "urn:zaytra:admin";
export const OPS_CLIENT_ID = "zaytra-ops";
export const OPS_RESOURCE = "urn:zaytra:ops";

export function platformBinding(realm: { mode?: "OPERATOR" }) {
  return realm.mode === "OPERATOR"
    ? { clientId: OPS_CLIENT_ID, resource: OPS_RESOURCE }
    : { clientId: ADMIN_CLIENT_ID, resource: ADMIN_RESOURCE };
}

const scopes = [...ADMIN_SCOPES];
const codec = new OAuthClientSecretCodec();

const callbacks = z
  .array(
    z
      .string()
      .url()
      .refine((value) => {
        const url = new URL(value);
        return (
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          url.pathname.startsWith("/api/auth/") &&
          (url.protocol === "https:" ||
            (url.protocol === "http:" &&
              ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
        );
      }),
  )
  .nonempty();

export interface PlatformSettings {
  clientSecret: string;
  callbackUrls: string[];
  verificationRequired: boolean;
  ops?: { clientSecret: string; callbackUrls: string[] };
}

export function readPlatformSettings(env: NodeJS.ProcessEnv): PlatformSettings {
  try {
    const clientSecret = z
      .string()
      .regex(/^[A-Za-z0-9_-]{43,}$/)
      .parse(env.ADMIN_AUTH_CLIENT_SECRET);
    const callbackUrls = callbacks.parse(JSON.parse(env.ADMIN_AUTH_CALLBACK_URLS ?? "null"));
    const verificationRequired =
      z.enum(["false", "true"]).parse(env.IAM_REQUIRE_EMAIL_VERIFICATION ?? "false") === "true";
    const ops =
      env.OPS_AUTH_CLIENT_SECRET !== undefined || env.OPS_AUTH_CALLBACK_URLS !== undefined
        ? {
            clientSecret: z
              .string()
              .regex(/^[A-Za-z0-9_-]{43,}$/)
              .parse(env.OPS_AUTH_CLIENT_SECRET),
            callbackUrls: callbacks.parse(JSON.parse(env.OPS_AUTH_CALLBACK_URLS ?? "null")),
          }
        : undefined;
    if (ops) {
      validateOrigins({ clientSecret, callbackUrls, verificationRequired, ops });
    }
    return {
      clientSecret,
      callbackUrls: [...new Set(callbackUrls)].sort(),
      verificationRequired,
      ops,
    };
  } catch {
    throw new Error("Invalid platform OAuth secret, callback URLs or email verification policy");
  }
}

function validateOrigins({ clientSecret, callbackUrls, ops }: PlatformSettings) {
  if (!ops) {
    return;
  }
  const host = (url: string) => new URL(url).hostname.replace(/\.$/, "");
  const admin = new Set(callbackUrls.map(host));
  if (
    callbackUrls.some((url) => new URL(url).pathname !== "/api/auth/callback") ||
    ops.clientSecret === clientSecret ||
    !ops.callbackUrls.length ||
    ops.callbackUrls.some(
      (url) => admin.has(host(url)) || new URL(url).pathname !== "/api/auth/callback",
    )
  ) {
    throw new Error("Ops requires a separate hostname, client secret and callback");
  }
}

function sameValues(actual: readonly string[] | null, expected: readonly string[]) {
  return actual?.length === expected.length && expected.every((item) => actual.includes(item));
}

/** The lock is transaction-scoped, so two cold replicas either agree or fail readiness. */
export async function bootstrapPlatform(
  db: Database,
  settings: PlatformSettings,
  activeKeyVersion = 1,
) {
  validateOrigins(settings);
  const { verificationRequired, ops } = settings;
  const clients = [
    { ...platformBinding({}), name: "Admin", ...settings },
    ...(ops ? [{ ...platformBinding({ mode: "OPERATOR" }), name: "Ops", ...ops }] : []),
  ];
  const origins = [
    ...new Set(clients.flatMap((c) => c.callbackUrls.map((url) => new URL(url).origin))),
  ];
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended('iam.platform.bootstrap',0))`,
    );
    const [created] = await tx
      .insert(authRealm)
      .values({ kind: "platform", enabled: true })
      .onConflictDoNothing()
      .returning();
    if (created) {
      const realmId = created.id;
      await tx.insert(authConfiguration).values({
        realmId,
        resource: null,
        registrationMode: "open",
        passwordSignInEnabled: true,
        passwordSignUpEnabled: true,
        passwordResetEnabled: true,
        emailOtpSignInEnabled: true,
        emailVerificationRequired: verificationRequired,
        secretKeyVersion: activeKeyVersion,
        accessTokenTtlSeconds: 300,
        sessionTtlSeconds: 604800,
        refreshTokenTtlSeconds: 604800,
      });
      await tx.insert(origin).values(origins.map((value) => ({ realmId, origin: value })));
      for (const { clientId, resource: audience, clientSecret, callbackUrls, name } of clients) {
        await tx.insert(resource).values({
          realmId,
          id: sql`uuidv7()::text`,
          identifier: audience,
          name,
          allowedScopes: scopes,
        });
        await tx.insert(client).values({
          realmId,
          id: sql`uuidv7()::text`,
          clientId,
          clientSecret: codec.hash(clientSecret),
          name: "Zaytra " + name,
          public: false,
          type: "web",
          skipConsent: true,
          // Better Auth requires this flag to emit the ID token sid. IAM exposes only headless logout.
          enableEndSession: true,
          scopes,
          tokenEndpointAuthMethod: "client_secret_basic",
          requirePKCE: true,
          redirectUris: callbackUrls,
          resourceAudience: audience,
          environment: origins.every((url) => url.startsWith("https:"))
            ? "production"
            : "development",
          createdBy: "iam.bootstrap",
          updatedBy: "iam.bootstrap",
        });
        await tx.insert(link).values({
          realmId,
          id: sql`uuidv7()::text`,
          clientId,
          resourceId: audience,
        });
      }
      return realmId;
    }
    let id: string | undefined;
    for (const { clientId, resource: expected, clientSecret, callbackUrls } of clients) {
      const [existing] = await tx
        .select({ realm: authRealm, policy: authConfiguration, client, resource })
        .from(authRealm)
        .innerJoin(authConfiguration, eq(authRealm.id, authConfiguration.realmId))
        .innerJoin(client, and(eq(client.realmId, authRealm.id), eq(client.clientId, clientId)))
        .innerJoin(
          link,
          and(
            eq(link.realmId, authRealm.id),
            eq(link.clientId, client.clientId),
            eq(link.resourceId, expected),
          ),
        )
        .innerJoin(
          resource,
          and(eq(resource.realmId, authRealm.id), eq(resource.identifier, link.resourceId)),
        )
        .where(eq(authRealm.kind, "platform"));
      if (existing) {
        const { realm, policy, client: admin, resource: audience } = existing;
        const allowed = await tx
          .select({ origin: origin.origin })
          .from(origin)
          .where(eq(origin.realmId, realm.id));
        if (
          realm.enabled &&
          policy.resource === null &&
          policy.emailVerificationRequired === verificationRequired &&
          policy.passwordSignInEnabled &&
          policy.passwordSignUpEnabled &&
          policy.registrationMode === "open" &&
          policy.emailOtpSignInEnabled &&
          !policy.emailOtpSignUpEnabled &&
          !policy.phoneOtpSignInEnabled &&
          !policy.phoneOtpSignUpEnabled &&
          policy.passwordResetEnabled &&
          policy.accessTokenTtlSeconds === 300 &&
          policy.sessionTtlSeconds === 604800 &&
          policy.refreshTokenTtlSeconds === 604800 &&
          !audience.disabled &&
          sameValues(audience.allowedScopes, scopes) &&
          admin.resourceAudience === expected &&
          !admin.disabled &&
          !admin.deletedAt &&
          admin.type === "web" &&
          !admin.userId &&
          !admin.public &&
          admin.requirePKCE &&
          admin.skipConsent &&
          admin.enableEndSession &&
          admin.tokenEndpointAuthMethod === "client_secret_basic" &&
          sameValues(admin.scopes, scopes) &&
          sameValues(admin.redirectUris, callbackUrls) &&
          sameValues(
            allowed.map((row) => row.origin),
            origins,
          ) &&
          admin.clientSecret &&
          codec.verify(clientSecret, admin.clientSecret)
        ) {
          id = realm.id;
          continue;
        }
      }
      throw new Error("Platform realm and OAuth configuration disagree");
    }
    if (!id) {
      throw new Error("Missing platform realm");
    }
    return id;
  });
}
