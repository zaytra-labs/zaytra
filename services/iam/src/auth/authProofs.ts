import {
  assertAuthEffectsRecorded,
  recordAuthEffect,
} from "../services/ApplicationAuthAuditService.js";
import { lockOperatorChanges } from "../repositories/user/operatorAccess.js";
import { issuesProof } from "./credentialOperation.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { InvalidationScope, iamTags } from "@zaytra/cache";
import type { AuthProviderDependencies, AuthRuntimeConfiguration } from "./auth.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import { authUser, verification, authRealm } from "../repositories/models/index.js";
import { APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS } from "./applicationAuthSessionPolicy.js";
import { HEADLESS_PASSWORD_RESET_LINK_PATH } from "./applicationAuthRouteManifest.js";
import { verificationEmailUrl } from "./applicationAuthEmailLinks.js";

const invalidProof = () => Response.json({ error: "invalid_token" }, { status: 400 });
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
const verificationId = (token: string) => "verify-email:" + digest(token);
/** Shared by link navigation and the provider's final, single-use reset. */
export function liveRecoveryRecipient() {
  return sql`(${verification.consumedAt} IS NULL AND ${verification.expiresAt} > clock_timestamp()
    AND EXISTS (SELECT 1 FROM iam.auth_user AS recipient
      WHERE recipient.realm_id=${verification.realmId} AND recipient.id=${verification.userId}
        AND recipient.status='active' AND recipient.email=${verification.address}
        AND recipient.credentials_version=${verification.credentialsVersion}))`;
}

interface ProofIssuance {
  realmId: string;
  entered: boolean;
  closed: boolean;
  failed: boolean;
  ticketId?: string;
  delivery?: Promise<void>;
}
const issuance = new AsyncLocalStorage<ProofIssuance>();

export function recordProof(realmId: string, ticketId: string) {
  const state = issuance.getStore();
  if (!state?.entered || state.realmId !== realmId || state.closed || state.ticketId) {
    if (state) {
      state.failed = true;
    }
    throw new Error("Unbound or duplicate authentication proof");
  }
  state.ticketId = ticketId;
}

/**
 * Better Auth calls the verification adapter and the delivery hook separately.
 * Commit both together, including when a provider catches a callback error.
 */
export function authProofs(config: AuthRuntimeConfiguration, security: AuthProviderDependencies) {
  const { realm, policy, issuer, defaultLocale: locale } = config;
  const { id: realmId } = realm;
  const { db, delivery } = security;
  const manager = iamTransactions(db);

  async function issue<T>(operation: () => Promise<T>) {
    if (issuance.getStore()) {
      throw new Error("Duplicate authentication issuance");
    }
    const state: ProofIssuance = { realmId, failed: false, entered: false, closed: false };
    return manager.run(() =>
      issuance.run(state, async () => {
        try {
          const result = await operation();
          await state.delivery;
          assertAuthEffectsRecorded();
          // Unknown recipients may return the same response without delivery.
          if (state.failed || (result instanceof Response && !result.ok)) {
            throw new RejectedProof(result);
          }
          if (!state.entered) {
            throw new Error("Missing authentication issuance endpoint");
          }
          if (state.ticketId && !state.delivery) {
            // An unknown recipient may have had a transient proof deleted by the endpoint.
            const [orphan] = await manager
              .getConnection()
              .select({ id: verification.id })
              .from(verification)
              .where(eq(verification.id, state.ticketId));
            if (orphan) {
              throw new Error("Authentication proof has no delivery");
            }
          }
          return result;
        } finally {
          state.closed = true;
          // If the endpoint failed in parallel with delivery, drain the pending
          // operation before the transaction releases its connection.
          await state.delivery?.catch(() => undefined);
        }
      }),
    );
  }

  async function send(
    purpose: "recovery" | "phone_otp" | "email_otp",
    recipient: string,
    secret: string,
    resetToken?: string,
  ) {
    const state = issuance.getStore();
    if (
      !state?.entered ||
      state.closed ||
      state.realmId !== realmId ||
      !manager.isInTransaction()
    ) {
      throw new Error("Missing authentication issuance transaction");
    }
    if (!state.ticketId || state.delivery) {
      state.failed = true;
      throw new Error("Duplicate authentication delivery");
    }
    state.delivery = enqueue(state.ticketId, purpose, recipient, secret, resetToken).catch(
      (error) => {
        state.failed = true;
        throw error;
      },
    );
    await state.delivery;
  }

  async function enqueue(
    ticketId: string,
    purpose: "recovery" | "phone_otp" | "email_otp",
    recipient: string,
    secret: string,
    resetToken?: string,
  ) {
    const tx = manager.getConnection();
    const [ticket] = await tx
      .select()
      .from(verification)
      .where(
        and(
          eq(verification.realmId, realmId),
          eq(verification.id, ticketId),
          gt(verification.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .for("update");
    if (!ticket || ticket.purpose !== purpose || ticket.address !== recipient) {
      throw new Error("Missing authentication proof");
    }
    if (purpose === "recovery") {
      if (!resetToken || new URL(secret).pathname.split("/").at(-1) !== resetToken) {
        throw new Error("Invalid recovery token binding");
      }
      const callback = new URL(secret).searchParams.get("callbackURL");
      if (!callback || !callback.startsWith(issuer + HEADLESS_PASSWORD_RESET_LINK_PATH + "?ref=")) {
        throw new Error("Invalid reset continuation");
      }
      const link = new URL(callback);
      if (!link.searchParams.get("ref")) {
        throw new Error("Missing signed reset link");
      }
      link.searchParams.set("token", resetToken);
      secret = link.href;
      await tx
        .update(verification)
        .set({ continuationHash: digest(callback), recoveryTokenHash: digest(resetToken) })
        .where(eq(verification.id, ticket.id));
    }
    await delivery.enqueue(tx, { realm, verification: ticket, purpose, recipient, secret, locale });
  }

  // A signed provider JWT alone must never re-verify a changed address. Hold an
  // opaque, single-use, versioned reference instead and retain only its digest.
  async function sendVerificationEmail(data: { user: { id: string; email: string }; url: string }) {
    if (!policy.emailVerificationEnabled) {
      throw new Error("Email verification is disabled");
    }
    const token = randomBytes(32).toString("base64url");
    const url = new URL(verificationEmailUrl(issuer, data.url, token));
    const ref = url.searchParams.get("ref");
    if (!ref) {
      throw new Error("Missing signed verification link");
    }
    await manager.run(async () => {
      const tx = manager.getConnection();
      const [owner] = await tx
        .select()
        .from(authUser)
        .where(
          and(
            eq(authUser.id, data.user.id),
            eq(authUser.realmId, realmId),
            eq(authUser.email, data.user.email),
            eq(authUser.emailVerified, false),
            eq(authUser.status, "active"),
          ),
        )
        .for("update");
      if (!owner) {
        return;
      }
      await tx
        .delete(verification)
        .where(
          and(
            eq(verification.realmId, realmId),
            eq(verification.userId, owner.id),
            eq(verification.purpose, "verify"),
          ),
        );
      const [ticket] = await tx
        .insert(verification)
        .values({
          realmId,
          id: sql`uuidv7()::text`,
          userId: owner.id,
          purpose: "verify",
          identifier: verificationId(token),
          address: owner.email,
          credentialsVersion: owner.credentialsVersion,
          value: digest(ref),
          expiresAt: new Date(Date.now() + APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS * 1000),
        })
        .returning();
      if (!ticket) {
        throw new Error("Verification could not be issued");
      }
      await delivery.enqueue(tx, {
        realm,
        purpose: "verify",
        verification: ticket,
        recipient: owner.email,
        locale,
        secret: url.toString(),
      });
    });
  }

  /** A browser may reopen a valid link. Only the password change consumes the ticket. */
  async function isActiveResetLink(ref: string, token: string): Promise<boolean> {
    if (!policy.methods.password.reset || !/^[a-zA-Z0-9_-]{16,256}$/u.test(token)) {
      return false;
    }
    const callback = new URL(issuer + HEADLESS_PASSWORD_RESET_LINK_PATH);
    callback.searchParams.set("ref", ref);
    const [ticket] = await db
      .select({ id: verification.id })
      .from(verification)
      .where(
        and(
          eq(verification.realmId, realmId),
          eq(verification.purpose, "recovery"),
          eq(verification.recoveryTokenHash, digest(token)),
          eq(verification.continuationHash, digest(callback.href)),
          liveRecoveryRecipient(),
        ),
      );
    return !!ticket;
  }

  async function verifyEmail(url: URL) {
    const tokens = url.searchParams.getAll("token");
    const refs = url.searchParams.getAll("ref");
    const token = tokens[0];
    if (
      !policy.emailVerificationEnabled ||
      tokens.length !== 1 ||
      !token ||
      !/^[A-Za-z0-9_-]{43}$/u.test(token) ||
      refs.length !== 1 ||
      !refs[0]
    ) {
      return invalidProof();
    }
    const match = and(
      eq(verification.realmId, realmId),
      eq(verification.identifier, verificationId(token)),
      eq(verification.purpose, "verify"),
      eq(verification.value, digest(refs[0])),
      isNull(verification.consumedAt),
    );
    const updated = await manager.run(async () => {
      const tx = manager.getConnection();
      const [ticket] = await tx.select().from(verification).where(match);
      if (!ticket?.userId || !ticket.address || !ticket.credentialsVersion) {
        return;
      }
      if (realm.kind === "platform") {
        await lockOperatorChanges(tx);
      }
      const [active] = await tx
        .select({ id: authRealm.id })
        .from(authRealm)
        .where(
          and(
            eq(authRealm.id, realmId),
            eq(authRealm.enabled, true),
            eq(authRealm.revision, config.revision),
          ),
        )
        .for("share");
      if (!active) {
        return;
      }
      const [owner] = await tx
        .select({ id: authUser.id })
        .from(authUser)
        .where(
          and(
            eq(authUser.realmId, realmId),
            eq(authUser.id, ticket.userId),
            eq(authUser.email, ticket.address),
            eq(authUser.credentialsVersion, ticket.credentialsVersion),
            eq(authUser.status, "active"),
            eq(authUser.emailVerified, false),
          ),
        )
        .for("update");
      if (!owner) {
        return;
      }
      const [used] = await tx
        .delete(verification)
        .where(
          and(
            match,
            eq(verification.id, ticket.id),
            gt(verification.expiresAt, sql`clock_timestamp()`),
          ),
        )
        .returning({ id: verification.id });
      if (!used) {
        return;
      }
      const updatedAt = new Date();
      await tx
        .update(authUser)
        .set({ emailVerified: true, updatedAt })
        .where(and(eq(authUser.realmId, realmId), eq(authUser.id, owner.id)));
      InvalidationScope.touch(iamTags.user(owner.id));
      await recordAuthEffect(tx, realmId, "account_changed", owner.id);
      return { id: owner.id, updatedAt: updatedAt.toISOString() };
    });
    if (!updated) {
      return invalidProof();
    }
    if (realm.kind === "application") {
      await security.applicationUserLifecycle?.projectionChanged({
        applicationId: realm.applicationId,
        organizationId: realm.organizationId,
        applicationUserId: updated.id,
        changedFields: ["emailVerified"],
        updatedAt: updated.updatedAt,
      });
    }
    return Response.json({ status: true });
  }

  return {
    issue,
    isActiveResetLink,
    verifyEmail,
    storeIdentifier: { hash: async (value: string) => digest(JSON.stringify([realmId, value])) },
    assertIssuance(path: string) {
      if (!issuesProof(path)) {
        return;
      }
      const state = issuance.getStore();
      if (!state || state.closed || state.realmId !== realmId || !manager.isInTransaction()) {
        throw new Error("Missing authentication issuance transaction");
      }
      if (state.entered) {
        state.failed = true;
        throw new Error("Duplicate authentication issuance");
      }
      state.entered = true;
    },
    sendVerificationEmail,
    sendResetPassword: async (data: { user: { email: string }; url: string; token: string }) => {
      if (!policy.methods.password.reset || !data.url.startsWith(issuer + "/reset-password/")) {
        throw new Error("Reset is disabled");
      }
      await send("recovery", data.user.email, data.url, data.token);
    },
    sendVerificationOTP: async (data: { email: string; otp: string; type: string }) => {
      if (data.type !== "sign-in" || !policy.methods.emailOtp.signIn) {
        throw new Error("Unsupported email code");
      }
      await send("email_otp", data.email, data.otp);
    },
    sendOTP: async (data: { phoneNumber: string; code: string }) => {
      if (realm.kind !== "application" || !policy.methods.phoneOtp.signIn) {
        throw new Error("Unsupported phone code");
      }
      await send("phone_otp", data.phoneNumber, data.code);
    },
    async handle(path: string, request: Request, next: () => Promise<Response>) {
      if (!issuesProof(path) || request.method !== "POST") {
        return next();
      }
      try {
        return await issue(next);
      } catch (error) {
        if (
          error instanceof RejectedProof &&
          error.response instanceof Response &&
          !error.response.ok
        ) {
          return error.response;
        }
        return new Response(null, { status: 503 });
      }
    },
  };
}

class RejectedProof extends Error {
  constructor(readonly response: unknown) {
    super("Authentication proof was not issued");
  }
}
